// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- Answers a plugin inside OpenCode, outside T3 Code's Effect runtime.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import type * as NodeNet from "node:net";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import type { Relay } from "./claudeAccess.ts";
import {
  type GuardContext,
  type GuardedAttachment,
  openCodeContext,
  refuseAttachments,
  refuseMentions,
  refuseQuotes,
  refuseToolInput,
  type TurnPolicy,
} from "./documentGuard.ts";
import { activeRoleLimits } from "./limitsFile.ts";
import { MODEL_KEY_HEADER, modelSlug, OPENCODE_PROVIDER, roleModel } from "./openCode.ts";
import { OPENCODE_PLUGIN } from "./openCodePlugin.ts";
import { allowsOpenCodeTool, type RoleLimits, toolRefusal } from "./roleLimits.ts";

const MAX_BODY = 64 * 1024 * 1024;
/** Nothing listens on port 9: without our plugin, which gives the real address, no model answers. */
const NOWHERE = "http://127.0.0.1:9/v1";

interface GuardedSession {
  readonly role: RoleLimits;
  readonly serviceId: string;
  readonly context: GuardContext;
}

/** What the plugin asks. `sessions` starts from the one that asks and goes up to its conversation. */
type Question = { readonly sessions: ReadonlyArray<string> } & (
  | { readonly ask: "model"; readonly model: string }
  | { readonly ask: "files"; readonly files: ReadonlyArray<string> }
  | {
      readonly ask: "input" | "output";
      readonly tool: string;
      /** For MCP tools, with the name the server gives the tool. */
      readonly server?: string;
      readonly name?: string;
      readonly input: unknown;
      readonly output?: unknown;
    }
);

type Answer = { readonly refusal?: string | undefined; readonly relay?: Relay };

/** The conversations of this process, each under the role of its latest turn. */
const guarded = new Map<string, GuardedSession>();

/**
 * Puts an OpenCode session under the role of a turn about to start. Returns why the turn may not
 * start, or undefined. `previous` is the model the session used until now.
 */
export function guardSession(
  sessionId: string,
  turn: {
    readonly policy: TurnPolicy & { readonly role?: RoleLimits | undefined };
    readonly model: string;
    readonly previous?: string | undefined;
    readonly attachmentsDir: string;
  },
): string | undefined {
  const { policy, model: slug, previous = slug, attachmentsDir } = turn;
  const { role } = policy;
  if (role === undefined) return undefined;
  guarded.delete(sessionId);
  const model = roleModel(role, slug);
  if (model === undefined) {
    return `The ${role.name} role does not include this model. Choose another one.`;
  }
  // The new service would receive all the documents the conversation has already read.
  if (roleModel(role, previous)?.serviceId !== model.serviceId) {
    return `This conversation started with another service. To use ${model.name}, start a new one.`;
  }
  const context = openCodeContext(model.serviceId, policy, attachmentsDir);
  guarded.set(sessionId, { role, serviceId: model.serviceId, context });
  return undefined;
}

/** Why a message may not be sent, or undefined. Call `guardSession` first. */
export async function refuseMessage(
  sessionId: string,
  text: string,
  attachments: ReadonlyArray<GuardedAttachment>,
): Promise<string | undefined> {
  const session = guarded.get(sessionId);
  if (session === undefined) return undefined;
  return (
    (await refuseAttachments(session.context, attachments)) ??
    (await refuseMentions(session.context, text))
  );
}

async function answer(question: Question): Promise<Answer> {
  const session = question.sessions.map((id) => guarded.get(id)).find((known) => known);
  if (session === undefined) {
    return { refusal: "This conversation has no active role. Send a new message to continue." };
  }
  const { role, serviceId, context } = session;
  switch (question.ask) {
    case "model": {
      // A subagent can name a model of its own.
      if (roleModel(role, question.model)?.serviceId !== serviceId) {
        return { refusal: `This conversation cannot use the model ${question.model}.` };
      }
      const relay = activeRoleLimits()?.openCode?.relay;
      return relay ? { relay } : { refusal: "Sign in to Rolarium and choose a role." };
    }
    case "files":
      return { refusal: await refuseToolInput(context, question.files) };
    case "input": {
      const { tool, server, name, input } = question;
      if (!allowsOpenCodeTool(role, { tool, server, name, input })) {
        return { refusal: toolRefusal(role, tool) };
      }
      return { refusal: await refuseToolInput(inFolderOf(context, input), input) };
    }
    case "output": {
      const { tool, input, output } = question;
      const { cwd } = context;
      const text = tool === "read" ? withoutLineNumbers(output) : output;
      // `read` names its file, already checked: only a saved output can quote others.
      const quotes =
        ["shell", "grep", "execute"].includes(tool) ||
        (tool === "read" && readsSavedOutput(context, input, cwd));
      if (!quotes) return {};
      return { refusal: await refuseQuotes(inFolderOf(context, input), { input, output: text }) };
    }
  }
}

/** `shell` can run in a folder other than the conversation's. */
function inFolderOf(context: GuardContext, input: unknown): GuardContext {
  const { cwd, extraRoots = [] } = context;
  const folder = textField(input, "workdir");
  if (folder === undefined) return context;
  return {
    ...context,
    cwd: NodePath.resolve(cwd ?? NodeOS.homedir(), folder),
    extraRoots: cwd === null ? extraRoots : [cwd, ...extraRoots],
  };
}

function readsSavedOutput({ agentFolders = [] }: GuardContext, input: unknown, cwd: string | null) {
  const file = textField(input, "path");
  if (file === undefined) return false;
  const path = NodePath.resolve(cwd ?? NodeOS.homedir(), file);
  return agentFolders.some((folder) => path.startsWith(folder + NodePath.sep));
}

/** `read` puts `12: ` before each line. */
const withoutLineNumbers = (output: unknown) =>
  JSON.parse(JSON.stringify(output ?? null), (_key, value: unknown) =>
    typeof value === "string" ? value.replaceAll(/^\d+: /gm, "") : value,
  ) as unknown;

function textField(value: unknown, name: string): string | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const field = (value as Record<string, unknown>)[name];
  return typeof field === "string" ? field : undefined;
}

let started: Promise<Relay> | undefined;

/** Listens on this computer only, and answers only who has the key: our plugin. */
function startGuard(): Promise<Relay> {
  const key = NodeCrypto.randomBytes(32).toString("base64url");
  const server = NodeHttp.createServer(async (request, response) => {
    if (request.method !== "POST" || request.headers[MODEL_KEY_HEADER] !== key) {
      response.writeHead(403).end();
      return;
    }
    try {
      const chunks: Array<Buffer> = [];
      let size = 0;
      for await (const chunk of request as AsyncIterable<Buffer>) {
        size += chunk.length;
        if (size > MAX_BODY) throw new Error("Request too large");
        chunks.push(chunk);
      }
      const reply = await answer(JSON.parse(Buffer.concat(chunks).toString("utf8")) as Question);
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(reply));
    } catch (error) {
      console.error("OpenCode check failed:", error);
      // The plugin refuses without an answer.
      response.writeHead(500).end();
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.unref();
      const { port } = server.address() as NodeNet.AddressInfo;
      resolve({ url: `http://127.0.0.1:${port}`, key });
    });
  });
}

/** Whether a running OpenCode still lists the models the person may use. */
export const openCodeCatalog = (): string =>
  JSON.stringify((activeRoleLimits()?.openCode?.models ?? []).map(({ id, name }) => [id, name]));

const folder = NodePath.join(
  NodeOS.tmpdir(),
  `rolarium-opencode-${NodeCrypto.randomBytes(12).toString("hex")}`,
);

/**
 * The environment to start OpenCode with: only our provider and plugin, none of the settings,
 * plugins and commands of the person or the project, and no contact with OpenCode's own services.
 * The same `environment` without a company server.
 */
export async function openCodeEnvironment(
  environment: NodeJS.ProcessEnv,
): Promise<NodeJS.ProcessEnv> {
  const role = activeRoleLimits();
  if (role === undefined) return environment;
  const guard = await (started ??= startGuard());
  // Written at every start: the system empties its temporary folder now and then.
  const plugin = NodePath.join(folder, "plugin");
  const config = NodePath.join(folder, "config");
  await NodeFS.promises.mkdir(plugin, { recursive: true, mode: 0o700 });
  await NodeFS.promises.rm(config, { recursive: true, force: true });
  await NodeFS.promises.mkdir(config, { mode: 0o700 });
  await NodeFS.promises.writeFile(NodePath.join(plugin, "index.js"), OPENCODE_PLUGIN);
  await NodeFS.promises.writeFile(
    NodePath.join(plugin, "package.json"),
    JSON.stringify({ name: "rolarium-guard", version: "1.0.0", type: "module", main: "index.js" }),
  );
  const models = role?.openCode?.models ?? [];
  const local = [environment.NO_PROXY ?? environment.no_proxy, "127.0.0.1"]
    .filter(Boolean)
    .join(",");
  const { OPENCODE_CONFIG: _file, ...kept } = environment;
  return {
    ...kept,
    NO_PROXY: local,
    no_proxy: local,
    ROLARIUM_GUARD_URL: guard.url,
    ROLARIUM_GUARD_KEY: guard.key,
    OPENCODE_CONFIG_DIR: config,
    OPENCODE_CONFIG_PROJECT_DISABLE: "1",
    OPENCODE_DISABLE_AUTOUPDATE: "1",
    OPENCODE_DISABLE_FREE_MODELS: "1",
    OPENCODE_DISABLE_MODELS_FETCH: "1",
    OPENCODE_CONFIG_CONTENT: JSON.stringify({
      update: "disable",
      share: "disabled",
      ...(models[0] && { model: modelSlug(models[0]) }),
      plugins: [plugin],
      providers: {
        [OPENCODE_PROVIDER]: {
          name: "Rolarium",
          package: "@opencode/ai/providers/openai-compatible",
          settings: { baseURL: NOWHERE, apiKey: "none" },
          models: Object.fromEntries(models.map(({ id, name }) => [id, { name }])),
        },
      },
    }),
  };
}
