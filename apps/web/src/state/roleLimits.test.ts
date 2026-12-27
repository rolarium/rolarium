import type { RoleLimits } from "@rolegate/policy";
import type { ServerConfig } from "@t3tools/contracts/server";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { expect, it } from "vite-plus/test";

import { limitConfig } from "./roleLimits";

const role: RoleLimits = {
  id: "sales",
  name: "Sales",
  providers: ["claudeAgent"],
  models: [],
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
  expect(limited.providers[1]?.message).toBe("The Sales role does not include this agent.");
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

it("offers the role's models of other services, whatever OpenCode has listed", () => {
  const openCode = {
    instanceId: "opencode",
    driver: "opencode",
    enabled: true,
    installed: true,
    status: "warning",
    auth: { status: "unknown" },
    message: "It did not list any models yet.",
    models: [{ slug: "personal/model" }],
    workspaceSnapshots: [{ cwd: "/work", skills: [], models: [{ slug: "personal/model" }] }],
  };
  const withOpenCode = {
    ...config,
    providers: [...config.providers, openCode],
  } as unknown as ServerConfig;
  expect(enabled(limitConfig(withOpenCode, role))).toEqual(["claudeAgent"]);

  const models = [{ id: "qwen", name: "Qwen", serviceId: "gpu", serviceName: "GPU" }];
  const limited = limitConfig(withOpenCode, { ...role, providers: [], models });
  expect(enabled(limited)).toEqual(["opencode"]);
  const provider = limited.providers.find(({ driver }) => driver === "opencode");
  expect(provider).toMatchObject({
    status: "ready",
    models: [{ slug: "rolegate/qwen", name: "Qwen", subProvider: "GPU" }],
    workspaceSnapshots: [{ cwd: "/work" }],
  });
  expect(JSON.stringify(provider)).not.toContain("personal/model");

  const off = { ...openCode, enabled: false, status: "disabled" };
  const withOff = { ...config, providers: [off] } as unknown as ServerConfig;
  expect(limitConfig(withOff, { ...role, models }).providers[0]).toMatchObject({
    enabled: false,
    status: "disabled",
  });
});
