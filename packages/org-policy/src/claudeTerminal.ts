// oxlint-disable effecttsgo/node-builtin-import -- Plain TypeScript: Claude Code's hooks call it, outside Effect.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import type * as NodeNet from "node:net";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";

import {
  claudeGuard,
  type GuardContext,
  refuseAttachments,
  refuseClaudeOutput,
  refuseToolInput,
} from "./documentGuard.ts";
import { activeRoleLimits } from "./limitsFile.ts";
import {
  allowsClaudeTool,
  allowsProvider,
  isWithinRuntimeMode,
  type RoleLimits,
  type RoleRuntimeMode,
  roleInstructions,
  toolRefusal,
} from "./roleLimits.ts";

/**
 * The original Claude Code, in a terminal, with the person's own login (ADR 0009). The program is
 * not modified, and this app neither types in it nor reads its answers: the role reaches it
 * through its own launch options and hooks.
 */

/** The first version that tells hooks about pasted images. */
const MIN_VERSION = [2, 1, 348] as const;
const MAX_BODY = 32 * 1024 * 1024;
/** Longer than the check itself may take. */
const HOOK_TIMEOUT_S = 20;

/** They would take the place of the person's login, or turn the hooks off. */
const REMOVED_VARIABLE =
  /^(?:ANTHROPIC_.*|CLAUDECODE|CLAUDE_PROJECT_DIR|CLAUDE_CODE_(?:ENTRYPOINT|OAUTH_TOKEN|SAFE_MODE|SIMPLE|USE_.*))$/;

export interface ClaudeTerminalLaunch {
  readonly command: string;
  readonly args: ReadonlyArray<string>;
  readonly env: NodeJS.ProcessEnv;
}

/** Throws, with a message for the user, when Claude Code may not or cannot start. */
export async function launchClaudeTerminal(input: {
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
}): Promise<ClaudeTerminalLaunch> {
  const role = activeRoleLimits();
  const refusal = refuseRole(role);
  if (refusal !== undefined) throw new Error(refusal);
  const env = Object.fromEntries(
    Object.entries(input.env).filter(([name]) => !REMOVED_VARIABLE.test(name)),
  );
  const command = await findClaude(env, input.cwd);
  if (!role) return { command, args: [], env };
  // Commands typed after "!" need a wrapper, which is a shell script.
  // oxlint-disable-next-line t3code/no-global-process-runtime -- See the top of the file.
  if (process.platform === "win32") {
    throw new Error("Claude Code with company rules is not available on Windows yet.");
  }
  const session: Session = {
    roleId: role.id,
    cwd: input.cwd,
    home: env.CLAUDE_CONFIG_DIR || NodePath.join(NodeOS.homedir(), ".claude"),
  };
  const { url, wrapper } = await openSession(session, env.SHELL);
  const instructions = roleInstructions(role);
  return {
    command,
    args: [
      // Not in a file, which an agent could change.
      "--settings",
      JSON.stringify(claudeSettings(role, url, wrapper)),
      ...(instructions ? ["--append-system-prompt", instructions] : []),
    ],
    env,
  };
}

/** These win over the person's and the project's settings, not over the administrator's. */
export function claudeSettings(role: RoleLimits, url: string, wrapper: string) {
  const hooks = [
    { hooks: [{ type: "http", url, timeout: HOOK_TIMEOUT_S, onFailure: "block" as const }] },
  ];
  return {
    disableAllHooks: false,
    hooks: { UserPromptSubmit: hooks, PreToolUse: hooks, PostToolUse: hooks },
    env: {
      // Otherwise files mentioned with "@" are sent without a tool call, so without the hooks.
      CLAUDE_CODE_DISABLE_FILE_MENTIONS: "1",
      // Commands typed after "!" run no hook.
      CLAUDE_CODE_SHELL_PREFIX: wrapper,
    },
    allowedMcpServers: role.tools.map(({ server }) => ({ serverName: server })),
    permissions: isWithinRuntimeMode(role, "full-access")
      ? {}
      : { disableBypassPermissionsMode: "disable" },
    ...(isWithinRuntimeMode(role, "auto") ? {} : { disableAutoMode: "disable" }),
  };
}

function refuseRole(role: RoleLimits | null | undefined, startedAs?: string): string | undefined {
  if (role === undefined && startedAs === undefined) return undefined;
  if (!role) return "Sign in to your company account and choose a role to use Claude Code.";
  if (!allowsProvider(role, "claudeAgent")) return `The ${role.name} role does not include Claude.`;
  if (startedAs !== undefined && role.id !== startedAs) {
    return `This Claude Code was started with another role. Close it and start it again as ${role.name}.`;
  }
  return undefined;
}

interface Session {
  readonly roleId: string;
  readonly cwd: string;
  /** Claude Code's own folder. */
  readonly home: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** Claude Code's modes. An unknown one counts as the most autonomous. */
const MODES: Readonly<Record<string, RoleRuntimeMode>> = {
  default: "approval-required",
  plan: "approval-required",
  dontAsk: "approval-required",
  acceptEdits: "auto-accept-edits",
  auto: "auto",
};

/** They change nothing, or ask by themselves. */
const HARMLESS_TOOL =
  /^(?:Read|Glob|Grep|LS|ToolSearch|TodoWrite|Task(?:Create|Get|List|Update)|AskUserQuestion|EnterPlanMode|ExitPlanMode)$/;

/** The answer to a hook, in Claude Code's format. */
export async function answerHook(session: Session, input: unknown): Promise<object> {
  const event = isRecord(input) ? input : {};
  const role = activeRoleLimits();
  const refusedRole = refuseRole(role, session.roleId);
  const context = guardOf(session, role, event.cwd);
  const tool = text(event.tool_name);
  switch (event.hook_event_name) {
    case "UserPromptSubmit": {
      const reason = refusedRole ?? (await refuseFiles(context, event.attachments));
      return reason === undefined ? {} : { decision: "block", reason };
    }
    case "PostToolUse": {
      const updatedToolOutput = await refuseClaudeOutput(context, {
        tool,
        input: event.tool_input,
        output: event.tool_response,
      });
      return updatedToolOutput === undefined
        ? {}
        : { hookSpecificOutput: { hookEventName: "PostToolUse", updatedToolOutput } };
    }
    // Anything this app does not know must not pass.
    default: {
      const decide = (permissionDecision: "ask" | "deny", permissionDecisionReason: string) => ({
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision,
          permissionDecisionReason,
        },
      });
      if (refusedRole !== undefined || !role) return decide("deny", refusedRole ?? "");
      if (event.hook_event_name !== "PreToolUse" || tool === "") {
        return decide("deny", "Claude Code sent a request this app cannot check.");
      }
      if (!allowsClaudeTool(role, tool, event.tool_input)) {
        return decide("deny", toolRefusal(role, tool));
      }
      const refusal = await refuseToolInput(context, event.tool_input);
      if (refusal !== undefined) return decide("deny", refusal);
      const mode = MODES[text(event.permission_mode)] ?? "full-access";
      return isWithinRuntimeMode(role, mode) || HARMLESS_TOOL.test(tool)
        ? {}
        : decide("ask", `The ${role.name} role asks for your approval here.`);
    }
  }
}

/** Why a command may not run, or null. */
export async function answerCommand(
  session: Session,
  input: { readonly command?: unknown; readonly cwd?: unknown; readonly program?: unknown },
): Promise<{ readonly refusal: string | null }> {
  const role = activeRoleLimits();
  const refusedRole = refuseRole(role, session.roleId);
  if (refusedRole !== undefined) return { refusal: refusedRole };
  if (typeof input.command !== "string") return { refusal: "This command could not be checked." };
  const command = typedCommand(input.command);
  // The person's own hooks and MCP servers: Claude Code starts them, not the conversation.
  if (input.program === true && command === undefined) return { refusal: null };
  const context = guardOf(session, role, input.cwd);
  return {
    refusal: (await refuseToolInput(context, { command: command ?? input.command })) ?? null,
  };
}

/**
 * Claude Code runs `… && eval '<command>' < /dev/null && pwd -P >| <file>`: only the command
 * comes from the conversation.
 */
export function typedCommand(line: string): string | undefined {
  const quoted = /&& eval (.+?)(?: < \/dev\/null)? && pwd -P >\| \S+$/s.exec(line)?.[1];
  if (quoted === undefined) return undefined;
  let command = "";
  let rest = quoted;
  while (rest !== "") {
    const [piece = "", single, double, escaped, plain] =
      /^(?:'([^']*)'|"((?:\\.|[^"\\])*)"|\\(.)|([^'"\\\s]+))/s.exec(rest) ?? [];
    // Not one quoted word: checked as it is.
    if (piece === "") return quoted;
    command += single ?? double?.replaceAll(/\\(["\\$`\n])/g, "$1") ?? escaped ?? plain ?? "";
    rest = rest.slice(piece.length);
  }
  return command;
}

function guardOf(
  { cwd, home }: Session,
  role: RoleLimits | null | undefined,
  current: unknown,
): GuardContext {
  return claudeGuard(
    { role: role ?? null, cwd: text(current) || cwd, workspace: { extraRoots: [cwd] } },
    // T3 Code's attachments do not reach the terminal.
    NodePath.join(home, "no-attachments"),
    home,
  )!;
}

/** Images and documents pasted in the message. */
async function refuseFiles(context: GuardContext, files: unknown): Promise<string | undefined> {
  if (files === undefined) return undefined;
  const paths = Array.isArray(files)
    ? files.map((file: unknown) => (isRecord(file) ? text(file.file_path) : ""))
    : [""];
  if (paths.includes("")) return "An attachment could not be checked, so the message was not sent.";
  return refuseAttachments(
    context,
    paths.map((path) => ({ path, attachment: { name: `Pasted ${NodePath.basename(path)}` } })),
  );
}

// One server for every terminal, at an address nobody can guess. An agent that found it could only
// ask for decisions.
const sessions = new Map<string, Session>();
let listening: Promise<{ readonly origin: string; readonly folder: string }> | undefined;

async function openSession(session: Session, shell: string | undefined) {
  listening ??= listen();
  const { origin, folder } = await listening;
  const key = NodeCrypto.randomBytes(32).toString("base64url");
  const wrapper = {
    path: NodePath.join(folder, `${NodeCrypto.randomBytes(8).toString("hex")}.sh`),
    content: wrapperScript(`${origin}/${key}/command`, shell),
  };
  writeWrapper(wrapper);
  sessions.set(key, session);
  wrappers.set(key, wrapper);
  return { url: `${origin}/${key}/hook`, wrapper: wrapper.path };
}

interface Wrapper {
  readonly path: string;
  readonly content: string;
}
const wrappers = new Map<string, Wrapper>();

function writeWrapper({ path, content }: Wrapper) {
  NodeFS.rmSync(path, { force: true });
  NodeFS.writeFileSync(path, content, { mode: 0o500, flag: "wx" });
}

/** An agent can write to the same folder, and the system may empty it. */
function restoreWrapper(wrapper: Wrapper) {
  try {
    if (NodeFS.readFileSync(wrapper.path, "utf8") === wrapper.content) return;
  } catch {
    NodeFS.mkdirSync(NodePath.dirname(wrapper.path), { recursive: true, mode: 0o700 });
  }
  writeWrapper(wrapper);
}

async function listen() {
  const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "rolarium-claude-"));
  const server = NodeHttp.createServer(async (request, response) => {
    const [, key = "", kind] = (request.url ?? "").split("/");
    const session = sessions.get(key);
    if (request.method !== "POST" || !session) {
      response.writeHead(404).end();
      return;
    }
    try {
      restoreWrapper(wrappers.get(key)!);
      const chunks: Array<Buffer> = [];
      let size = 0;
      for await (const chunk of request as AsyncIterable<Buffer>) {
        size += chunk.length;
        if (size > MAX_BODY) throw new Error("Request too large");
        chunks.push(chunk);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as object;
      const answer = await (kind === "command"
        ? answerCommand(session, body)
        : answerHook(session, body));
      response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(answer));
    } catch {
      // Both Claude Code and the wrapper block on it.
      response.writeHead(500).end();
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  server.unref();
  const { port } = server.address() as NodeNet.AddressInfo;
  return { origin: `http://127.0.0.1:${port}`, folder };
}

/** Asks before running a command. Without an answer the command does not run. */
function wrapperScript(url: string, shell: string | undefined): string {
  const quote = (value: string) => `'${value.replaceAll("'", `'"'"'`)}'`;
  // Claude Code writes its commands for bash or zsh.
  const runner = shell && /\/(?:bash|zsh)$/.test(shell) ? shell : "/bin/bash";
  const check = `
const [url, command] = process.argv.slice(1);
let refusal = "This command could not be checked, so it did not run.";
try {
  const response = await fetch(url, {
    method: "POST",
    body: JSON.stringify({ command, cwd: process.cwd(), program: "CLAUDE_PROJECT_DIR" in process.env }),
    signal: AbortSignal.timeout(${HOOK_TIMEOUT_S * 1_000}),
  });
  if (response.ok) ({ refusal } = await response.json());
} catch {}
if (refusal !== null) {
  console.error(refusal);
  process.exit(1);
}`;
  // In the desktop app this server runs on Electron.
  const node = quote(process.execPath);
  return `#!/bin/sh
ELECTRON_RUN_AS_NODE=1 ${node} --input-type=module -e ${quote(check)} -- ${quote(url)} "$1" </dev/null || exit 1
exec ${quote(runner)} -c "$1"
`;
}

const execFile = NodeUtil.promisify(NodeChildProcess.execFile);

/** The first `claude` on the path that is recent enough: old copies are common. */
async function findClaude(env: NodeJS.ProcessEnv, cwd: string): Promise<string> {
  // oxlint-disable-next-line t3code/no-global-process-runtime -- See the top of the file.
  const windows = process.platform === "win32";
  const path = Object.entries(env).find(([name]) =>
    windows ? name.toUpperCase() === "PATH" : name === "PATH",
  )?.[1];
  const found: Array<string> = [];
  for (const folder of new Set((path ?? "").split(NodePath.delimiter))) {
    if (!NodePath.isAbsolute(folder)) continue;
    const command = NodePath.join(folder, windows ? "claude.exe" : "claude");
    try {
      await NodeFS.promises.access(command, NodeFS.constants.X_OK);
      const { stdout } = await execFile(command, ["--version"], { cwd, env, timeout: 10_000 });
      const version = /^\d+\.\d+\.\d+/.exec(stdout)?.[0];
      if (version === undefined) continue;
      if (isRecent(version)) return command;
      found.push(version);
    } catch {
      // Not there, or it does not start.
    }
  }
  throw new Error(
    found.length === 0
      ? "Claude Code is not installed on this computer."
      : `Claude Code ${found[0]} is too old: update it to ${MIN_VERSION.join(".")} or later.`,
  );
}

export function isRecent(version: string): boolean {
  const parts = version.split(".").map(Number);
  const different = MIN_VERSION.findIndex((minimum, index) => parts[index] !== minimum);
  return different === -1 || parts[different]! > MIN_VERSION[different]!;
}
