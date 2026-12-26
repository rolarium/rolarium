import type { RoleLimits } from "@rolegate/policy";
import { useMemo, useSyncExternalStore } from "react";

import { setActiveRole, useAccount } from "./account";
import { DEMO_ROLES, resolveActiveRole, type Role, toRole } from "./roles";

const STORAGE_KEY = "rolegate:active-role";
const listeners = new Set<() => void>();
const limitsListeners = new Set<() => void>();
let limits: RoleLimits | null | undefined;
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

/** Tells what is outside React which role is active. */
export function activateRole(role: Role | undefined) {
  setActiveRole(role?.id ?? null);
  if (role?.limits === limits) return;
  limits = role?.limits;
  for (const listener of limitsListeners) listener();
}

/** Undefined while no role limits the agents: without a company server, or before sign-in. */
export const getActiveLimits = () => limits;

export function onActiveLimitsChange(listener: () => void) {
  limitsListeners.add(listener);
  return () => {
    limitsListeners.delete(listener);
  };
}

/** The roles the company server assigned, or the demo ones without a server. */
export function useAssignedRoles(): readonly Role[] {
  const account = useAccount();
  return useMemo(() => {
    if (account.status === "disabled") return DEMO_ROLES;
    return account.status === "signed-in" ? account.user.roles.map(toRole) : [];
  }, [account]);
}

export function useActiveRole(): Role | undefined {
  return resolveActiveRole(useAssignedRoles(), useSyncExternalStore(subscribe, readSelectedId));
}
