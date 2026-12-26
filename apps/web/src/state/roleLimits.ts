import { getActiveLimits, onActiveLimitsChange } from "@rolegate/client";
import { allowsProvider, type RoleLimits } from "@rolegate/policy";
import type { ManagedPolicySummary } from "@t3tools/contracts/managedPolicy";
import { isRuntimeModeAbove } from "@t3tools/contracts/providerPolicy";
import type { ServerConfig } from "@t3tools/contracts/server";
import * as Atom from "effect/reactivity/Atom";

/**
 * Shows the active role's limits as T3 Code shows an administrator's: agents it leaves out are
 * off, modes above its limit cannot be chosen. The server enforces them on its own.
 */
export function limitConfig(config: ServerConfig, role: RoleLimits | null): ServerConfig {
  const allowed = (driver: string) => role !== null && allowsProvider(role, driver);
  const providers = config.providers.map((provider) =>
    allowed(provider.driver)
      ? provider
      : // Pickers read "enabled" again from the settings, so it is not enough on its own.
        ({ ...provider, enabled: false, status: "disabled", availability: "unavailable" } as const),
  );
  if (role === null) return { ...config, providers };
  const policy = config.managedPolicy;
  const ceiling = policy?.limits?.maxRuntimeMode;
  const maxRuntimeMode =
    ceiling !== undefined && isRuntimeModeAbove(role.maxRuntimeMode, ceiling)
      ? ceiling
      : role.maxRuntimeMode;
  const managedPolicy: ManagedPolicySummary = {
    lockedSettings: [],
    ...policy,
    organization: `Rolegate (${role.name})`,
    limits: { ...policy?.limits, maxRuntimeMode },
  };
  // New conversations start in the default mode.
  const settings = isRuntimeModeAbove(config.settings.defaultRuntimeMode, maxRuntimeMode)
    ? { ...config.settings, defaultRuntimeMode: maxRuntimeMode }
    : config.settings;
  return { ...config, providers, managedPolicy, settings };
}

const unlimited = (config: ServerConfig) => config;

const limitsFor = (role: RoleLimits | null | undefined) =>
  role === undefined ? unlimited : (config: ServerConfig) => limitConfig(config, role);

export const roleLimitsAtom = Atom.make((get) => {
  get.addFinalizer(onActiveLimitsChange(() => get.setSelf(limitsFor(getActiveLimits()))));
  return limitsFor(getActiveLimits());
}).pipe(Atom.keepAlive, Atom.withLabel("web-role-limits"));
