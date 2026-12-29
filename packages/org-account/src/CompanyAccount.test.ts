// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-fetch -- Talks to a real HTTP server, outside T3 Code's Effect runtime.
import * as NodeCrypto from "node:crypto";
import * as NodeHttp from "node:http";
import type * as NodeNet from "node:net";

import type { AccountState } from "@rolarium/client/account";
import type { RoleLimits } from "@rolarium/policy";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { activeRoleLimits } from "@rolarium/policy/file";

import { CompanyAccount } from "./CompanyAccount.ts";
import { EngineAccount, startEngineAccount } from "./EngineAccount.ts";
import { startRelay } from "./relay.ts";

const QA = { id: "qa", name: "QA", version: 1, config: { schema: 1, name: "QA" } };
const { privateKey, publicKey } = NodeCrypto.generateKeyPairSync("ed25519");
const rolesKey = publicKey.export({ format: "der", type: "spki" }).toString("base64url");

function sign(payload: unknown, key = privateKey, typ = "rolarium-roles+jwt"): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const content = `${encode({ alg: "EdDSA", typ })}.${encode(payload)}`;
  return `${content}.${NodeCrypto.sign(null, Buffer.from(content), key).toString("base64url")}`;
}
const HOUR = 3_600_000;
const RELAY = { url: "http://127.0.0.1:1", key: "relay-key" };

/** Stands in for the company server: one login code, exchanged only with the right verifier. */
let server: NodeHttp.Server;
let serverUrl: URL;
let roles: Array<typeof QA>;
let sessions: Map<string, number>;
let signer: NodeCrypto.KeyObject;
let challenge: string | null;
let requests: Array<string>;
let checks: Array<unknown>;
let answerCheck: (response: NodeHttp.ServerResponse) => void;

let stored: string | null;
let states: Array<AccountState>;
let claudeAccess: string | undefined;
let forwarded: Array<unknown>;
let limits: { readonly role: RoleLimits | null; readonly expiresAt: number } | undefined;
let now: number;
let online: boolean;

beforeEach(async () => {
  roles = [QA];
  sessions = new Map();
  signer = privateKey;
  challenge = null;
  requests = [];
  checks = [];
  stored = null;
  states = [];
  claudeAccess = "gateway";
  forwarded = [];
  limits = undefined;
  now = 1_000_000;
  online = true;
  server = NodeHttp.createServer(async (request, response) => {
    requests.push(`${request.method} ${request.url}`);
    let body = "";
    for await (const chunk of request) body += String(chunk);
    const reply = (status: number, value: unknown = {}) =>
      response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
    if (request.url === "/auth/desktop/token") {
      const { code, code_verifier } = JSON.parse(body);
      const actual = NodeCrypto.createHash("sha256").update(code_verifier).digest("base64url");
      if (code !== "code" || actual !== challenge) return reply(400);
      const token = NodeCrypto.randomUUID();
      sessions.set(token, now + 12 * HOUR);
      return reply(200, { access_token: token, roles_key: rolesKey });
    }
    const token = request.headers.authorization?.replace("Bearer ", "") ?? "";
    if (!sessions.has(token)) return reply(401);
    if (request.url === "/api/logout") {
      sessions.delete(token);
      return reply(200);
    }
    if (request.url === "/api/documents/check") {
      checks.push([request.headers["x-rolarium-role"], JSON.parse(body)]);
      return answerCheck(response);
    }
    if (request.url?.startsWith("/gateway/")) {
      forwarded.push([request.url, request.headers["x-rolarium-role"], body]);
      return reply(200, { type: "message" });
    }
    if (request.url !== "/api/me/signed-roles") return reply(404);
    const user = { id: "1", name: "Ada", email: "ada@example.test" };
    const payload = {
      server: serverUrl.origin,
      user,
      roles,
      claudeAccess,
      expiresAt: sessions.get(token),
    };
    return reply(200, { signed: sign(payload, signer) });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  serverUrl = new URL(`http://127.0.0.1:${(server.address() as NodeNet.AddressInfo).port}`);
});

afterEach(() => {
  server.closeAllConnections();
  server.close();
});

const callbackOf = (loginUrl: string) => {
  const { searchParams } = new URL(loginUrl);
  challenge = searchParams.get("code_challenge");
  const callback = new URL(`http://127.0.0.1:${searchParams.get("port")}/callback`);
  callback.searchParams.set("code", "code");
  callback.searchParams.set("state", searchParams.get("state")!);
  return callback;
};

/** By default the browser completes the login. */
const start = (
  openExternal: (url: string) => Promise<unknown> = (url) => fetch(callbackOf(url)),
  url = serverUrl,
) =>
  new CompanyAccount({
    serverUrl: url,
    fetch: (target, init) => (online ? fetch(target, init) : Promise.reject(new Error("offline"))),
    openExternal,
    load: () => stored,
    save: (value) => {
      stored = value;
    },
    onChange: (state) => states.push(state),
    onLimits: (role, expiresAt) => {
      limits = { role, expiresAt };
    },
    relay: () => RELAY,
    now: () => now,
  });

const signedIn = (offline = false) => ({
  status: "signed-in",
  offline,
  activeRoleId: null as string | null,
  user: { name: "Ada", email: "ada@example.test", roles },
});

describe("CompanyAccount", () => {
  it("signs in through the browser and stays signed in after a restart", async () => {
    const account = start();
    expect(await account.signIn()).toBe(true);
    expect(states).toEqual([{ status: "signing-in" }, signedIn()]);
    expect(start().state).toEqual(signedIn());
  });

  it("ignores an answer that does not carry the state of this login", async () => {
    const account = start(async (url) => {
      const callback = callbackOf(url);
      const forged = new URL(callback);
      forged.searchParams.set("state", "other");
      expect((await fetch(forged)).status).toBe(404);
      expect(account.state.status).toBe("signing-in");
      await fetch(callback);
    });
    expect(await account.signIn()).toBe(true);
  });

  it("reports a refused code and allows another attempt", async () => {
    let refuse = true;
    const account = start(async (url) => {
      const callback = callbackOf(url);
      if (refuse) callback.searchParams.set("code", "wrong");
      await fetch(callback);
    });
    expect(await account.signIn()).toBe(false);
    expect(account.state).toMatchObject({ status: "signed-out", message: expect.any(String) });
    refuse = false;
    expect(await account.signIn()).toBe(true);
  });

  it("cancels a login, and lets a new attempt replace the one in progress", async () => {
    let complete = false;
    const account = start(async (url) => complete && (await fetch(callbackOf(url))));
    const abandoned = account.signIn();
    account.cancelSignIn();
    expect(await abandoned).toBe(false);
    expect(account.state).toEqual({ status: "signed-out" });

    const replaced = account.signIn();
    complete = true;
    expect(await account.signIn()).toBe(true);
    expect(await replaced).toBe(false);
    expect(account.state).toEqual(signedIn());
  });

  it("follows role changes made by an admin", async () => {
    const account = start();
    await account.signIn();
    roles = [];
    await account.refresh();
    expect(account.state).toMatchObject({ status: "signed-in", user: { roles: [] } });
    expect(start().state).toMatchObject({ user: { roles: [] } });
  });

  it("applies a new version of a role, also after a restart", async () => {
    const account = start();
    await account.signIn();
    roles = [{ ...QA, version: 2, config: { schema: 1, name: "Quality" } }];
    await account.refresh();
    expect(account.state).toEqual(signedIn());
    online = false;
    expect(start().state).toEqual(signedIn());
  });

  it("refuses roles signed by someone else and keeps the last good ones", async () => {
    const account = start();
    await account.signIn();
    signer = NodeCrypto.generateKeyPairSync("ed25519").privateKey;
    roles = [];
    await account.refresh();
    expect(account.state).toMatchObject({ offline: true, user: { roles: [QA] } });
    await account.signOut();
    expect(await account.signIn()).toBe(false);
  });

  it("refuses a stored copy that was changed, extended or taken from another server", async () => {
    await start().signIn();
    const session = JSON.parse(stored!);
    const [header, payload, signature] = session.signed.split(".");
    const content = JSON.parse(Buffer.from(payload, "base64url").toString());
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const copies = [
      `${header}.${encode({ ...content, roles: [{ ...QA, id: "admin" }] })}.${signature}`,
      `${header}.${encode({ ...content, expiresAt: content.expiresAt + HOUR })}.${signature}`,
      `${header}.${payload}.`,
      sign({ ...content, server: "https://other.example" }),
      sign(content, privateKey, "other"),
      sign(content, NodeCrypto.generateKeyPairSync("ed25519").privateKey),
    ];
    for (const signed of copies) {
      stored = JSON.stringify({ ...session, signed });
      expect(start().state).toEqual({ status: "signed-out" });
    }
    stored = JSON.stringify(session);
    expect(start().state).toEqual(signedIn());
  });

  it("signs out when the server closes the session", async () => {
    const account = start();
    await account.signIn();
    sessions.clear();
    await account.refresh();
    expect(account.state.status).toBe("signed-out");
    expect(stored).toBeNull();
  });

  it("keeps the last known roles offline, but not past the session's end", async () => {
    const account = start();
    await account.signIn();
    online = false;
    await account.refresh();
    expect(account.state).toEqual(signedIn(true));
    now += 12 * HOUR;
    await account.refresh();
    expect(account.state.status).toBe("signed-out");
    expect(stored).toBeNull();
  });

  it("signs out here and on the server, also while a refresh is running", async () => {
    const account = start();
    await account.signIn();
    const refresh = account.refresh();
    await account.signOut();
    await refresh;
    expect(account.state).toEqual({ status: "signed-out" });
    expect([stored, sessions.size]).toEqual([null, 0]);
  });

  it("asks who is signing in only after a sign-out", async () => {
    const prompts: Array<string | null> = [];
    const account = start((url) => {
      prompts.push(new URL(url).searchParams.get("prompt"));
      return fetch(callbackOf(url));
    });
    await account.signIn();
    await account.signOut();
    await account.signIn();
    await account.signIn();
    expect(prompts).toEqual([null, "login", null]);
  });

  it("gives the agents the limits of the active role, as the server signed them", async () => {
    const config = {
      schema: 1,
      name: "Sales",
      agent: { providers: ["claudeAgent"] },
      tools: [],
      policy: { maxRuntimeMode: "approval-required" },
    };
    const publish = (maxRuntimeMode: string) => {
      const sales = { ...config, policy: { maxRuntimeMode } };
      roles = [QA, { id: "sales", name: "Sales", version: 1, config: sales }];
    };
    publish("approval-required");
    const account = start();
    account.setActiveRole("sales");
    expect(limits?.role).toBeNull();
    await account.signIn();
    expect(limits).toMatchObject({
      role: { id: "sales", maxRuntimeMode: "approval-required" },
      expiresAt: now + 12 * HOUR,
    });
    expect(account.state).toMatchObject({ activeRoleId: "sales" });
    publish("auto");
    await account.refresh();
    expect(limits?.role?.maxRuntimeMode).toBe("auto");

    // Unreadable, not assigned, none.
    for (const id of ["qa", "governance", null]) {
      account.setActiveRole(id);
      expect(limits?.role).toBeNull();
      expect(account.state).toMatchObject({ activeRoleId: id === "qa" ? "qa" : null });
    }
    account.setActiveRole("sales");
    expect(limits?.role).not.toBeNull();
    await account.signOut();
    expect(limits?.role).toBeNull();
  });

  it("sends the chat through the gateway as the active role, and only while signed in", async () => {
    const account = start();
    const relay = await startRelay("claude", account.forward);
    const ask = (path = "/v1/messages?beta=true", key = relay.key) =>
      fetch(`${relay.url}${path}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}` },
        body: "question",
      });
    try {
      expect((await ask()).status).toBe(403);
      await account.signIn();
      expect((await ask()).status).toBe(403);
      account.setActiveRole("qa");
      const answer = await ask();
      expect([answer.status, await answer.json()]).toEqual([200, { type: "message" }]);
      expect(forwarded).toEqual([["/gateway/claude/v1/messages?beta=true", "qa", "question"]]);
      expect((await ask("/api/me/signed-roles")).status).toBe(404);
      expect((await ask("/v1/messages/../../../api/me")).status).toBe(404);
      expect((await ask(undefined, "wrong")).status).toBe(403);

      // An ended session is not a 401, which Claude Code would explain as its own sign-in.
      sessions.clear();
      expect((await ask()).status).toBe(403);
      await vi.waitFor(() => expect(account.state.status).toBe("signed-out"));
      expect(forwarded).toHaveLength(1);
    } finally {
      relay.close();
    }
  });

  it("sends other models through their own gateway, only for who has the key of that relay", async () => {
    const config = (models: ReadonlyArray<string>) => ({
      schema: 1,
      name: "Role",
      agent: { providers: [], models },
      tools: [],
      policy: { maxRuntimeMode: "approval-required" },
    });
    const qwen = { id: "qwen", name: "Qwen", serviceId: "gpu", serviceName: "GPU" };
    const chat = { id: "chat", name: "Chat", serviceId: "deepseek", serviceName: "DeepSeek" };
    roles = [
      { ...QA, config: config(["qwen"]), models: [qwen] } as typeof QA,
      { ...QA, id: "sales", config: config(["qwen", "chat"]), models: [qwen, chat] } as typeof QA,
    ];
    const account = start();
    account.setActiveRole("qa");
    await account.signIn();
    expect(limits?.role?.models).toEqual([qwen]);
    // OpenCode starts once for all the roles.
    expect(limits?.role?.openCode).toEqual({ relay: RELAY, models: [qwen, chat] });

    const relay = await startRelay("models", account.forward);
    const ask = (headers: Record<string, string>, path = "/v1/chat/completions") =>
      fetch(`${relay.url}${path}`, { method: "POST", headers, body: "question" });
    try {
      expect((await ask({ Authorization: `Bearer ${relay.key}` })).status).toBe(403);
      expect((await ask({ "x-rolarium-key": relay.key }, "/v1/messages")).status).toBe(404);
      expect((await ask({ "x-rolarium-key": relay.key })).status).toBe(200);
      expect(forwarded).toEqual([["/gateway/models/v1/chat/completions", "qa", "question"]]);
    } finally {
      relay.close();
    }
  });

  it("uses a person's own Claude sign-in only when the server says so", async () => {
    const config = {
      schema: 1,
      name: "QA",
      agent: { providers: ["claudeAgent"] },
      tools: [],
      policy: { maxRuntimeMode: "approval-required" },
    };
    roles = [{ ...QA, config }];
    const account = start();
    account.setActiveRole("qa");
    await account.signIn();
    expect(limits?.role?.claude).toEqual(RELAY);
    claudeAccess = "own-login";
    await account.refresh();
    expect(limits?.role?.claude).toBe("own-login");
    claudeAccess = undefined;
    await account.refresh();
    expect(limits?.role?.claude).toEqual(RELAY);
  });

  it("never sends the token to another server", async () => {
    await start().signIn();
    requests.length = 0;
    const moved = new URL(serverUrl);
    moved.hostname = "localhost";
    const account = start(undefined, moved);
    expect(account.state).toEqual({ status: "signed-out" });
    await account.refresh();
    expect(requests).toEqual([]);
  });

  it("starts signed out when the stored session is damaged or expired", async () => {
    await start().signIn();
    const valid = stored!;
    now += 12 * HOUR;
    expect(start().state.status).toBe("signed-out");
    now = 1_000_000;
    for (const damaged of ["", "{", "[]", "null", valid.replace('"token"', '"other"')]) {
      stored = damaged;
      expect(start().state.status).toBe("signed-out");
    }
  });
});

describe("checkDocument", () => {
  const document = {
    sha256: "a".repeat(64),
    destination: "claudeAgent",
    kind: "document",
  } as const;
  const blocked = { decision: "block", answered: false };
  const json = (body: string, status = 200) => {
    answerCheck = (response) => response.writeHead(status).end(body);
  };

  it("asks as the active role and returns the server's decision", async () => {
    const account = start();
    await account.signIn();
    account.setActiveRole("qa");
    for (const decision of ["block", "approval", "allow"]) {
      json(JSON.stringify({ decision, level: null, reason: "rule", policyVersion: 1 }));
      expect(await account.checkDocument(document)).toEqual({ decision, answered: true });
    }
    expect(checks[0]).toEqual(["qa", document]);
  });

  it("asks again only a minute after an allowed answer, or for another role", async () => {
    roles = [QA, { ...QA, id: "sales" }];
    const account = start();
    await account.signIn();
    account.setActiveRole("qa");
    json('{"decision":"allow"}');
    await account.checkDocument(document);
    await account.checkDocument({ ...document, name: "x" });
    expect(checks).toHaveLength(1);
    account.setActiveRole("sales");
    await account.checkDocument(document);
    now += 60_000;
    json('{"decision":"block"}');
    expect((await account.checkDocument(document)).decision).toBe("block");
    await account.checkDocument(document);
    expect(checks).toHaveLength(4);
  });

  it("blocks when there is no valid decision", async () => {
    const account = start();
    json('{"decision":"allow"}');
    expect(await account.checkDocument(document)).toEqual(blocked);
    await account.signIn();
    expect(await account.checkDocument(document)).toEqual(blocked);
    expect(checks).toEqual([]);

    account.setActiveRole("qa");
    for (const [body, status] of [
      ['{"decision":"allow"}', 500],
      ['{"decision":"maybe"}', 200],
      ["{}", 200],
      ["null", 200],
      ["<html>", 200],
    ] as const) {
      json(body, status);
      expect(await account.checkDocument(document)).toEqual(blocked);
    }
    online = false;
    expect(await account.checkDocument(document)).toEqual(blocked);
  });

  it("blocks when the server hangs, also halfway through its answer", async () => {
    const account = start();
    await account.signIn();
    account.setActiveRole("qa");
    const hanging: Array<(response: NodeHttp.ServerResponse) => void> = [
      () => {},
      (response) => response.writeHead(200).write('{"decision":"allow"'),
    ];
    answerCheck = (response) => hanging.pop()!(response);
    const answers = [account.checkDocument(document), account.checkDocument(document)];
    expect(await Promise.all(answers)).toEqual([blocked, blocked]);
    expect(hanging).toEqual([]);
  });
});

describe("callWorkflows", () => {
  it("reaches only the workflow addresses, as the role shown", async () => {
    const account = start();
    const list = { call: "list", role: "qa" };
    expect(await account.callWorkflows(list)).toEqual({ status: 401, body: null });
    await account.signIn();
    requests = [];
    for (const call of [
      list,
      { call: "tasks", role: "qa" },
      { call: "runs", role: "qa" },
      { call: "run", role: "qa", run: "r-1" },
      { call: "cancel", role: "qa", run: "r-1" },
      { call: "publish", role: "qa", run: "r-1" },
      { call: "start", role: "qa", workflow: "prd", version: 1, input: {} },
      { call: "revise", role: "qa", workflow: "prd", version: 1, revises: "r-1", request: "x" },
      { call: "answer", role: "qa", run: "r-1", position: 0, outcome: "done", result: "x" },
    ]) {
      expect((await account.callWorkflows(call))?.status).toBe(404);
    }
    expect(requests).toEqual([
      "GET /api/workflows",
      "GET /api/workflow-tasks",
      "GET /api/workflow-runs",
      "GET /api/workflow-runs/r-1",
      "DELETE /api/workflow-runs/r-1",
      "POST /api/workflow-runs/r-1/publish",
      "POST /api/workflows/prd/runs",
      "POST /api/workflows/prd/runs",
      "POST /api/workflow-tasks/r-1/0",
    ]);
    for (const call of [
      null,
      { call: "list" },
      { call: "list", role: "qa\r\nX: y" },
      { call: "other", role: "qa" },
      { call: "run", role: "qa", run: "../users" },
      { call: "run", role: "qa", run: ".." },
      { call: "publish", role: "qa", run: "a/b" },
      { call: "start", role: "qa", workflow: "a/b" },
      { call: "revise", role: "qa", workflow: "a/b" },
      { call: "answer", role: "qa", run: "r-1", position: "../0" },
    ]) {
      expect(await account.callWorkflows(call)).toBeNull();
    }
    expect(requests).toHaveLength(9);
    online = false;
    expect(await account.callWorkflows(list)).toEqual({ status: 0, body: null });
  });

  it("answers an agent about its step as the active role", async () => {
    const account = start();
    const about = { run: "r-1", step: "draft" };
    const read = { ...about, call: "read" as const };
    expect(await account.callConversation(read)).toEqual({ status: 0, body: null });
    await account.signIn();
    account.setActiveRole("qa");
    requests = [];
    const destination = "claudeAgent" as const;
    const find = { source: "tasks" as const, destination };
    await account.callConversation(read);
    await account.callConversation({ ...about, call: "search", ...find, search: "a&b=c" });
    await account.callConversation({ ...about, call: "open", ...find, id: "../x" });
    await account.callConversation({ ...about, call: "save", basedOn: 0, content: "x" });
    await account.callWorkflows({ ...about, call: "conversation", role: "qa" });
    await account.callWorkflows({ call: "task-templates", role: "qa" });
    await account.callWorkflows({ call: "new-task", role: "qa", template: "defect" });
    await account.callWorkflows({ call: "create-task", role: "qa", run: "r-1", version: 1 });
    await account.callWorkflows({ call: "create-task", role: "qa", run: "../x", version: 1 });
    await account.callWorkflows({ ...about, call: "draft", role: "qa", basedOn: 0, content: "x" });
    const code = { role: "qa", project: "p-1", repository: "acme/a&b" };
    await account.callWorkflows({ call: "repositories", role: "qa" });
    await account.callWorkflows({ ...code, call: "pulls" });
    await account.callWorkflows({ ...code, call: "linked-tasks", pull: "7" });
    await account.callWorkflows({ ...code, call: "link-task", pull: "7", task: "S-1" });
    await account.callWorkflows({ ...code, call: "find-tasks", search: "a&b" });
    await account.callWorkflows({ ...code, call: "link-task", pull: "../7", task: "S-1" });
    await account.callWorkflows({ ...code, call: "pulls", project: ".." });
    await account.callWorkflows({ call: "work", role: "qa" });
    await account.callWorkflows({ ...code, call: "start-work", task: "S-1" });
    await account.callWorkflows({ call: "finish-work", role: "qa", run: "w-1" });
    await account.callWorkflows({ call: "finish-work", role: "qa", run: "../w" });
    const path = "/api/workflow-conversations/r-1/draft";
    expect(requests.splice(-3)).toEqual([
      "GET /api/task-work",
      "POST /api/task-work",
      "DELETE /api/task-work/w-1",
    ]);
    expect(requests).toEqual([
      `GET ${path}`,
      `GET ${path}/tasks?search=a%26b%3Dc&destination=claudeAgent`,
      `POST ${path}/tasks/read`,
      `PUT ${path}/draft`,
      `GET ${path}`,
      "GET /api/task-templates",
      "POST /api/task-drafts",
      "POST /api/task-drafts/r-1/create",
      `PUT ${path}/draft`,
      "GET /api/repositories",
      "GET /api/projects/p-1/pulls?repository=acme%2Fa%26b",
      "GET /api/projects/p-1/pulls/7/tasks?repository=acme%2Fa%26b",
      "POST /api/projects/p-1/pulls/7/tasks",
      "GET /api/projects/p-1/tasks?search=a%26b",
    ]);
    const elsewhere = { ...read, step: "../../users" };
    expect(await account.callConversation(elsewhere)).toEqual({ status: 0, body: null });
    expect(requests).toHaveLength(14);
  });
});

describe("EngineAccount", () => {
  it("signs a local page in and limits the agents of this process", async () => {
    // The engine reads the real clock: a session that ends far from today.
    now = Date.UTC(2100, 0);
    const config = {
      schema: 1,
      name: "Sales",
      agent: { providers: ["claudeAgent"] },
      tools: [],
      policy: { maxRuntimeMode: "approval-required" },
    };
    roles = [{ id: "sales", name: "Sales", version: 1, config }];
    const account = new EngineAccount(serverUrl);
    expect(activeRoleLimits()).toBeNull();

    const page = "http://localhost:5733";
    const answer = await account.run({ action: "sign-in" }, page);
    expect(answer?.state.status).toBe("signing-in");
    const returned = await fetch(callbackOf(answer!.url!), { redirect: "manual" });
    expect([returned.status, returned.headers.get("location")]).toEqual([303, `${page}/`]);
    await vi.waitFor(() => expect(account.read().state.status).toBe("signed-in"));
    expect(activeRoleLimits()).toBeNull();
    expect(JSON.stringify(account.read())).not.toContain([...sessions.keys()][0]);

    const chosen = await account.run({ action: "set-role", role: "sales" }, page);
    expect(chosen?.state).toMatchObject({ activeRoleId: "sales" });
    expect(activeRoleLimits()).toMatchObject({ id: "sales" });
    await account.run({ action: "sign-out" }, page);
    expect([activeRoleLimits(), sessions.size]).toEqual([null, 0]);
  });

  it("refuses a login the browser could not bring back here, and unknown requests", async () => {
    const account = new EngineAccount(serverUrl);
    for (const origin of [undefined, "null", "https://mac.example.ts.net"]) {
      const answer = await account.run({ action: "sign-in" }, origin);
      expect(answer).toEqual({ state: { status: "signed-out", message: expect.any(String) } });
    }
    for (const request of [null, "sign-out", { action: "other" }, { action: "set-role" }]) {
      expect(await account.run(request, "http://localhost")).toBeNull();
    }
  });

  it("stays out of the way without a company server or under the desktop app", () => {
    const url = "https://rolarium.example";
    expect(startEngineAccount({})).toBeNull();
    expect(startEngineAccount({ ROLARIUM_SERVER_URL: url, ROLARIUM_LIMITS_KEY: "k" })).toBeNull();
    expect(() => startEngineAccount({ ROLARIUM_SERVER_URL: "http://rolarium.example" })).toThrow();
  });
});
