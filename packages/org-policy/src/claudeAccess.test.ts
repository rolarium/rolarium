import { describe, expect, it } from "vite-plus/test";

import { claudeAccessEnvironment, claudeAccessSettings } from "./claudeAccess.ts";
import type { RoleLimits } from "./roleLimits.ts";

const role: RoleLimits = {
  id: "qa",
  name: "QA",
  providers: ["claudeAgent"],
  models: [],
  tools: [],
  maxRuntimeMode: "approval-required",
};
const relay = { url: "http://127.0.0.1:1234", key: "relay-key" };

describe("Claude access", () => {
  it("changes nothing without a company server, or with each person's own sign-in", () => {
    for (const limits of [undefined, { ...role, claude: "own-login" as const }]) {
      expect(claudeAccessEnvironment(limits)).toEqual({});
      expect(claudeAccessSettings(limits)).toEqual({});
    }
  });

  it("sends Claude Code to the relay, and keeps the key out of the settings", () => {
    const limits = { ...role, claude: relay };
    expect(claudeAccessEnvironment(limits)).toMatchObject({
      ANTHROPIC_BASE_URL: relay.url,
      ANTHROPIC_AUTH_TOKEN: relay.key,
      ANTHROPIC_API_KEY: "",
      CLAUDE_CODE_ENTRYPOINT: "t3-code",
      CLAUDE_CODE_USE_BEDROCK: "",
    });
    const settings = claudeAccessSettings(limits);
    expect(settings).toMatchObject({ ANTHROPIC_BASE_URL: relay.url, CLAUDE_CODE_USE_BEDROCK: "" });
    expect(JSON.stringify(settings)).not.toContain(relay.key);
  });

  it("never falls back to a person's sign-in when there is no relay", () => {
    for (const limits of [null, role]) {
      const environment = claudeAccessEnvironment(limits);
      expect(environment.ANTHROPIC_BASE_URL).toBe("http://127.0.0.1:9");
      expect(environment.ANTHROPIC_AUTH_TOKEN).not.toBe("");
    }
  });
});
