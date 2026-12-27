import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { launchClaudeTerminal } from "../../../packages/org-policy/src/claudeTerminal.ts";
import { CLAUDE_TERMINAL_THREAD } from "../../../packages/org-policy/src/claudeTerminalThread.ts";
import type { ShellCandidate } from "./terminal/Manager.ts";

class ClaudeTerminalError extends Schema.TaggedError<ClaudeTerminalError>()("ClaudeTerminalError", {
  message: Schema.String,
}) {}

/** What a terminal runs: its shell or, on our own screen, only Claude Code. */
export const resolveOrgTerminal = Effect.fnUntraced(function* (
  terminal: { readonly threadId: string; readonly cwd: string },
  shells: ReadonlyArray<ShellCandidate>,
  env: NodeJS.ProcessEnv,
) {
  if (terminal.threadId !== CLAUDE_TERMINAL_THREAD) return { shells, env };
  const launch = yield* Effect.tryPromise({
    try: () => launchClaudeTerminal({ cwd: terminal.cwd, env }),
    catch: (cause) =>
      new ClaudeTerminalError({ message: cause instanceof Error ? cause.message : String(cause) }),
  });
  return { shells: [{ shell: launch.command, args: [...launch.args] }], env: launch.env };
});
