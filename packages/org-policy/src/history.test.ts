import { afterEach, expect, it } from "vite-plus/test";

import { refuseHistory } from "./history.ts";
import { setActiveAccount } from "./limitsFile.ts";
import {
  allowsClaudeTool,
  allowsCopilotTool,
  allowsOpenCodeTool,
  type RoleLimits,
} from "./roleLimits.ts";

const role: RoleLimits = {
  id: "qa",
  name: "QA",
  providers: ["claudeAgent"],
  models: [],
  tools: [],
  maxRuntimeMode: "auto",
  openCode: {
    relay: { url: "http://127.0.0.1:1", key: "key" },
    models: [
      { id: "qwen", name: "Qwen", serviceId: "gpu", serviceName: "GPU" },
      { id: "small", name: "Small", serviceId: "gpu", serviceName: "GPU" },
      { id: "chat", name: "Chat", serviceId: "deepseek", serviceName: "DeepSeek" },
    ],
  },
};
const signIn = (limits: RoleLimits | null | undefined) =>
  setActiveAccount({
    callConversation: async () => ({ status: 0, body: null }),
    limits: () => limits as RoleLimits | null,
    checkDocument: async () => ({}) as never,
  });
afterEach(() => signIn(undefined));

const run = (id: string, model: string) => ({ id, modelSelection: { model } });
const move = (from: string, to: string, rest: object = {}) =>
  refuseHistory({
    fromProviderInstanceId: from,
    toProviderInstanceId: to,
    targetRunId: "now",
    ...rest,
  });

it("moves history freely without a company server", () => {
  signIn(undefined);
  expect(move("opencode", "claudeAgent")).toBeUndefined();
});

it("keeps history with its agent", () => {
  signIn(role);
  expect(move("claudeAgent", "claudeAgent")).toBeUndefined();
  for (const [from, to] of [
    ["claudeAgent", "opencode"],
    ["opencode", "claudeAgent"],
    ["claudeAgent", "githubCopilot"],
  ] as const) {
    expect(move(from, to)).toContain("start a new conversation");
  }
  signIn(null);
  expect(move("opencode", "claudeAgent")).toBeDefined();
});

it("keeps history with its service, also inside OpenCode", () => {
  signIn(role);
  const answered = [{ type: "assistant_message", runId: "before" }];
  const history = (before: string, now: string, items: ReadonlyArray<object> = answered) =>
    move("opencode", "opencode", { runs: [run("before", before), run("now", now)], items });
  expect(history("rolarium/qwen", "rolarium/small")).toBeUndefined();
  expect(history("rolarium/qwen", "rolarium/chat")).toBeDefined();
  // A message refused because of its model reached nobody.
  const refused = [
    { type: "user_message", runId: "before" },
    { type: "error", runId: "before" },
  ];
  expect(history("rolarium/chat", "rolarium/qwen", refused)).toBeUndefined();
  // A fork to another thread does not say which model receives it.
  const fork = { runs: [run("before", "rolarium/qwen")], items: answered };
  expect(move("opencode", "opencode", fork)).toBeDefined();
});

it("does not let an agent read or start other conversations", () => {
  const { tools: _tools, ...rest } = role;
  const all: RoleLimits = { ...rest, tools: [{ server: "crm", allow: "all" }] };
  const server = "t3-code-0123456789abcdef";
  for (const [tool, allowed] of [
    ["t3_thread_read", false],
    ["t3_thread_search", false],
    ["t3_thread_launch", false],
    ["t3_workflow", false],
    ["t3_thread_list", true],
    ["t3_preview_list", true],
  ] as const) {
    expect(allowsClaudeTool(all, `mcp__t3-code__${tool}`, {})).toBe(allowed);
    expect(allowsCopilotTool(all, `t3-code-${tool}`)).toBe(allowed);
    expect(allowsOpenCodeTool(all, { tool: "x", server, name: tool, input: {} })).toBe(allowed);
  }
});
