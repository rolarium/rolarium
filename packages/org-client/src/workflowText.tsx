import type { WorkflowAnswer } from "./accountContract";
import { ErrorText } from "./form";

/** The limit the company server puts on what a person writes. */
export const MAX_ANSWER_LENGTH = 50_000;

export function messageOf({ status, body }: WorkflowAnswer): string {
  if (status === 0) return "The company server did not answer. Try again.";
  const { error, missing, steps, problem } = (body ?? {}) as {
    readonly error?: unknown;
    readonly missing?: ReadonlyArray<string>;
    readonly steps?: ReadonlyArray<string>;
    readonly problem?: string;
  };
  // The place of a project's documents, tasks or code.
  if (typeof error === "string" && error.startsWith("connection_")) {
    return error === "connection_not_found"
      ? "It is no longer there. Reload the page."
      : publishingProblem(error.slice("connection_".length));
  }
  switch (error) {
    case "closed":
      return "This step is already closed.";
    case "incomplete":
      return `Not complete yet. Still to write: ${missing?.join(", ")}.`;
    case "nobody_for_step":
      return `Nobody in this project can do: ${steps?.join(", ")}. Ask a project admin to add someone with the right role.`;
    case "nowhere_to_publish":
      return `This project does not say where to publish: ${steps?.join(", ")}. Ask a project admin to choose a place.`;
    case "not_changeable":
      return "Someone else is changing this document, or it is no longer available. Choose another one.";
    case "unknown_document":
      return "The document it is about is no longer available. Choose another one.";
    case "not_created":
      return problem === "unreachable"
        ? "The place did not answer, and the task may be there already. Try again: it will not be created twice."
        : publishingProblem(problem ?? "");
    case "not_connected":
      return "This project has no place for tasks. Ask a project admin to connect one.";
    case "repository_required":
      return "The project's repositories changed. Reload the page and choose one.";
    case "busy":
      return "The task is being created. Wait a moment.";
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

/** Why something approved was not published, and who can do something about it. */
export function publishingProblem(problem: string): string {
  switch (problem) {
    case "title_taken":
      return "Another document there has this title. Rename or move it, then try again.";
    case "conflict":
      return "Someone changed it there after it was published, so it was left as it is. Move or delete that document, then try again.";
    case "not_found":
      return "The place no longer exists. Ask a project admin to choose another.";
    case "no_destination":
      return "The project no longer says where to publish it. Ask a project admin to choose a place.";
    case "not_allowed":
      return "The project can no longer use that connection. Ask a project admin.";
    case "not_configured":
      return "The connection is not set up on the server. Ask your admin.";
    case "too_large":
      return "It is too large for that place.";
    case "access_denied":
      return "The connection's key was refused: it may have expired or lack a permission. Ask your admin.";
    case "refused":
      return "It was not accepted there: that place may require information that nobody gave it. Ask your admin.";
    default:
      return "The place did not answer. Try again later.";
  }
}

export function TooLong({ what, text }: { readonly what: string; readonly text: string }) {
  return (
    <ErrorText>
      “{what}” is too long: remove at least {text.length - MAX_ANSWER_LENGTH} characters.
    </ErrorText>
  );
}
