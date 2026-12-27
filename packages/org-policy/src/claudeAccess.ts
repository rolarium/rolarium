import type { RoleLimits } from "./roleLimits.ts";

/**
 * How the chat reaches Claude (company ADR 0009): each person's own sign-in, or the company's
 * gateway through a relay on this computer.
 */
export type ClaudeAccess = "own-login" | ClaudeRelay;

export interface ClaudeRelay {
  readonly url: string;
  /** Lets only this person's Claude Code in, and not the other users of this computer. */
  readonly key: string;
}

/** Nothing listens on port 9: Claude gets no answer, rather than an answer by another way. */
const NOWHERE = "http://127.0.0.1:9";

/**
 * Sends Claude Code through the company's gateway. Empty without a company server, or when it lets
 * people use their own sign-in. It holds the relay's key: only for the environment of a process.
 */
export function claudeAccessEnvironment(
  role: RoleLimits | null | undefined,
): Readonly<Record<string, string>> {
  if (role === undefined || role?.claude === "own-login") return {};
  return {
    ...claudeAccessSettings(role),
    // Never empty, or Claude Code would use the person's sign-in.
    ANTHROPIC_AUTH_TOKEN: role?.claude?.key ?? "none",
    // With `claude-desktop`, Claude Code ignores the key above and uses that app's sign-in.
    CLAUDE_CODE_ENTRYPOINT: "t3-code",
  };
}

/**
 * The `env` for `--settings`, which everyone on this computer can read in the list of processes. It
 * is needed too: a person's own settings win over the environment, and could name another provider.
 */
export function claudeAccessSettings(
  role: RoleLimits | null | undefined,
): Readonly<Record<string, string>> {
  if (role === undefined || role?.claude === "own-login") return {};
  return {
    ANTHROPIC_BASE_URL: role?.claude?.url ?? NOWHERE,
    ANTHROPIC_API_KEY: "",
    ANTHROPIC_CUSTOM_HEADERS: "",
    CLAUDE_CODE_OAUTH_TOKEN: "",
    CLAUDE_CODE_USE_BEDROCK: "",
    CLAUDE_CODE_USE_VERTEX: "",
    CLAUDE_CODE_USE_FOUNDRY: "",
    CLAUDE_CODE_USE_ANTHROPIC_AWS: "",
    CLAUDE_CODE_USE_MANTLE: "",
    // Names of models that only another provider knows.
    ANTHROPIC_MODEL: "",
    ANTHROPIC_SMALL_FAST_MODEL: "",
    ANTHROPIC_DEFAULT_OPUS_MODEL: "",
    ANTHROPIC_DEFAULT_SONNET_MODEL: "",
    ANTHROPIC_DEFAULT_HAIKU_MODEL: "",
  };
}
