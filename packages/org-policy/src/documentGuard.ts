// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-timers -- Plain TypeScript called by the agents' hooks, which are outside Effect.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeStreamPromises from "node:stream/promises";
import * as NodeURL from "node:url";

import type { DocumentAnswer, DocumentCheck, DocumentDestination } from "./documentCheck.ts";
import { checkDocument } from "./limitsFile.ts";

/** Below the time any agent gives a hook: Copilot lets the call through after that. */
const DEADLINE_MS = 8_000;
const MAX_FILES = 500;
const CONCURRENCY = 8;

/** Formats people exchange. They need a classification wherever they are, also in a project. */
const DOCUMENT_FORMATS = new Set(
  "csv doc docm docx dot dotm dotx eml key msg numbers odp ods odt pages pdf pot potx pps ppsx ppt pptm pptx rtf tsv txt xls xlsb xlsm xlsx xlt xltx"
    .split(" ")
    .map((extension) => `.${extension}`),
);

/** Arguments that hold text to write or to look for, not files to read. */
const TEXT_ARGUMENTS = new Set(
  "content description file_text glob insert_line newString new_source new_str new_string oldString old_str old_string pattern prompt query todos".split(
    " ",
  ),
);

/** Tools whose output quotes files the call did not name, such as a search in a folder. */
const QUOTING_TOOL =
  /^(?:bash|powershell|grep|rg|(?:read|write)_(?:bash|powershell)|bashoutput|taskoutput)$/i;

export interface GuardContext {
  readonly destination: DocumentDestination;
  readonly cwd: string | null;
  /** Other folders the conversation works on. */
  readonly extraRoots?: ReadonlyArray<string> | undefined;
  /** Where T3 Code saves attachments. */
  readonly attachmentsDir: string;
  /** Where the agent keeps its own notes and long outputs. */
  readonly agentFolders?: ReadonlyArray<string> | undefined;
}

export interface GuardedAttachment {
  readonly path: string;
  readonly attachment: {
    readonly name: string;
    /** Long text pasted in the message becomes a file, with source `pasted-text`. */
    readonly source?: unknown;
  };
}

/** The parts of T3 Code's policy for a turn in use. */
export interface TurnPolicy {
  readonly role?: unknown;
  readonly cwd: string | null;
  readonly workspace?: { readonly extraRoots: ReadonlyArray<string> } | undefined;
}

/** Makes T3 Code show the reason in the chat. */
export const documentRefused = (message: string) => ({ _tag: "DocumentRefusedError", message });

/** Undefined without a company server. */
export const claudeGuard = (
  policy: TurnPolicy,
  attachmentsDir: string,
  home = NodePath.join(NodeOS.homedir(), ".claude"),
) =>
  guardOf("claudeAgent", policy, attachmentsDir, [
    NodePath.join(home, "projects"),
    // Outputs of background commands.
    `/tmp/claude-${NodeOS.userInfo().uid}`,
  ]);

export const copilotGuard = (
  policy: TurnPolicy,
  attachmentsDir: string,
  home = NodePath.join(NodeOS.homedir(), ".copilot"),
) => guardOf("githubCopilot", policy, attachmentsDir, [NodePath.join(home, "session-state")]);

/** OpenCode keeps its notes and the output of long or background commands here. */
export const openCodeContext = (
  serviceId: string,
  { cwd, workspace }: TurnPolicy,
  attachmentsDir: string,
  data = process.env.XDG_DATA_HOME ?? NodePath.join(NodeOS.homedir(), ".local", "share"),
): GuardContext => ({
  destination: `service:${serviceId}`,
  cwd,
  extraRoots: workspace?.extraRoots,
  attachmentsDir,
  agentFolders: [
    NodePath.join(data, "opencode", "shell"),
    NodePath.join(data, "opencode", "tool-output"),
  ],
});

const guardOf = (
  destination: DocumentDestination,
  { role, cwd, workspace }: TurnPolicy,
  attachmentsDir: string,
  agentFolders: ReadonlyArray<string>,
): GuardContext | undefined =>
  role === undefined
    ? undefined
    : { destination, cwd, extraRoots: workspace?.extraRoots, attachmentsDir, agentFolders };

/** Why a tool call may not run, or undefined. Never throws: Copilot would let the call through. */
export const refuseToolInput = async (
  context: GuardContext,
  input: unknown,
): Promise<string | undefined> => forAgent(await refuseFilesIn(context, input));

/** Why a prompt may not be sent with the files it mentions, or undefined. Never throws. */
export const refuseMentions = (context: GuardContext, prompt: string) =>
  refuseFilesIn(context, mentionsIn(prompt));

const refuseFilesIn = (context: GuardContext, input: unknown) =>
  refuse(async () => checkFiles(context, await filesInArguments(input, context.cwd)));

const forAgent = (refusal: string | undefined) =>
  refusal && `${refusal} Tell the user and do not look for another way.`;

/** Why the model may not see what a tool returned, or undefined. Never throws. */
export async function refuseToolOutput(
  context: GuardContext,
  call: { readonly tool: string; readonly input: unknown; readonly output: unknown },
): Promise<string | undefined> {
  return QUOTING_TOOL.test(call.tool) ? refuseQuotes(context, call) : undefined;
}

/** Why the model may not see a text with the content of files it names line by line. */
export const refuseQuotes = async (
  context: GuardContext,
  call: { readonly input: unknown; readonly output: unknown },
): Promise<string | undefined> =>
  forAgent(await refuse(async () => checkFiles(context, await filesQuotedIn(call, context.cwd))));

/** Why a message may not be sent with these attachments, or undefined. Never throws. */
export const refuseAttachments = (
  context: GuardContext,
  attachments: ReadonlyArray<GuardedAttachment>,
): Promise<string | undefined> =>
  refuse(() =>
    firstRefusal(attachments, async ({ path, attachment: { name, source } }) =>
      explain(
        name,
        await checkDocument({
          sha256: await fingerprint(path),
          destination: context.destination,
          kind: isPasted(source) ? "project" : "document",
          name: name.slice(0, 200),
        }),
      ),
    ),
  );

const isPasted = (source: unknown) =>
  typeof source === "object" &&
  source !== null &&
  "_tag" in source &&
  source._tag === "pasted-text";

/** What Claude must see in place of a tool's output, in the same shape, or undefined. */
export async function refuseClaudeOutput(
  context: GuardContext,
  call: { readonly tool: string; readonly input: unknown; readonly output: unknown },
): Promise<unknown> {
  const refusal = await refuseToolOutput(context, call);
  const { output } = call;
  if (refusal === undefined || typeof output !== "object" || output === null) return refusal;
  if ("stdout" in output) {
    return { stdout: "", stderr: refusal, interrupted: false, isImage: false };
  }
  return { ...output, ...("filenames" in output && { filenames: [] }), content: refusal };
}

/** The files a prompt mentions as `@path` or `@"path"`. */
export const mentionsIn = (prompt: string): ReadonlyArray<string> =>
  [...prompt.matchAll(/(?:^|[\s(])@(?:"([^"\n]+)"|((?:\\.|[^\s"])+))/g)].map(
    ([, quoted, plain]) => quoted ?? plain!.replace(/[),.;:!?]+$/, ""),
  );

async function refuse(check: () => Promise<string | undefined>): Promise<string | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const failed =
    "The documents could not be checked with the company server, so they stay blocked.";
  try {
    const deadline = new Promise<string>((resolve) => {
      timer = setTimeout(() => resolve(failed), DEADLINE_MS);
    });
    return await Promise.race([check(), deadline]);
  } catch {
    return failed;
  } finally {
    clearTimeout(timer);
  }
}

async function checkFiles(
  context: GuardContext,
  files: ReadonlySet<string>,
): Promise<string | undefined> {
  if (files.size > MAX_FILES) {
    return `This operation involves more than ${MAX_FILES} files, too many to check together. Limit it to a folder or to fewer files.`;
  }
  const roots = await realPaths([context.cwd, ...(context.extraRoots ?? [])]);
  const agentFolders = await realPaths(context.agentFolders ?? []);
  const [attachments] = await realPaths([context.attachmentsDir]);
  return firstRefusal([...files], async (file) => {
    const attached = attachments !== undefined && isInside(attachments, file);
    const source = attached ? await attachmentOf(file) : file;
    const own = agentFolders.some((folder) => isInside(folder, file));
    const inProject =
      !attached &&
      !DOCUMENT_FORMATS.has(NodePath.extname(source).toLowerCase()) &&
      (roots.some((root) => isInside(root, file)) || (await isInRepository(file)));
    const name = NodePath.basename(source);
    const check: DocumentCheck = {
      sha256: await fingerprint(source),
      destination: context.destination,
      kind: own || inProject ? "project" : "document",
      // T3 Code saves attachments under a code: the message already gave the name.
      ...(attached ? {} : { name: name.slice(0, 200) }),
    };
    return explain(name, await checkDocument(check));
  });
}

function explain(name: string, { decision, answered }: DocumentAnswer): string | undefined {
  if (decision === "allow") return undefined;
  return !answered
    ? `"${name}" could not be checked with the company server, so it stays blocked.`
    : decision === "approval"
      ? `"${name}" cannot be sent to the agent without an approval. The request has already been sent to the people who manage documents: try again after they answer.`
      : `Company rules do not allow sending "${name}" to this agent.`;
}

/** Checks a few at a time and stops at the first refusal. */
async function firstRefusal<Item>(
  items: ReadonlyArray<Item>,
  check: (item: Item) => Promise<string | undefined>,
): Promise<string | undefined> {
  for (let start = 0; start < items.length; start += CONCURRENCY) {
    const answers = await Promise.all(items.slice(start, start + CONCURRENCY).map(check));
    const refusal = answers.find((answer) => answer !== undefined);
    if (refusal !== undefined) return refusal;
  }
  return undefined;
}

/**
 * Every existing file named in the arguments of a call. It does not depend on the tool, so that it
 * also covers MCP servers and shell commands. A command can still build a name this cannot see.
 */
async function filesInArguments(input: unknown, cwd: string | null): Promise<ReadonlySet<string>> {
  const files = new Set<string>();
  for (const text of textsOf(input)) {
    const words = wordsOf(text);
    const folders = new Set([cwd ?? NodeOS.homedir()]);
    // A command may enter a folder first: `cd reports && cat june.csv`.
    for (const word of words) {
      const folder = NodePath.resolve(cwd ?? NodeOS.homedir(), expandHome(word));
      if (word !== "/" && (await kindOf(folder)) === "folder") folders.add(folder);
    }
    for (const word of words) {
      for (const folder of folders) {
        const path = NodePath.resolve(folder, expandHome(word));
        if ((await kindOf(path)) === "file") files.add(await NodeFS.promises.realpath(path));
        else if (/[*?[{]/.test(word)) await addMatches(files, word, folder);
      }
      if (files.size > MAX_FILES) return files;
    }
  }
  return files;
}

async function addMatches(files: Set<string>, pattern: string, folder: string): Promise<void> {
  for await (const match of NodeFS.promises.glob(expandHome(pattern), { cwd: folder })) {
    const path = NodePath.resolve(folder, match);
    if ((await kindOf(path)) === "file") files.add(await NodeFS.promises.realpath(path));
    if (files.size > MAX_FILES) return;
  }
}

/** The files at the start of lines such as `notes/june.csv:12:` or `june.csv-13-`. */
async function filesQuotedIn(
  { input, output }: { readonly input: unknown; readonly output: unknown },
  cwd: string | null,
): Promise<ReadonlySet<string>> {
  const base = cwd ?? NodeOS.homedir();
  const folders = new Set([base]);
  for (const text of textsOf(input)) {
    for (const word of wordsOf(text)) {
      const folder = NodePath.resolve(base, expandHome(word));
      if (word !== "/" && (await kindOf(folder)) === "folder") folders.add(folder);
    }
  }
  const names = new Set<string>();
  for (const text of textsOf(output, new Set())) {
    for (const line of text.split("\n")) {
      for (const pattern of [/^(.+?)[:-]\d+[:-]/, /^((?:[A-Za-z]:)?[^:]+):/]) {
        const name = pattern.exec(line)?.[1];
        if (name !== undefined && name.length < 1_024) names.add(name);
      }
    }
  }
  const files = new Set<string>();
  for (const name of names) {
    for (const folder of folders) {
      const path = NodePath.resolve(folder, name);
      if ((await kindOf(path)) === "file") files.add(await NodeFS.promises.realpath(path));
    }
    if (files.size > MAX_FILES) break;
  }
  return files;
}

function* textsOf(value: unknown, skipped = TEXT_ARGUMENTS): Generator<string> {
  if (typeof value === "string") yield value;
  else if (Array.isArray(value)) for (const item of value) yield* textsOf(item, skipped);
  else if (typeof value === "object" && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      if (!skipped.has(key)) yield* textsOf(item, skipped);
    }
  }
}

/** The whole text, and what a shell would see as its words. */
function wordsOf(text: string): ReadonlyArray<string> {
  const words = new Set<string>();
  const add = (word: string) => {
    if (word.length === 0 || word.length > 4_096 || /[\0\n]/.test(word)) return;
    words.add(word);
    if (word.startsWith("file://") && URL.canParse(word)) words.add(toPath(word));
    if (word.startsWith("@")) words.add(word.slice(1));
  };
  add(text.trim());
  for (const [, double, single] of text.matchAll(/"((?:\\.|[^"\\])*)"|'([^']*)'/gs)) {
    const quoted = double?.replaceAll(/\\(.)/gs, "$1") ?? single ?? "";
    add(quoted);
    // `bash -c "cat june.csv"`
    if (/\s/.test(quoted)) for (const word of quoted.split(/[\s"'`;|&<>()=,]+/)) add(word);
  }
  // Quotes can also join pieces of one name: ju"ne".csv
  const unquoted = text.replaceAll(/["']/g, "");
  for (const source of [text, unquoted]) {
    for (const [word] of source.matchAll(/(?:\\[^\n]|[^\s"'`;|&<>()=,\\])+/g)) {
      add(word);
      add(word.replaceAll(/\\(.)/g, "$1"));
    }
  }
  return [...words];
}

function toPath(url: string): string {
  try {
    return NodeURL.fileURLToPath(url);
  } catch {
    return url;
  }
}

const expandHome = (word: string) =>
  word.replace(/^(?:~|\$HOME|\$\{HOME\})(?=$|[\\/])/, () => NodeOS.homedir());

async function kindOf(path: string): Promise<"file" | "folder" | undefined> {
  try {
    const stats = await NodeFS.promises.stat(path);
    return stats.isFile() ? "file" : stats.isDirectory() ? "folder" : undefined;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    // Not a path at all, or not there: nothing to read. Any other failure must block.
    if (
      ["ENOENT", "ENOTDIR", "ENAMETOOLONG", "ELOOP", "EINVAL", "EACCES", "EPERM"].includes(code!)
    ) {
      return undefined;
    }
    throw error;
  }
}

/** T3 Code puts the text of `x.docx` in `x.docx-v37.txt`: the classification is that of `x.docx`. */
async function attachmentOf(file: string): Promise<string> {
  const original = /^(.+\.[a-z0-9]+?)(?:-v\d+)?\.txt$/i.exec(file)?.[1];
  return original !== undefined && (await kindOf(original)) === "file" ? original : file;
}

async function isInRepository(file: string): Promise<boolean> {
  let folder = NodePath.dirname(file);
  for (;;) {
    if ((await kindOf(NodePath.join(folder, ".git"))) !== undefined) return true;
    const parent = NodePath.dirname(folder);
    if (parent === folder) return false;
    folder = parent;
  }
}

async function realPaths(paths: ReadonlyArray<string | null>): Promise<ReadonlyArray<string>> {
  const real = await Promise.all(
    paths.map((path) =>
      path === null ? undefined : NodeFS.promises.realpath(path).catch(() => undefined),
    ),
  );
  return real.filter((path) => path !== undefined);
}

function isInside(folder: string, file: string): boolean {
  const relative = NodePath.relative(folder, file);
  return relative !== "" && !/^\.\.(?:[\\/]|$)/.test(relative) && !NodePath.isAbsolute(relative);
}

async function fingerprint(path: string): Promise<string> {
  const hash = NodeCrypto.createHash("sha256");
  await NodeStreamPromises.pipeline(NodeFS.createReadStream(path), hash);
  return hash.digest("hex");
}
