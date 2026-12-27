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
export const ACCOUNT_PATH = "/api/rolegate/account";

export type AccountRequest =
  | { readonly action: "sign-in" | "cancel-sign-in" | "sign-out" }
  | { readonly action: "set-role"; readonly role: string };

export interface AccountAnswer {
  readonly state: AccountState;
  /** Where to send the browser to sign in. */
  readonly url?: string;
}

export interface AccountBridge {
  readonly getState: () => Promise<AccountState>;
  readonly signIn: () => Promise<void>;
  readonly cancelSignIn: () => Promise<void>;
  readonly signOut: () => Promise<void>;
  /** The holder of the account takes the role's limits from its own copy, never from the page. */
  readonly setActiveRole: (id: string) => Promise<void>;
  readonly onChange: (listener: (state: AccountState) => void) => () => void;
}

declare global {
  interface Window {
    /** Only in the desktop app. */
    readonly rolegateAccount?: AccountBridge;
  }
}
