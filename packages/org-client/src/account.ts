import { useSyncExternalStore } from "react";

import type { AccountState } from "./accountContract";

export type ClientAccount = AccountState | { readonly status: "loading" };

const bridge = typeof window === "undefined" ? undefined : window.rolegateAccount;
const listeners = new Set<() => void>();
let account: ClientAccount = { status: bridge ? "loading" : "disabled" };

function update(next: AccountState) {
  account = next;
  for (const listener of listeners) listener();
}

if (bridge) {
  bridge.onChange(update);
  bridge.getState().then(
    (state) => {
      // A change that arrived meanwhile is newer than this answer.
      if (account.status === "loading") update(state);
    },
    () => update({ status: "signed-out", message: "Accesso non disponibile. Riavvia l'app." }),
  );
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useAccount(): ClientAccount {
  return useSyncExternalStore(subscribe, () => account);
}

export const signIn = () => void bridge?.signIn();
export const cancelSignIn = () => void bridge?.cancelSignIn();
export const setActiveRole = (id: string | null) => void bridge?.setActiveRole(id);
export const signOut = () => void bridge?.signOut();
