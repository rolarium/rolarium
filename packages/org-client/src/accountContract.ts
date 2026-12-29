import type { AssignedRole } from "./roleConfig";

/**
 * What the holder of the account tells the page: the desktop app's main process or, in a browser,
 * T3 Code's server. The session token is never part of it.
 */
export interface AccountUser {
  readonly name: string | null;
  readonly email: string | null;
  readonly roles: ReadonlyArray<AssignedRole>;
}

export type AccountState =
  /** No company server is configured: the client shows the demo roles. */
  | { readonly status: "disabled" }
  | { readonly status: "signed-out"; readonly message?: string }
  | { readonly status: "signing-in" }
  /** `offline`: the server did not answer, so user and roles are the last known ones. */
  | {
      readonly status: "signed-in";
      readonly user: AccountUser;
      readonly offline: boolean;
      /** Shared by every window and page. Null until one of them chooses. */
      readonly activeRoleId: string | null;
    };

/** In a browser: `GET` reads, `POST` with a request changes. T3 Code's server answers both. */
export const ACCOUNT_PATH = "/api/rolarium/account";

export type AccountRequest =
  | { readonly action: "sign-in" | "cancel-sign-in" | "sign-out" }
  | { readonly action: "set-role"; readonly role: string };

export interface AccountAnswer {
  readonly state: AccountState;
  /** Where to send the browser to sign in. */
  readonly url?: string;
}

/** In a browser: `POST` with a `WorkflowCall`, answered with a `WorkflowAnswer`. */
export const WORKFLOWS_PATH = "/api/rolarium/workflows";

/**
 * All a page can ask the company server about workflows and projects (ADR 0007, ADR 0020). `role` is the one shown in the
 * page: the server checks that the person has it.
 */
export type WorkflowCall = { readonly role: string } & (
  | { readonly call: "list" | "tasks" | "runs" | "task-templates" | "repositories" | "work" }
  /** A task to write from a template, without a workflow. */
  | {
      readonly call: "new-task";
      readonly template: string;
      readonly project?: string | undefined;
    }
  /** A task of a project to carry out, in one of its repositories. */
  | {
      readonly call: "start-work";
      readonly project: string;
      readonly task: string;
      readonly repository?: string | undefined;
    }
  | { readonly call: "finish-work"; readonly run: string }
  /** Creates it with the text of that `version`, which the person saw. */
  | { readonly call: "create-task"; readonly run: string; readonly version: number }
  /** `publish` tries again after a failure. */
  | { readonly call: "run" | "cancel" | "publish"; readonly run: string }
  | {
      readonly call: "start";
      readonly workflow: string;
      readonly version: number;
      readonly input: Readonly<Record<string, string>>;
      /** Needed only from someone who is in more than one. */
      readonly project?: string | undefined;
      /** The run that published the document it is about (ADR 0025). */
      readonly about?: string | undefined;
    }
  /** Starts a run that changes what `revises`, an earlier one, published. */
  | {
      readonly call: "revise";
      readonly workflow: string;
      readonly version: number;
      readonly revises: string;
      readonly request: string;
      /** Null removes the link that the document has; without it, the link stays. */
      readonly about?: string | null | undefined;
    }
  /** The code of a project: `repository` and `pull` are ids of the company server. */
  | { readonly call: "pulls"; readonly project: string; readonly repository: string }
  | {
      readonly call: "linked-tasks";
      readonly project: string;
      readonly repository: string;
      readonly pull: string;
    }
  | {
      readonly call: "link-task";
      readonly project: string;
      readonly repository: string;
      readonly pull: string;
      readonly task: string;
    }
  | { readonly call: "find-tasks"; readonly project: string; readonly search: string }
  | { readonly call: "conversation"; readonly run: string; readonly step: string }
  | {
      readonly call: "draft";
      readonly run: string;
      readonly step: string;
      /** The version of the draft that `content` replaces. */
      readonly basedOn: number;
      readonly content: string;
    }
  | {
      readonly call: "answer";
      readonly run: string;
      readonly position: number;
      readonly outcome: "done" | "approved" | "rejected";
      readonly result: string;
    }
);

export interface WorkflowAnswer {
  /** The HTTP status of the company server; 0 when it did not answer. */
  readonly status: number;
  readonly body: unknown;
}

export interface AccountBridge {
  readonly getState: () => Promise<AccountState>;
  readonly signIn: () => Promise<void>;
  readonly cancelSignIn: () => Promise<void>;
  readonly signOut: () => Promise<void>;
  /** The holder of the account takes the role's limits from its own copy, never from the page. */
  readonly setActiveRole: (id: string) => Promise<void>;
  readonly callWorkflows: (call: WorkflowCall) => Promise<WorkflowAnswer>;
  readonly onChange: (listener: (state: AccountState) => void) => () => void;
}

declare global {
  interface Window {
    /** Only in the desktop app. */
    readonly rolariumAccount?: AccountBridge;
  }
}
