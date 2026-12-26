import type { AssignedRole } from "./roleConfig";

/** What the desktop app's main process tells the window. The session token is never part of it. */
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
  | { readonly status: "signed-in"; readonly user: AccountUser; readonly offline: boolean };

export interface AccountBridge {
  readonly getState: () => Promise<AccountState>;
  readonly signIn: () => Promise<void>;
  readonly cancelSignIn: () => Promise<void>;
  readonly signOut: () => Promise<void>;
  /** The main process takes the role's limits from its own copy, never from the window. */
  readonly setActiveRole: (id: string | null) => Promise<void>;
  readonly onChange: (listener: (state: AccountState) => void) => () => void;
}

declare global {
  interface Window {
    /** Only in the desktop app. */
    readonly rolegateAccount?: AccountBridge;
  }
}
