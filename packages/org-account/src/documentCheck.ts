export interface DocumentCheck {
  /** Of the document's bytes, in hexadecimal. The content never leaves this computer. */
  readonly sha256: string;
  readonly destination: "claudeAgent" | "githubCopilot";
  /** The classification written in the document, if any. */
  readonly level?: string;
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
export function readAnswer({ decision }: Readonly<Record<string, unknown>>): DocumentAnswer {
  if (decision !== "allow" && decision !== "approval" && decision !== "block") return BLOCKED;
  return { decision, answered: true };
}
