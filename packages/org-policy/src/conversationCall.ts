import type { DocumentDestination } from "./documentCheck.ts";
import type { WorkflowStep } from "./stepThread.ts";

/** Where a project's work is, as the company server names it. */
export type ProjectSource = "documents" | "tasks";

/** What an agent can ask the company server about the step it works on (company ADR 0020). */
export type ConversationCall = WorkflowStep &
  (
    | { readonly call: "read" }
    | {
        readonly call: "search";
        readonly source: ProjectSource;
        readonly search: string;
        readonly destination: DocumentDestination;
      }
    | {
        readonly call: "open";
        readonly source: ProjectSource;
        readonly id: string;
        readonly destination: DocumentDestination;
      }
    | { readonly call: "save"; readonly basedOn: number; readonly content: string }
  );

export interface ConversationAnswer {
  /** The HTTP status of the company server; 0 when it did not answer. */
  readonly status: number;
  readonly body: unknown;
}

export const NO_ANSWER: ConversationAnswer = { status: 0, body: null };
