// oxlint-disable effecttsgo/node-builtin-import -- Writes the limits file as the desktop app does.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { assert, describe, it } from "@effect/vitest";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import * as Effect from "effect/Effect";

import { LimitsWriter } from "../../../packages/org-policy/src/limitsFile.ts";
import { startProjectTools } from "../../../packages/org-policy/src/projectTools.ts";
import { stepThreadId } from "../../../packages/org-policy/src/stepThread.ts";
import type { RoleLimits } from "../../../packages/org-policy/src/roleLimits.ts";
import { resolveAgentTools } from "./mcp/resolveAgentTools.ts";
import { claudeMcpQueryOverrides } from "./orchestration-v2/Adapters/ClaudeAdapter.ts";
import { applyRoleLimits } from "./orchestration-v2/RuntimePolicy.ts";

const role: RoleLimits = {
  id: "sales",
  name: "Sales",
  providers: ["claudeAgent"],
  models: [],
  tools: [{ server: "crm", allow: ["search"] }],
  maxRuntimeMode: "auto-accept-edits",
};

const resolve = (
  runtimeMode: RuntimeMode,
  input: { readonly role?: RoleLimits | null; readonly driver?: string } = {},
) =>
  applyRoleLimits({
    role,
    driver: "claudeAgent",
    supportedRuntimeModes: undefined,
    threadId: ThreadId.make("thread:role"),
    policy: { runtimeMode, interactionMode: "default", cwd: "/work" },
    ...input,
  });

// Guards what our package changes in T3 Code's server. A failure after an upstream merge means a
// hook listed in UPSTREAM_PATCHES.md needs attention.
describe("role limits", () => {
  it.effect("starts a turn within the role's autonomy", () =>
    Effect.gen(function* () {
      const lowered = yield* resolve("full-access");
      assert.deepInclude(lowered, { runtimeMode: "auto-accept-edits", role });
      assert.equal(lowered.maxRuntimeMode, "auto-accept-edits");
      assert.equal((yield* resolve("approval-required")).runtimeMode, "approval-required");
    }),
  );

  it.effect("starts no turn without a role or on an agent the role leaves out", () =>
    Effect.gen(function* () {
      for (const input of [{ role: null }, { driver: "codex" }]) {
        const refused = yield* resolve("approval-required", input).pipe(Effect.flip);
        assert.equal(refused._tag, "RuntimePolicyRoleError");
      }
    }),
  );

  it.effect("gives a session only the role's MCP servers", () =>
    Effect.gen(function* () {
      const transport = { type: "http" as const, url: "https://example.test/mcp", headers: [] };
      const settings = {
        ...DEFAULT_SERVER_SETTINGS,
        mcpServers: {
          crm: { enabled: true, transport },
          personal: { enabled: true, transport },
        },
      } as typeof DEFAULT_SERVER_SETTINGS;
      const names = () => resolveAgentTools(settings, null).servers.map(({ name }) => name);
      assert.deepEqual(names(), ["crm", "personal"]);

      const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "rolarium-server-"));
      const before = { ...process.env };
      try {
        const writer = new LimitsWriter();
        writer.open(NodePath.join(folder, "limits"));
        assert.deepEqual(names(), []);
        writer.write(role, Number.MAX_SAFE_INTEGER);
        assert.deepEqual(names(), ["crm"]);
        // A conversation about a workflow step also gets our own server, whatever the role lists.
        yield* Effect.promise(startProjectTools);
        const thread = stepThreadId(
          { run: "0f8fad5b-d9cb-469f-a165-70867728950e", step: "draft" },
          "00000000",
        );
        const tools = resolveAgentTools(settings, null, undefined, thread);
        assert.deepEqual(
          tools.servers.map(({ name }) => name),
          ["crm", "rolarium-project"],
        );
        const { allowedTools = [] } = claudeMcpQueryOverrides({
          mcpSession: { endpoint: "", authorizationHeader: "", tools } as never,
          readOnlySandbox: false,
        });
        assert.include(allowedTools, "mcp__rolarium-project__*");
        assert.notInclude(allowedTools, "mcp__crm__*");
      } finally {
        process.env = before;
        NodeFS.rmSync(folder, { recursive: true });
      }
    }),
  );
});
