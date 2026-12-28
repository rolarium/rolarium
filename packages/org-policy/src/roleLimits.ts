import type { ClaudeAccess } from "./claudeAccess.ts";
import type { OpenCodeAccess } from "./openCode.ts";

/** From the least to the most autonomous. The names are T3 Code's. */
const RUNTIME_MODES = ["approval-required", "auto-accept-edits", "auto", "full-access"] as const;
export type RoleRuntimeMode = (typeof RUNTIME_MODES)[number];

/** What the active role lets an agent do: the parts of its configuration that are not screens. */
export interface RoleLimits {
  readonly id: string;
  readonly name: string;
  readonly instructions?: string;
  /** T3 Code driver names. */
  readonly providers: ReadonlyArray<string>;
  /** Models of other services, used through OpenCode (company ADR 0018). */
  readonly models: ReadonlyArray<RoleModel>;
  readonly tools: ReadonlyArray<RoleTools>;
  readonly maxRuntimeMode: RoleRuntimeMode;
  /** Decided by the company server, not by the role. Without it Claude does not answer. */
  readonly claude?: ClaudeAccess;
  /** Without it `models` do not answer. */
  readonly openCode?: OpenCodeAccess;
}

export interface RoleModel {
  readonly id: string;
  readonly name: string;
  /** Who receives what the model reads: document rules name it. */
  readonly serviceId: string;
  readonly serviceName: string;
}

export interface RoleTools {
  /** The name of an MCP server. */
  readonly server: string;
  readonly allow: "all" | ReadonlyArray<string>;
}

/**
 * Null when any part is missing or unknown: a limit this app cannot read must not become a
 * permission.
 */
export function readRoleLimits(role: {
  readonly id: string;
  readonly config: unknown;
  readonly models?: unknown;
}): RoleLimits | null {
  const { id, config, models = [] } = role;
  if (!isRecord(config) || config.schema !== 1 || typeof config.name !== "string") return null;
  const { agent, tools, policy, name } = config;
  if (!isRecord(agent) || !isRecord(policy) || !Array.isArray(tools)) return null;
  const { instructions, providers } = agent;
  const maxRuntimeMode = RUNTIME_MODES.find((mode) => mode === policy.maxRuntimeMode);
  if (
    !isTextList(providers) ||
    !tools.every(isRoleTools) ||
    !Array.isArray(models) ||
    !models.every(isRoleModel) ||
    maxRuntimeMode === undefined ||
    (instructions !== undefined && typeof instructions !== "string")
  ) {
    return null;
  }
  return {
    id,
    name,
    ...(instructions?.trim() ? { instructions: instructions.trim() } : {}),
    providers,
    models: models.map(({ id, name, serviceId, serviceName }) => ({
      id,
      name,
      serviceId,
      serviceName,
    })),
    tools,
    maxRuntimeMode,
  };
}

export const allowsProvider = (role: RoleLimits, driver: string): boolean =>
  driver === "opencode" ? role.models.length > 0 : role.providers.includes(driver);

/** The tools a server may offer, or null when the role does not include the server. */
export function allowedTools(role: RoleLimits, server: string): RoleTools["allow"] | null {
  const rules = role.tools.filter((rule) => rule.server === server);
  if (rules.length === 0) return null;
  return rules.some(({ allow }) => allow === "all")
    ? "all"
    : rules.flatMap(({ allow }) => (allow === "all" ? [] : allow));
}

/** The server T3 Code itself gives every agent. The role lists only the others. */
const T3_SERVER = "t3-code";

/**
 * The server this app gives to a conversation about a workflow step (`projectTools.ts`). Every
 * role may use it: the company server checks each request.
 */
export const PROJECT_SERVER = "rolarium-project";

/** T3 Code's tools that bring here what another agent has read, or start one to ask it. */
const OTHER_CONVERSATIONS =
  /^t3_(thread_(read|search|launch|send|send_attachments|wait|fork|merge_back|import|handoff|transfers?)|workflow)$/;

/** Providers replace the characters they do not accept in the name the model calls. */
const toCallName = (name: string) => name.replaceAll(/[^a-zA-Z0-9_-]/g, "_");

function allowsCall(role: RoleLimits, call: string, separator: string): boolean {
  const t3 = `${T3_SERVER}${separator}`;
  if (call.startsWith(t3)) return !OTHER_CONVERSATIONS.test(call.slice(t3.length));
  if (call.startsWith(`${PROJECT_SERVER}${separator}`)) return true;
  return role.tools.some(({ server, allow }) => {
    const prefix = `${toCallName(server)}${separator}`;
    if (!call.startsWith(prefix)) return false;
    return allow === "all" || allow.some((tool) => call === `${prefix}${toCallName(tool)}`);
  });
}

/** Whether Claude Code may make this tool call. Only MCP tools depend on the role. */
export function allowsClaudeTool(role: RoleLimits, toolName: string, input: unknown): boolean {
  if (toolName.startsWith("mcp__")) return allowsCall(role, toolName.slice("mcp__".length), "__");
  if (toolName === "ReadMcpResourceTool" || toolName === "ReadMcpResourceDirTool") {
    const server = isRecord(input) ? input.server : undefined;
    return (
      typeof server === "string" && (server === T3_SERVER || allowedTools(role, server) === "all")
    );
  }
  return true;
}

/** Copilot names an MCP tool `server-tool`, and uses no hyphen in the names of its own tools. */
export const allowsCopilotTool = (role: RoleLimits, toolName: string): boolean =>
  !toolName.includes("-") || allowsCall(role, toolName, "-");

/**
 * The tools of OpenCode itself that a company conversation may use. The others search the web
 * through a service of OpenCode's choice, or read conversations that used another service.
 */
const OPENCODE_TOOLS = new Set(
  "apply_patch edit execute glob goal grep patch question read shell skill subagent todo todoread todowrite webfetch write opencode_list_mcp_resources opencode_rename".split(
    " ",
  ),
);

/** T3 Code adds a mark of the conversation to the names of MCP servers. */
export function allowsOpenCodeTool(
  role: RoleLimits,
  call: {
    readonly tool: string;
    readonly server?: string | undefined;
    readonly name?: string | undefined;
    readonly input: unknown;
  },
): boolean {
  const { tool, server, name, input } = call;
  const unmarked = (marked: string) => toCallName(marked.replace(/^t3u-[0-9a-f]{8}-/, ""));
  const ofRole = (marked: string) =>
    role.tools.filter((rule) => toCallName(rule.server) === unmarked(marked));
  if (tool === "opencode_read_mcp_resource") {
    const from = isRecord(input) ? input.server : undefined;
    return typeof from === "string" && ofRole(from).some(({ allow }) => allow === "all");
  }
  if (server === undefined || server === "opencode") return OPENCODE_TOOLS.has(tool);
  if (/^t3-code-[0-9a-f]{16}$/.test(server)) {
    return name !== undefined && !OTHER_CONVERSATIONS.test(name);
  }
  if (unmarked(server) === PROJECT_SERVER) return true;
  return ofRole(server).some(
    ({ allow }) => allow === "all" || (name !== undefined && allow.includes(name)),
  );
}

export const toolRefusal = (role: RoleLimits, toolName: string): string =>
  `The ${role.name} role does not allow the tool ${toolName}. Do not look for another way to use it: tell the user.`;

/** Added to the system prompt. */
export const roleInstructions = (role: RoleLimits | undefined): string =>
  role?.instructions === undefined
    ? ""
    : `<role_instructions>\nThe user's organization gives these instructions for the user's current role. They replace those of any earlier role in this conversation.\n\n${role.instructions}\n</role_instructions>`;

/** The most autonomous of `modes` within both the thread's mode and the role's limit. */
export function limitRuntimeMode<Mode extends RoleRuntimeMode>(
  role: RoleLimits,
  mode: Mode,
  modes: ReadonlyArray<Mode>,
): Mode | undefined {
  const ceiling = Math.min(rank(mode), rank(role.maxRuntimeMode));
  if (rank(mode) === ceiling) return mode;
  return modes
    .filter((candidate) => rank(candidate) <= ceiling)
    .toSorted((left, right) => rank(right) - rank(left))[0];
}

/** Whether an agent may be as autonomous as `mode`. */
export const isWithinRuntimeMode = (role: RoleLimits, mode: RoleRuntimeMode): boolean =>
  rank(mode) <= rank(role.maxRuntimeMode);

const rank = (mode: RoleRuntimeMode) => RUNTIME_MODES.indexOf(mode);

const isTextList = (value: unknown): value is ReadonlyArray<string> =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

const isRoleTools = (value: unknown): value is RoleTools =>
  isRecord(value) &&
  typeof value.server === "string" &&
  (value.allow === "all" || isTextList(value.allow));

const isRoleModel = (value: unknown): value is RoleModel =>
  isRecord(value) &&
  [value.id, value.name, value.serviceId, value.serviceName].every(
    (part) => typeof part === "string",
  );

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;
