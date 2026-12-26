import { useSyncExternalStore } from "react";

import { DEMO_ROLES, resolveActiveRole, type Role } from "./roles";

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

export function useActiveRole(): Role {
  return resolveActiveRole(DEMO_ROLES, useSyncExternalStore(subscribe, readSelectedId));
}
