/**
 * A role as the company server publishes it. The server checks it against the full schema in
 * `server/src/roleConfig.ts` of the platform repository; these types follow its `schema: 1`.
 *
 * `agent`, `tools` and `policy` limit the agents: `@rolarium/policy` reads them.
 *
 * A newer server can send kinds this app does not know: `roles.ts` leaves them out.
 */
export interface RoleConfig {
  readonly schema: 1;
  readonly name: string;
  readonly shortName: string;
  readonly screens: ReadonlyArray<ScreenConfig>;
}

export type ScreenConfig = {
  readonly id: string;
  readonly label: string;
  readonly icon: string;
} & (
  | { readonly type: "page"; readonly page: string }
  | { readonly type: "blocks"; readonly title: string; readonly blocks: ReadonlyArray<Block> }
);

export type Block =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "buttons"; readonly buttons: ReadonlyArray<RoleButton> };

export interface RoleButton {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  readonly fields: ReadonlyArray<ButtonField>;
  readonly run: ButtonRun;
}

export interface ButtonField {
  readonly id: string;
  readonly label: string;
  readonly placeholder?: string;
  readonly multiline?: boolean;
}

/** In a template, `{{fieldId}}` is replaced with the submitted value. */
export type ButtonRun =
  | { readonly type: "prompt"; readonly prompt: string }
  | { readonly type: "skill"; readonly skill: string; readonly input?: string }
  | {
      readonly type: "tool";
      readonly server: string;
      readonly tool: string;
      readonly arguments: Readonly<Record<string, string>>;
    }
  /** The fields to fill in are the workflow's own. */
  | { readonly type: "workflow"; readonly workflow: string }
  /** Writes a task from a template of the company, and creates it. It has no fields. */
  | { readonly type: "task"; readonly template: string };

/** Those that end in a draft for the agent. */
export type PromptRun = Exclude<ButtonRun, { readonly type: "workflow" | "task" }>;

/** A role assigned to the signed-in user. */
export interface AssignedRole {
  readonly id: string;
  readonly name: string;
  readonly version: number;
  /** `unknown` until its `schema` is one this app can show. */
  readonly config: unknown;
  /** The models of other services it includes. Absent from an older server. */
  readonly models?: unknown;
}
