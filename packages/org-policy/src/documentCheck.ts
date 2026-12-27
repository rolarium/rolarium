/** A service of the company's list of models is a destination of its own. */
export type DocumentDestination = "claudeAgent" | "githubCopilot" | `service:${string}`;

export interface DocumentCheck {
  /** Of the document's bytes, in hexadecimal. The content never leaves this computer. */
  readonly sha256: string;
  readonly destination: DocumentDestination;
  /** `project` for the files of the folder the agent works on, such as source code. */
  readonly kind: "document" | "project";
  /** Shown to whoever must approve. */
  readonly name?: string;
}

export interface DocumentAnswer {
  readonly decision: "allow" | "approval" | "block";
  /** False when no decision came from the server: the document is blocked for that alone. */
  readonly answered: boolean;
}

export const BLOCKED: DocumentAnswer = { decision: "block", answered: false };

/** Anything but a decision this version knows blocks. */
export function readAnswer(value: unknown): DocumentAnswer {
  const decision =
    typeof value === "object" && value !== null && "decision" in value ? value.decision : undefined;
  if (decision !== "allow" && decision !== "approval" && decision !== "block") return BLOCKED;
  return { decision, answered: true };
}
