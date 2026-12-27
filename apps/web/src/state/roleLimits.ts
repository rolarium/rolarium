import { getActiveLimits, onActiveLimitsChange } from "@rolegate/client";
import { allowsProvider, type RoleLimits } from "@rolegate/policy";
import { modelSlug } from "@rolegate/policy/opencode";
import type { ManagedPolicySummary } from "@t3tools/contracts/managedPolicy";
import { isRuntimeModeAbove } from "@t3tools/contracts/providerPolicy";
import type { ServerConfig, ServerProvider } from "@t3tools/contracts/server";
import * as Atom from "effect/reactivity/Atom";

/**
 * Shows the active role's limits as T3 Code shows an administrator's: agents it leaves out are
 * off, modes above its limit cannot be chosen. The server enforces them on its own.
 */
export function limitConfig(config: ServerConfig, role: RoleLimits | null): ServerConfig {
  const allowed = (driver: string) => role !== null && allowsProvider(role, driver);
  const reason = role ? `The ${role.name} role does not include this agent.` : "No active role.";
  const providers = config.providers.map((provider) =>
    allowed(provider.driver)
      ? withRoleModels(provider, role)
      : // Pickers read "enabled" again from the settings, so it is not enough on its own.
        ({
          ...provider,
          enabled: false,
          status: "disabled",
          availability: "unavailable",
          message: reason,
        } as const),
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

/** OpenCode lists what it knew when it started, and nothing before the person signs in. */
function withRoleModels(provider: ServerProvider, role: RoleLimits | null): ServerProvider {
  if (role === null || provider.driver !== "opencode") return provider;
  const models = role.models.map((model, index) => ({
    slug: modelSlug(model),
    name: model.name,
    subProvider: model.serviceName,
    isCustom: false,
    ...(index === 0 && { isDefault: true }),
    capabilities: null,
  }));
  const { message: _message, workspaceSnapshots, ...known } = provider;
  const rest = {
    ...known,
    ...(workspaceSnapshots && {
      workspaceSnapshots: workspaceSnapshots.map(({ models: _models, ...snapshot }) => snapshot),
    }),
  };
  // The person has to turn OpenCode on and install it, as for Copilot.
  if (!provider.enabled || !provider.installed || provider.status === "error") {
    return { ...provider, ...rest, models };
  }
  return { ...rest, models, status: "ready", auth: { status: "authenticated" } };
}

const unlimited = (config: ServerConfig) => config;

const limitsFor = (role: RoleLimits | null | undefined) =>
  role === undefined ? unlimited : (config: ServerConfig) => limitConfig(config, role);

export const roleLimitsAtom = Atom.make((get) => {
  get.addFinalizer(onActiveLimitsChange(() => get.setSelf(limitsFor(getActiveLimits()))));
  return limitsFor(getActiveLimits());
}).pipe(Atom.keepAlive, Atom.withLabel("web-role-limits"));
