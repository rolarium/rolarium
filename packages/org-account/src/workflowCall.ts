import type { WorkflowCall } from "@rolarium/client/account";

export interface WorkflowRequest {
  readonly role: string;
  readonly method: "GET" | "POST" | "DELETE";
  readonly path: string;
  readonly body?: unknown;
}

/**
 * The request to the company server for what a page asked. Null for anything else: a page can
 * reach nothing but these addresses with the person's session.
 */
export function readWorkflowCall(value: unknown): WorkflowRequest | null {
  if (typeof value !== "object" || value === null) return null;
  const call = value as Partial<Record<string, unknown>> & { readonly call?: WorkflowCall["call"] };
  const { role } = call;
  // It becomes a header.
  if (typeof role !== "string" || !/^[\w-]{1,100}$/.test(role)) return null;
  switch (call.call) {
    case "list":
      return { role, method: "GET", path: "/api/workflows" };
    case "tasks":
      return { role, method: "GET", path: "/api/workflow-tasks" };
    case "runs":
      return { role, method: "GET", path: "/api/workflow-runs" };
    case "run":
    case "cancel":
      if (!isId(call.run)) return null;
      return {
        role,
        method: call.call === "run" ? "GET" : "DELETE",
        path: `/api/workflow-runs/${call.run}`,
      };
    case "start": {
      const { workflow, version, input } = call;
      if (!isId(workflow)) return null;
      const path = `/api/workflows/${workflow}/runs`;
      return { role, method: "POST", path, body: { version, input } };
    }
    case "answer": {
      const { run, position, outcome, result } = call;
      if (!isId(run) || !Number.isSafeInteger(position)) return null;
      const path = `/api/workflow-tasks/${run}/${String(position)}`;
      return { role, method: "POST", path, body: { outcome, result } };
    }
    default:
      return null;
  }
}

/** Without dots or slashes, so that it cannot lead to another address. */
const isId = (value: unknown): value is string =>
  typeof value === "string" && /^[\w-]{1,100}$/.test(value);
