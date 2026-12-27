import type { ClaudeAccess } from "./claudeAccess.ts";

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
  readonly tools: ReadonlyArray<RoleTools>;
  readonly maxRuntimeMode: RoleRuntimeMode;
  /** Decided by the company server, not by the role. Without it Claude does not answer. */
  readonly claude?: ClaudeAccess;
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
}): RoleLimits | null {
  const { id, config } = role;
  if (!isRecord(config) || config.schema !== 1 || typeof config.name !== "string") return null;
  const { agent, tools, policy, name } = config;
  if (!isRecord(agent) || !isRecord(policy) || !Array.isArray(tools)) return null;
  const { instructions, providers } = agent;
  const maxRuntimeMode = RUNTIME_MODES.find((mode) => mode === policy.maxRuntimeMode);
  if (
    !isTextList(providers) ||
    !tools.every(isRoleTools) ||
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
    tools,
    maxRuntimeMode,
  };
}

export const allowsProvider = (role: RoleLimits, driver: string): boolean =>
  role.providers.includes(driver);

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

/** Providers replace the characters they do not accept in the name the model calls. */
const toCallName = (name: string) => name.replaceAll(/[^a-zA-Z0-9_-]/g, "_");

function allowsCall(role: RoleLimits, call: string, separator: string): boolean {
  if (call.startsWith(`${T3_SERVER}${separator}`)) return true;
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

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;
