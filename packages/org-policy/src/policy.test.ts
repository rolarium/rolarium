// oxlint-disable effecttsgo/node-builtin-import -- Uses real files, outside T3 Code's Effect runtime.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { createLimitsReader, LimitsWriter } from "./limitsFile.ts";
import {
  allowsClaudeTool,
  allowsCopilotTool,
  limitRuntimeMode,
  readRoleLimits,
  type RoleLimits,
} from "./roleLimits.ts";

const config = {
  schema: 1,
  name: "Sales",
  agent: { instructions: " Rispondi in italiano. ", providers: ["claudeAgent"] },
  tools: [
    { server: "crm", allow: ["search"] },
    { server: "Company Docs", allow: "all" },
  ],
  policy: { maxRuntimeMode: "auto-accept-edits" },
};
const sales = readRoleLimits({ id: "sales", config }) as RoleLimits;

describe("role limits", () => {
  it("reads the published configuration", () => {
    expect(sales).toEqual({
      id: "sales",
      name: "Sales",
      instructions: "Rispondi in italiano.",
      providers: ["claudeAgent"],
      models: [],
      tools: config.tools,
      maxRuntimeMode: "auto-accept-edits",
    });
  });

  it.each([
    ["schema", { ...config, schema: 2 }],
    ["provider", { ...config, agent: {} }],
    ["strumenti", { ...config, tools: [{ server: "crm", allow: "some" }] }],
    ["autonomia", { ...config, policy: { maxRuntimeMode: "unlimited" } }],
    ["configurazione", null],
  ])("allows nothing when it cannot read: %s", (_part, value) => {
    expect(readRoleLimits({ id: "sales", config: value })).toBeNull();
  });

  it.each([
    ["Bash", "bash", true],
    ["mcp__t3-code__t3_context", "t3-code-t3_context", true],
    ["mcp__crm__search", "crm-search", true],
    ["mcp__crm__search_all", "crm-search_all", false],
    ["mcp__crm__delete", "crm-delete", false],
    ["mcp__Company_Docs__read", "Company_Docs-read", true],
    ["mcp__other__search", "other-search", false],
    ["mcp__rolarium-project__read_task", "rolarium-project-read_task", true],
  ])("checks MCP tools: %s", (claude, copilot, allowed) => {
    expect(allowsClaudeTool(sales, claude, {})).toBe(allowed);
    expect(allowsCopilotTool(sales, copilot)).toBe(allowed);
  });

  it("checks MCP resources, which belong to no single tool", () => {
    const read = (server?: string) => allowsClaudeTool(sales, "ReadMcpResourceTool", { server });
    expect([read("Company Docs"), read("crm"), read("other"), read()]).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  it("lowers a mode to the closest one the provider has, and never raises it", () => {
    const all = ["approval-required", "auto-accept-edits", "auto", "full-access"] as const;
    expect(limitRuntimeMode(sales, "full-access", all)).toBe("auto-accept-edits");
    expect(limitRuntimeMode(sales, "approval-required", all)).toBe("approval-required");
    expect(limitRuntimeMode(sales, "full-access", ["approval-required", "full-access"])).toBe(
      "approval-required",
    );
    expect(limitRuntimeMode(sales, "full-access", ["full-access"])).toBeUndefined();
  });
});

describe("limits file", () => {
  const later = Number.MAX_SAFE_INTEGER;
  let folder: string;
  let path: string;
  let environment: NodeJS.ProcessEnv;

  beforeEach(() => {
    folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "rolarium-limits-"));
    path = NodePath.join(folder, "limits");
    environment = {};
  });
  afterEach(() => NodeFS.rmSync(folder, { recursive: true }));

  it("follows the active role while the server runs", () => {
    const read = createLimitsReader(environment);
    expect(read()).toBeUndefined();
    // Nothing starts before someone signs in, here or in the desktop app.
    expect(createLimitsReader({ ROLARIUM_SERVER_URL: "https://rolarium.example" })()).toBeNull();
    const writer = new LimitsWriter(environment);
    expect(read()).toBeNull();
    writer.open(path);
    expect(read()).toBeNull();
    writer.write(sales, later);
    expect(read()).toEqual(sales);
    writer.write(null);
    expect(read()).toBeNull();
    writer.write(sales, 1);
    expect(read()).toBeNull();
  });

  it("refuses a file that was changed, put back or signed by someone else", () => {
    const writer = new LimitsWriter(environment);
    writer.open(path);
    const read = createLimitsReader(environment);
    writer.write({ ...sales, maxRuntimeMode: "full-access" }, later);
    const older = NodeFS.readFileSync(path, "utf8");
    expect(read()).not.toBeNull();
    writer.write(sales, later);
    const current = NodeFS.readFileSync(path, "utf8");
    expect(read()).toEqual(sales);

    NodeFS.writeFileSync(path, older);
    expect(read()).toBeNull();
    NodeFS.writeFileSync(path, current.replace("auto-accept-edits", "full-access"));
    expect(read()).toBeNull();
    const other = new LimitsWriter({});
    other.open(path);
    for (let count = 0; count < 5; count += 1) other.write(sales, later);
    expect(read()).toBeNull();
    NodeFS.rmSync(path);
    expect(read()).toBeNull();
  });
});
