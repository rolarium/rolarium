import type { WorkflowAnswer } from "./accountContract";
import { ErrorText } from "./form";

/** The limit the company server puts on what a person writes. */
export const MAX_ANSWER_LENGTH = 50_000;

export function messageOf({ status, body }: WorkflowAnswer): string {
  if (status === 0) return "The company server did not answer. Try again.";
  const { error, missing, steps } = (body ?? {}) as {
    readonly error?: unknown;
    readonly missing?: ReadonlyArray<string>;
    readonly steps?: ReadonlyArray<string>;
  };
  switch (error) {
    case "closed":
      return "This step is already closed.";
    case "incomplete":
      return `Not complete yet. Still to write: ${missing?.join(", ")}.`;
    case "nobody_for_step":
      return `Nobody in this project can do: ${steps?.join(", ")}. Ask a project admin to add someone with the right role.`;
    case "outdated":
      return "It changed while you were working on it. Try again.";
    case "own_work":
      return "Someone else must approve this: you started it or worked on it.";
    case "not_found":
      return "This is no longer available for your role.";
    default:
      return "Something went wrong. Try again.";
  }
}

export function TooLong({ what, text }: { readonly what: string; readonly text: string }) {
  return (
    <ErrorText>
      “{what}” is too long: remove at least {text.length - MAX_ANSWER_LENGTH} characters.
    </ErrorText>
  );
}
