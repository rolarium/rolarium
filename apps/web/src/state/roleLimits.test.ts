import type { RoleLimits } from "@rolegate/policy";
import type { ServerConfig } from "@t3tools/contracts/server";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { expect, it } from "vite-plus/test";

import { limitConfig } from "./roleLimits";

const role: RoleLimits = {
  id: "sales",
  name: "Sales",
  providers: ["claudeAgent"],
  tools: [],
  maxRuntimeMode: "approval-required",
};
const config = {
  providers: [
    { instanceId: "claudeAgent", driver: "claudeAgent", enabled: true, status: "ready" },
    { instanceId: "codex", driver: "codex", enabled: true, status: "ready" },
  ],
  settings: { ...DEFAULT_SERVER_SETTINGS, defaultRuntimeMode: "full-access" },
} as unknown as ServerConfig;
const enabled = (value: ServerConfig) =>
  value.providers.filter((provider) => provider.enabled).map(({ driver }) => String(driver));

it("offers only what the active role allows", () => {
  const limited = limitConfig(config, role);
  expect(enabled(limited)).toEqual(["claudeAgent"]);
  expect(limited.settings.defaultRuntimeMode).toBe("approval-required");
  expect(limited.managedPolicy?.limits?.maxRuntimeMode).toBe("approval-required");
  expect(enabled(limitConfig(config, null))).toEqual([]);
});

it("never widens an administrator's own policy", () => {
  const managed: ServerConfig = {
    ...config,
    managedPolicy: {
      organization: "Example Corp",
      lockedSettings: ["defaultRuntimeMode"],
      limits: { maxRuntimeMode: "auto-accept-edits", connect: false },
    },
  };
  const limited = limitConfig(managed, { ...role, maxRuntimeMode: "full-access" });
  expect(limited.managedPolicy).toMatchObject({
    lockedSettings: ["defaultRuntimeMode"],
    limits: { maxRuntimeMode: "auto-accept-edits", connect: false },
  });
});
