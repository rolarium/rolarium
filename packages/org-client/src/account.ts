import { useSyncExternalStore } from "react";

import type { WorkflowAnswer, WorkflowCall } from "./accountContract";
import { startWebAccount, type WebAccountState } from "./webAccount";

export type ClientAccount = WebAccountState | { readonly status: "loading" };

const desktop = typeof window === "undefined" ? undefined : window.rolariumAccount;
const listeners = new Set<() => void>();
let account: ClientAccount = { status: "loading" };

function update(next: ClientAccount) {
  account = next;
  for (const listener of listeners) listener();
}

const web = desktop || typeof window === "undefined" ? undefined : startWebAccount(update);
const holder = desktop ?? web;

if (desktop) {
  desktop.onChange(update);
  desktop.getState().then(
    (state) => {
      // A change that arrived meanwhile is newer than this answer.
      if (account.status === "loading") update(state);
    },
    () => update({ status: "signed-out", message: "Sign-in is not available. Restart the app." }),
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

/** Whether signing in leaves this page, instead of opening a browser beside the app. */
export const signsInHere = web !== undefined;

export const signIn = () => void holder?.signIn();
export const cancelSignIn = () => void holder?.cancelSignIn();
export const signOut = () => void holder?.signOut();

/** Shown at once; the holder of the account confirms it. */
export function setActiveRole(id: string) {
  if (account.status !== "signed-in") return;
  update({ ...account, activeRoleId: id });
  void holder?.setActiveRole(id);
}

export async function callWorkflows(call: WorkflowCall): Promise<WorkflowAnswer> {
  try {
    return (await holder?.callWorkflows(call)) ?? NO_ANSWER;
  } catch {
    return NO_ANSWER;
  }
}
const NO_ANSWER: WorkflowAnswer = { status: 0, body: null };

/** T3 Code may have let this browser in since the last answer. */
export function recheckPairing() {
  if (account.status === "unpaired") web?.refresh();
}
