// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-fetch -- Asks the guard as the plugin does. `openCode.live.test.ts` runs the plugin itself.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";

import type { DocumentCheck } from "./documentCheck.ts";
import { setActiveAccount } from "./limitsFile.ts";
import { refuseVersion, refuseWriting, writingModel } from "./openCode.ts";
import {
  guardSession,
  openCodeCatalog,
  openCodeEnvironment,
  refuseMessage,
} from "./openCodeGuard.ts";
import {
  allowsOpenCodeTool,
  allowsProvider,
  readRoleLimits,
  type RoleLimits,
} from "./roleLimits.ts";

const qwen = { id: "qwen", name: "Qwen", serviceId: "gpu", serviceName: "GPU" };
const small = { id: "small", name: "Small", serviceId: "gpu", serviceName: "GPU" };
const chat = { id: "chat", name: "Chat", serviceId: "deepseek", serviceName: "DeepSeek" };
const relay = { url: "http://127.0.0.1:1", key: "relay-key" };
const role: RoleLimits = {
  id: "qa",
  name: "QA",
  providers: [],
  models: [qwen, small, chat],
  tools: [
    { server: "crm", allow: ["find.one"] },
    { server: "Company Docs", allow: "all" },
  ],
  maxRuntimeMode: "auto",
  openCode: { relay, models: [qwen, small, chat] },
};

let project: string;
let environment: NodeJS.ProcessEnv;
let active: RoleLimits | null;
let checks: Array<DocumentCheck>;

beforeAll(async () => {
  project = NodeFS.realpathSync(NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "rolarium-")));
  NodeFS.mkdirSync(NodePath.join(project, "docs"));
  NodeFS.writeFileSync(NodePath.join(project, "docs/pay.csv"), "salaries");
});
beforeEach(async () => {
  active = role;
  checks = [];
  setActiveAccount({
    callConversation: async () => ({ status: 0, body: null }),
    limits: () => active,
    checkDocument: async (check) => {
      checks.push(check);
      return { decision: "block", answered: true };
    },
  });
  environment = await openCodeEnvironment({ HOME: "/home/ada", OPENCODE_CONFIG: "/own.json" });
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => NodeFS.rmSync(project, { recursive: true }));

const turn = (model: string, previous?: string) => ({
  policy: { role, cwd: project },
  model,
  previous,
  attachmentsDir: NodePath.join(project, "attachments"),
});
const ask = async (question: object, key = environment.ROLARIUM_GUARD_KEY!) => {
  const response = await fetch(environment.ROLARIUM_GUARD_URL!, {
    method: "POST",
    headers: { "x-rolarium-key": key },
    body: JSON.stringify(question),
  });
  return response.ok ? response.json() : response.status;
};

it("reads the models of a role, and opens OpenCode only to a role that has some", () => {
  const config = {
    schema: 1,
    name: "QA",
    agent: { providers: [], models: ["qwen"] },
    tools: [],
    policy: { maxRuntimeMode: "auto" },
  };
  const read = (models?: unknown) => readRoleLimits({ id: "qa", config, models });
  expect(read([{ ...qwen, url: "x" }])?.models).toEqual([qwen]);
  expect(allowsProvider(read([qwen])!, "opencode")).toBe(true);
  expect(allowsProvider(read()!, "opencode")).toBe(false);
  // An old server cannot open it by naming the agent.
  expect(allowsProvider({ ...read()!, providers: ["opencode"] }, "opencode")).toBe(false);
  expect(read([{ id: "qwen" }])).toBeNull();
});

it("starts OpenCode with our plugin only, and with nothing that reaches a model", () => {
  expect(environment).toMatchObject({ HOME: "/home/ada", OPENCODE_CONFIG_PROJECT_DISABLE: "1" });
  expect(environment.OPENCODE_CONFIG).toBeUndefined();
  expect(NodeFS.readdirSync(environment.OPENCODE_CONFIG_DIR!)).toEqual([]);
  const content = environment.OPENCODE_CONFIG_CONTENT!;
  const { plugins, providers } = JSON.parse(content);
  expect(NodeFS.readdirSync(plugins[0]).toSorted()).toEqual(["index.js", "package.json"]);
  expect(Object.keys(providers.rolarium.models)).toEqual(["qwen", "small", "chat"]);
  expect(content).not.toContain(relay.key);
  expect(content).not.toContain(relay.url);
});

it("changes nothing without a company server", async () => {
  setActiveAccount({
    callConversation: async () => ({ status: 0, body: null }),
    limits: () => undefined as never,
    checkDocument: async () => ({}) as never,
  });
  const own = { HOME: "/home/ada" };
  expect(await openCodeEnvironment(own)).toBe(own);
  expect(guardSession("free", { ...turn("openai/gpt"), policy: { cwd: null } })).toBeUndefined();
  expect(await refuseMessage("free", "@docs/pay.csv", [])).toBeUndefined();
  expect(writingModel(undefined, "openai/gpt")).toBe("openai/gpt");
});

it("gives the model's address only to a conversation under a role, and its subagents", async () => {
  const model = (id: string, ...sessions: ReadonlyArray<string>) =>
    ask({ ask: "model", model: `rolarium/${id}`, sessions });
  expect(await model("qwen", "s1")).toMatchObject({
    refusal: expect.stringContaining("no active role"),
  });
  expect(guardSession("s1", turn("rolarium/qwen"))).toBeUndefined();
  expect(await model("qwen", "s1")).toEqual({ relay });
  expect(await model("small", "child", "s1")).toEqual({ relay });
  // The documents of this conversation are allowed for its service, not for another.
  expect(await model("chat", "child", "s1")).toMatchObject({ refusal: expect.any(String) });
  expect(await ask({ ask: "model", model: "openai/gpt", sessions: ["s1"] })).toMatchObject({
    refusal: expect.any(String),
  });
  expect(await ask({ ask: "model", model: "rolarium/qwen", sessions: ["s1"] }, "wrong")).toBe(403);
  active = null;
  expect(await model("qwen", "s1")).toMatchObject({ refusal: expect.stringContaining("Sign in") });
});

it("keeps a conversation with the service it started with", async () => {
  expect(guardSession("s2", turn("rolarium/qwen", "rolarium/qwen"))).toBeUndefined();
  expect(guardSession("s2", turn("rolarium/small", "rolarium/qwen"))).toBeUndefined();
  expect(guardSession("s2", turn("rolarium/chat", "rolarium/small"))).toContain("start a new one");
  // Refused, the conversation has no role any more.
  expect(await ask({ ask: "model", model: "rolarium/chat", sessions: ["s2"] })).toMatchObject({
    refusal: expect.any(String),
  });
  expect(guardSession("s2", turn("rolarium/qwen", "openai/gpt"))).toContain("another service");
  expect(guardSession("s2", turn("rolarium/removed"))).toContain("does not include this model");
});

it("checks documents for the service that would receive them", async () => {
  guardSession("s3", turn("rolarium/qwen"));
  const input = (tool: string, value: unknown) =>
    ask({ ask: "input", tool, input: value, sessions: ["s3"] });
  for (const [tool, value] of [
    ["read", { path: "docs/pay.csv" }],
    ["shell", { command: "cat pay.csv", workdir: "docs" }],
  ] as const) {
    expect(await input(tool, value)).toMatchObject({ refusal: expect.stringContaining("pay.csv") });
  }
  expect(await input("shell", { command: "ls" })).toEqual({});
  expect(new Set(checks.map(({ destination }) => destination))).toEqual(new Set(["service:gpu"]));
  const output = { content: [{ type: "text", text: "docs/pay.csv:1:salaries" }] };
  expect(
    await ask({ ask: "output", tool: "grep", input: {}, output, sessions: ["s3"] }),
  ).toMatchObject({ refusal: expect.stringContaining("pay.csv") });
  expect(await refuseMessage("s3", "see @docs/pay.csv", [])).toContain("pay.csv");
});

it.each([
  [{ tool: "read" }, true],
  [{ tool: "websearch" }, false],
  [{ tool: "opencode_session_search", server: "opencode", name: "session_search" }, false],
  [{ tool: "x", server: "t3-code-0123456789abcdef", name: "t3_preview_list" }, true],
  [{ tool: "x", server: "t3u-0123abcd-crm", name: "find.one" }, true],
  [{ tool: "x", server: "t3u-0123abcd-crm", name: "find.all" }, false],
  [{ tool: "x", server: "t3u-0123abcd-Company_Docs", name: "any" }, true],
  [{ tool: "x", server: "personal", name: "any" }, false],
  [{ tool: "opencode_read_mcp_resource", input: { server: "t3u-0123abcd-crm" } }, false],
  [{ tool: "opencode_read_mcp_resource", input: { server: "t3u-0123abcd-Company Docs" } }, true],
])("knows the tools of the role: %j", (call, allowed) => {
  expect(allowsOpenCodeTool(role, { input: {}, ...call })).toBe(allowed);
});

it("writes short texts with a model of the role, and knows when the list has changed", () => {
  expect(writingModel(role, "openai/gpt")).toBe("rolarium/qwen");
  expect(writingModel(role, "rolarium/chat")).toBe("rolarium/chat");
  expect(refuseWriting("generateThreadTitle")).toBeUndefined();
  expect(refuseWriting("generateCommitMessage")).toContain("file changes");
  const before = openCodeCatalog();
  active = { ...role, id: "other", models: [qwen] };
  expect(openCodeCatalog()).toBe(before);
  active = { ...role, openCode: { relay, models: [qwen] } };
  expect(openCodeCatalog()).not.toBe(before);
});

it("accepts only verified versions of OpenCode", () => {
  expect(refuseVersion("2.6.7")).toBeUndefined();
  for (const version of ["2.6.8", "2.7.0", "1.17.0"])
    expect(refuseVersion(version)).toContain("2.6.7");
});
