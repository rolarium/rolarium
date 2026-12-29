// oxlint-disable effecttsgo/global-fetch -- Speaks to the server as an agent does.
import { beforeAll, beforeEach, expect, it } from "vite-plus/test";

import type { ConversationAnswer, ConversationCall } from "./conversationCall.ts";
import { setActiveAccount } from "./limitsFile.ts";
import { noteDestination, projectServerFor, startProjectTools } from "./projectTools.ts";
import type { RoleLimits } from "./roleLimits.ts";
import { readStepThread, stepThreadId, WORK_STEP } from "./stepThread.ts";

const about = { run: "0f8fad5b-d9cb-469f-a165-70867728950e", step: "draft_2" };
const role: RoleLimits = {
  id: "po",
  name: "PO",
  providers: ["claudeAgent", "githubCopilot"],
  models: [{ id: "m", name: "M", serviceId: "own", serviceName: "Own" }],
  tools: [],
  maxRuntimeMode: "auto",
};
const task = {
  open: true,
  title: "Write the PRD",
  workflow: "PRD",
  project: { name: "Shop" },
  documents: true,
  content: "Write about SSO",
  draft: "# SSO",
  draftVersion: 2,
  rejection: { title: "Review", comment: "Say who asked" },
  missing: ["Goal"],
};

let calls: Array<ConversationCall>;
let answers: Record<string, ConversationAnswer>;
let conversations = 0;
let threadId: string;

beforeAll(startProjectTools);
beforeEach(() => {
  calls = [];
  answers = { read: { status: 200, body: task } };
  // Each test has a conversation that no agent has received yet.
  threadId = stepThreadId(about, String(++conversations).padStart(8, "0"));
  setActiveAccount({
    limits: () => role,
    checkDocument: async () => ({ decision: "block", answered: true }),
    callConversation: async (call) => {
      calls.push(call);
      return answers[call.call] ?? { status: 0, body: null };
    },
  });
});

const post = (body: object, url = projectServerFor(threadId)!.transport.url, headers = {}) =>
  fetch(url, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", ...body }) });
async function use(name: string, input: object = {}) {
  const response = await post({ id: 1, method: "tools/call", params: { name, arguments: input } });
  const { result } = (await response.json()) as {
    result: { content: [{ text: string }]; isError?: boolean };
  };
  return { text: result.content[0].text, refused: result.isError === true };
}

it("belongs only to conversations about a step, each at its own address", async () => {
  expect(readStepThread(threadId)).toEqual(about);
  for (const other of [undefined, about.run, `rolarium-${about.run}`, `${threadId}/x`]) {
    expect(projectServerFor(other)).toBeUndefined();
  }
  const { url } = projectServerFor(threadId)!.transport;
  const asAnother = url.replace(threadId, stepThreadId(about, "ffffffff"));
  expect((await post({ id: 1, method: "ping" }, asAnother)).status).toBe(404);
  expect((await post({ id: 1, method: "ping" }, url, { origin: "https://x.example" })).status).toBe(
    404,
  );
  expect((await fetch(url)).status).toBe(405);
});

it("speaks the protocol of agents", async () => {
  const start = await post({
    id: 0,
    method: "initialize",
    params: { protocolVersion: "2025-03-26" },
  });
  expect(await start.json()).toMatchObject({
    id: 0,
    result: { protocolVersion: "2025-03-26", serverInfo: { name: "rolarium-project" } },
  });
  expect((await post({ method: "notifications/initialized" })).status).toBe(202);
  const list = await (await post({ id: "a", method: "tools/list" })).json();
  expect(
    (list as { result: { tools: Array<{ name: string }> } }).result.tools.map(({ name }) => name),
  ).toEqual([
    "read_task",
    "search_documents",
    "read_document",
    "search_backlog",
    "read_backlog_item",
    "save_draft",
  ]);
  expect(await (await post({ id: 2, method: "resources/list" })).json()).toMatchObject({
    error: { code: -32601 },
  });
});

it("gives the agent the step, with the reason it came back", async () => {
  const { text } = await use("read_task");
  for (const part of ["Write about SSO", "# SSO", "version 2", "Say who asked", "Goal", "Shop"]) {
    expect(text).toContain(part);
  }
  answers.read = { status: 404, body: { error: "not_found" } };
  expect(await use("read_task")).toMatchObject({ refused: true });
});

it("points the agent to the document it is about, without its title", async () => {
  expect((await use("read_task")).text).not.toContain("related");
  answers.read = { status: 200, body: { ...task, about: true } };
  expect((await use("read_task")).text).toContain('the id "related"');
});

it("reads documents for every agent that received the conversation, or not at all", async () => {
  answers.open = {
    status: 200,
    body: { title: "Long", url: null, markdown: `${"a".repeat(50_000)}END` },
  };
  // Nobody knows yet who would receive it.
  expect(await use("read_document", { id: "long.md" })).toMatchObject({ refused: true });
  expect(calls).toEqual([]);

  noteDestination(threadId, "opencode", "unknown/model");
  expect((await use("read_document", { id: "long.md" })).refused).toBe(true);
  noteDestination(threadId, "claudeAgent", "any");
  noteDestination(threadId, "githubCopilot", "any");
  const first = await use("read_document", { id: "long.md" });
  expect(first.text).toContain("start 50000");
  expect(first.text).not.toContain("END");
  expect((await use("read_document", { id: "long.md", start: 50_000 })).text).toContain("END");
  expect(calls.slice(0, 2)).toEqual([
    { ...about, call: "open", source: "documents", id: "long.md", destination: "claudeAgent" },
    { ...about, call: "open", source: "documents", id: "long.md", destination: "githubCopilot" },
  ]);

  answers.open = { status: 403, body: { error: "approval_needed" } };
  const waiting = await use("read_document", { id: "long.md" });
  expect(waiting).toMatchObject({ refused: true, text: expect.stringContaining("approve") });
});

it("never undoes what the person changed", async () => {
  answers.save = { status: 200, body: { version: 3, missing: [] } };
  expect(await use("save_draft", { content: "# New", based_on: 2 })).toMatchObject({
    refused: false,
    text: "Saved as version 3.",
  });
  answers.save = { status: 409, body: { error: "outdated" } };
  const { refused, text } = await use("save_draft", { content: "# New", based_on: 1 });
  expect(refused).toBe(true);
  expect(text).toContain("# SSO");
  expect((await use("save_draft", { content: "# New" })).refused).toBe(true);
});

it("looks for work that is already in the backlog", async () => {
  noteDestination(threadId, "claudeAgent", "any");
  const found = { id: "SHOP-1", title: "Guest checkout", status: "To Do" };
  answers.search = { status: 200, body: { tasks: [found], more: false } };
  expect((await use("search_backlog", { query: "guest" })).text).toBe(JSON.stringify(found));
  answers.open = { status: 200, body: { title: "Guest checkout", url: null, markdown: "Why" } };
  expect((await use("read_backlog_item", { id: "SHOP-1" })).text).toContain("Issue");
  expect(calls).toEqual([
    { ...about, call: "search", source: "tasks", search: "guest", destination: "claudeAgent" },
    { ...about, call: "open", source: "tasks", id: "SHOP-1", destination: "claudeAgent" },
  ]);
  expect((await use("read_task")).text).toContain("no connected backlog");
  answers.read = { status: 200, body: { ...task, tasks: true } };
  expect((await use("read_task")).text).toContain("has a backlog");
});

it("leaves the creation of a task to the person", async () => {
  answers.read = { status: 200, body: { ...task, title: "New: Defect", workflow: null } };
  const { text } = await use("read_task");
  expect(text).toContain('"New: Defect", project');
  expect(text).toContain("You cannot create the task");
  expect(text).not.toContain("hand in");
});

it("lets the agent read a task to carry out, whose title waits for the document rules", async () => {
  threadId = stepThreadId({ run: about.run, step: WORK_STEP }, "0000000a");
  const work = { task: "SHOP-1", repository: "acme/shop" };
  answers.read = {
    status: 200,
    body: { ...task, title: "Secret plan", workflow: null, draft: "", tasks: true, work },
  };
  const { text } = await use("read_task");
  expect(text).toContain('task "SHOP-1"');
  expect(text).not.toContain("Secret plan");
  expect(text).not.toContain("draft");
  const { result } = (await (await post({ id: 1, method: "tools/list" })).json()) as {
    result: { tools: Array<{ name: string }> };
  };
  expect(result.tools.map(({ name }) => name)).not.toContain("save_draft");
  expect((await use("save_draft", { content: "x", based_on: 0 })).refused).toBe(true);
  expect(calls.some(({ call }) => call === "save")).toBe(false);
});
