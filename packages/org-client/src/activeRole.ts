import { useMemo, useSyncExternalStore } from "react";

import { useAccount } from "./account";
import { resolveActiveRole, type Role, ROLE_EXPERIENCES, toRole } from "./roles";

const STORAGE_KEY = "rolegate:active-role";
const listeners = new Set<() => void>();
let selectedId: string | null | undefined;

function readSelectedId(): string | null {
  if (selectedId === undefined) {
    try {
      selectedId = window.localStorage.getItem(STORAGE_KEY);
    } catch {
      selectedId = null;
    }
  }
  return selectedId;
}

export function selectRole(id: string) {
  selectedId = id;
  try {
    window.localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Storage can be blocked; the choice still lasts until the page closes.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The roles the company server assigned, or the demo ones without a server. */
export function useAssignedRoles(): readonly Role[] {
  const account = useAccount();
  return useMemo(() => {
    if (account.status === "disabled") return ROLE_EXPERIENCES;
    return account.status === "signed-in" ? account.user.roles.map(toRole) : [];
  }, [account]);
}

export function useActiveRole(): Role | undefined {
  return resolveActiveRole(useAssignedRoles(), useSyncExternalStore(subscribe, readSelectedId));
}
