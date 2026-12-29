import type { WorkflowCall } from "@rolarium/client/account";
import type { ConversationCall } from "@rolarium/policy/conversation";

export interface WorkflowRequest {
  readonly role: string;
  readonly method: "GET" | "POST" | "PUT" | "DELETE";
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
    case "task-templates":
      return { role, method: "GET", path: "/api/task-templates" };
    case "repositories":
      return { role, method: "GET", path: "/api/repositories" };
    case "work":
      return { role, method: "GET", path: "/api/task-work" };
    case "start-work": {
      const { project, task, repository } = call;
      return { role, method: "POST", path: "/api/task-work", body: { project, task, repository } };
    }
    case "finish-work":
      if (!isId(call.run)) return null;
      return { role, method: "DELETE", path: `/api/task-work/${call.run}` };
    case "pulls":
    case "linked-tasks":
    case "find-tasks": {
      const { project, repository, pull, search } = call;
      if (!isId(project)) return null;
      const path = `/api/projects/${project}`;
      if (call.call === "find-tasks") {
        const query = new URLSearchParams({ search: String(search) }).toString();
        return { role, method: "GET", path: `${path}/tasks?${query}` };
      }
      const query = new URLSearchParams({ repository: String(repository) }).toString();
      if (call.call === "pulls") return { role, method: "GET", path: `${path}/pulls?${query}` };
      if (!isId(pull)) return null;
      return { role, method: "GET", path: `${path}/pulls/${pull}/tasks?${query}` };
    }
    case "link-task": {
      const { project, repository, pull, task } = call;
      if (!isId(project) || !isId(pull)) return null;
      const path = `/api/projects/${project}/pulls/${pull}/tasks`;
      return { role, method: "POST", path, body: { repository, task } };
    }
    case "new-task": {
      const { template, project } = call;
      return { role, method: "POST", path: "/api/task-drafts", body: { template, project } };
    }
    case "create-task": {
      const { run, version } = call;
      if (!isId(run)) return null;
      return { role, method: "POST", path: `/api/task-drafts/${run}/create`, body: { version } };
    }
    case "run":
    case "cancel":
      if (!isId(call.run)) return null;
      return {
        role,
        method: call.call === "run" ? "GET" : "DELETE",
        path: `/api/workflow-runs/${call.run}`,
      };
    case "publish":
      if (!isId(call.run)) return null;
      return { role, method: "POST", path: `/api/workflow-runs/${call.run}/publish`, body: {} };
    case "start": {
      const { workflow, version, input, project, about } = call;
      if (!isId(workflow)) return null;
      const path = `/api/workflows/${workflow}/runs`;
      return { role, method: "POST", path, body: { version, input, project, about } };
    }
    case "revise": {
      const { workflow, version, revises, request, about } = call;
      if (!isId(workflow)) return null;
      const path = `/api/workflows/${workflow}/runs`;
      return { role, method: "POST", path, body: { version, revises, request, about } };
    }
    case "answer": {
      const { run, position, outcome, result } = call;
      if (!isId(run) || !Number.isSafeInteger(position)) return null;
      const path = `/api/workflow-tasks/${run}/${String(position)}`;
      return { role, method: "POST", path, body: { outcome, result } };
    }
    case "conversation":
    case "draft": {
      const { run, step, basedOn, content } = call;
      return conversationRequest(
        role,
        call.call === "draft"
          ? ({ run, step, call: "save", basedOn, content } as ConversationCall)
          : ({ run, step, call: "read" } as ConversationCall),
      );
    }
    default:
      return null;
  }
}

/** The request for what an agent, or the page next to it, asked about a workflow step. */
export function conversationRequest(role: string, call: ConversationCall): WorkflowRequest | null {
  if (!isId(call.run) || !isId(call.step)) return null;
  const path = `/api/workflow-conversations/${call.run}/${call.step}`;
  switch (call.call) {
    case "read":
      return { role, method: "GET", path };
    case "save": {
      const { basedOn, content } = call;
      return { role, method: "PUT", path: `${path}/draft`, body: { basedOn, content } };
    }
    case "search": {
      const { source, search, destination } = call;
      if (!isId(source)) return null;
      const query = new URLSearchParams({ search, destination }).toString();
      return { role, method: "GET", path: `${path}/${source}?${query}` };
    }
    case "open": {
      const { source, id, destination } = call;
      if (!isId(source)) return null;
      return { role, method: "POST", path: `${path}/${source}/read`, body: { id, destination } };
    }
    default:
      return null;
  }
}

/** Without dots or slashes, so that it cannot lead to another address. */
const isId = (value: unknown): value is string =>
  typeof value === "string" && /^[\w-]{1,100}$/.test(value);
