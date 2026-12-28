// oxlint-disable effecttsgo/node-builtin-import -- Reads real files, as the agents do.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { DocumentAnswer, DocumentCheck } from "./documentCheck.ts";
import type { ConversationCall } from "./conversationCall.ts";
import {
  askConversationEndpoint,
  askDocumentEndpoint,
  startDocumentEndpoint,
} from "./documentEndpoint.ts";
import {
  claudeGuard,
  type GuardContext,
  mentionsIn,
  refuseAttachments,
  refuseClaudeOutput,
  refuseToolInput,
  refuseToolOutput,
} from "./documentGuard.ts";
import { LimitsWriter, setActiveAccount } from "./limitsFile.ts";
import { configuredServerUrl } from "./serverUrl.ts";

let base: string;
let project: string;
let context: GuardContext;
let checks: Array<DocumentCheck>;
let decide: (check: DocumentCheck) => Promise<DocumentAnswer>;

const SECRET = "Riservato: fusione con ACME";
const hashOf = (text: string) => NodeCrypto.createHash("sha256").update(text).digest("hex");
const write = (path: string, text: string) => {
  NodeFS.mkdirSync(NodePath.dirname(path), { recursive: true });
  NodeFS.writeFileSync(path, text);
  return path;
};
const read = (path: string) => refuseToolInput(context, { file_path: path });
const run = (command: string) => refuseToolInput(context, { command });

beforeEach(() => {
  base = NodeFS.realpathSync(NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "rolarium-")));
  project = NodePath.join(base, "project");
  NodeFS.mkdirSync(NodePath.join(base, "attachments"), { recursive: true });
  write(NodePath.join(project, "src/index.ts"), "export {};");
  write(NodePath.join(project, "docs/piano segreto.md"), SECRET);
  write(NodePath.join(project, "docs/secret.md"), SECRET);
  context = {
    destination: "claudeAgent",
    cwd: project,
    attachmentsDir: NodePath.join(base, "attachments"),
    agentFolders: [NodePath.join(base, "agent")],
  };
  checks = [];
  // As the initial policy: the registry blocks, projects pass, other documents need an approval.
  decide = async ({ sha256, kind }) => ({
    decision: sha256 === hashOf(SECRET) ? "block" : kind === "project" ? "allow" : "approval",
    answered: true,
  });
  setActiveAccount({
    callConversation: async () => ({ status: 0, body: null }),
    limits: () => null,
    checkDocument: (check) => {
      checks.push(check);
      return decide(check);
    },
  });
});
afterEach(() => NodeFS.rmSync(base, { recursive: true }));

describe("refuseToolInput", () => {
  it("blocks a secret file, however the call names it", async () => {
    NodeFS.symlinkSync(NodePath.join(project, "docs/secret.md"), NodePath.join(project, "link.ts"));
    for (const path of [
      "docs/secret.md",
      "docs/piano segreto.md",
      NodePath.join(project, "docs/../docs/secret.md"),
      "link.ts",
      `file://${project}/docs/secret.md`,
    ]) {
      expect(await read(path), path).toContain("do not allow");
    }
    for (const command of [
      "cat docs/secret.md",
      "cd docs && head -5 secret.md | wc",
      "cat 'docs/piano segreto.md'",
      'cat "docs/piano segreto.md"',
      "cat docs/piano\\ segreto.md",
      "bash -c 'cat docs/secret.md'",
      "cat <docs/secret.md",
      "tool --input=docs/secret.md",
      'cat docs/se"cr"et.md',
      "cat docs/*.md",
      "cat docs/secre?.md",
      `x=$(cat ${project}/docs/secret.md)`,
    ]) {
      expect(await run(command), command).toContain("do not allow");
    }
    expect(await refuseToolInput(context, { files: [{ uri: "docs/secret.md" }] })).toBeDefined();
  });

  it("lets source code through and sends no content", async () => {
    expect(await read("src/index.ts")).toBeUndefined();
    expect(await run("npm test -- src/index.ts && git log -3")).toBeUndefined();
    expect(checks[0]).toEqual({
      sha256: hashOf("export {};"),
      destination: "claudeAgent",
      kind: "project",
      name: "index.ts",
    });
  });

  it("does not take text to write or to look for as files", async () => {
    const input = { content: "docs/secret.md", new_string: "docs/secret.md", pattern: "docs/*" };
    expect(await refuseToolInput(context, input)).toBeUndefined();
    expect(await read("docs/new.md")).toBeUndefined();
    expect(checks).toEqual([]);
  });

  it("wants an approval for office formats, and for files outside the project", async () => {
    write(NodePath.join(project, "clients.csv"), "a,b");
    const outside = write(NodePath.join(base, "elsewhere/notes.md"), "notes");
    expect(await read("clients.csv")).toContain("approval");
    expect(await read(outside)).toContain("approval");
    write(NodePath.join(base, "elsewhere/.git/HEAD"), "ref");
    expect(await read(outside)).toBeUndefined();
    expect(await read(write(NodePath.join(base, "agent/output.txt"), "long"))).toBeUndefined();
  });

  it("blocks when the check fails or there are too many files", async () => {
    decide = async () => ({ decision: "block", answered: false });
    expect(await read("src/index.ts")).toContain("could not be checked");
    decide = () => Promise.reject(new Error("broken"));
    expect(await read("src/index.ts")).toContain("could not be checked");
    for (let index = 0; index <= 500; index++)
      write(NodePath.join(project, `many/${index}.ts`), "");
    expect(await run("cat many/*.ts")).toContain("too many");
  });

  it("blocks when the check hangs, before the agent stops waiting", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const asked = Promise.withResolvers<void>();
      decide = () => {
        asked.resolve();
        return new Promise(() => {});
      };
      const refusal = read("src/index.ts");
      await asked.promise;
      vi.advanceTimersByTime(8_000);
      expect(await refusal).toContain("could not be checked");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("refuseToolOutput", () => {
  const search = (output: unknown, tool = "Grep", input: unknown = { path: "docs" }) =>
    refuseToolOutput(context, { tool, input, output });

  it("withholds a search that quotes a secret file", async () => {
    expect(await search({ content: "docs/secret.md:1:Riservato" })).toContain("do not allow");
    expect(await search("secret.md-1-Riservato")).toContain("do not allow");
    expect(
      await search("piano segreto.md:Riservato", "bash", { command: "grep -r R docs" }),
    ).toBeDefined();
    expect(await search("src/index.ts:1:export")).toBeUndefined();
    // Names alone reveal no content.
    expect(await search("docs/secret.md\nsrc/index.ts", "Bash")).toBeUndefined();
  });

  it("keeps the shape Claude Code expects", async () => {
    const line = "docs/secret.md:1:Riservato";
    const replace = (tool: string, output: unknown) =>
      refuseClaudeOutput(context, { tool, input: {}, output });
    const shell = { stdout: line, stderr: "", interrupted: false, isImage: false };
    expect(await replace("Bash", shell)).toEqual({
      ...shell,
      stdout: "",
      stderr: expect.stringContaining("do not allow"),
    });
    const grep = { mode: "content", numFiles: 0, filenames: [], content: line };
    expect(await replace("Grep", grep)).toEqual({
      ...grep,
      content: expect.stringContaining("do not allow"),
    });
    expect(await replace("Bash", { ...shell, stdout: "ok" })).toBeUndefined();
  });
});

describe("attachments", () => {
  const attach = (id: string, text: string, name: string, source?: unknown) =>
    refuseAttachments(context, [
      { path: write(NodePath.join(base, "attachments", id), text), attachment: { name, source } },
    ]);

  it("checks each one as a document, except long pasted text", async () => {
    const refusal = await attach("1.md", SECRET, "piano.md");
    expect(refusal).toContain('"piano.md"');
    // The user reads this one, not the agent.
    expect(refusal).not.toContain("Tell the user");
    expect(await read("docs/secret.md")).toContain("Tell the user");
    expect(await attach("2.png", "image", "schermata.png")).toContain("approval");
    expect(await attach("3.txt", "text", "Pasted", { _tag: "pasted-text" })).toBeUndefined();
    const missing = { path: NodePath.join(base, "attachments/none"), attachment: { name: "x" } };
    expect(await refuseAttachments(context, [missing])).toContain("could not be checked");
  });

  it("gives extracted text the classification of its document", async () => {
    write(NodePath.join(base, "attachments/4.docx"), SECRET);
    const text = write(NodePath.join(base, "attachments/4.docx-v37.txt"), "fusione");
    expect(await read(text)).toContain("do not allow");
    expect(checks.at(-1)).toEqual({
      sha256: hashOf(SECRET),
      destination: "claudeAgent",
      kind: "document",
    });
  });
});

it("finds the files a prompt mentions", () => {
  expect(
    mentionsIn('Leggi @docs/a.md, (@b.ts) e @"docs/piano segreto.md". Scrivi a x@y.it'),
  ).toEqual(["docs/a.md", "b.ts", "docs/piano segreto.md"]);
});

it("does nothing without a company server", () => {
  expect(claudeGuard({ cwd: "/work" }, "/attachments")).toBeUndefined();
  expect(claudeGuard({ cwd: "/work", role: {} }, "/attachments")?.cwd).toBe("/work");
});

describe("the desktop app's endpoint", () => {
  const document = { sha256: "a", destination: "claudeAgent", kind: "document" } as const;
  const blocked = { decision: "block", answered: false };
  const echo = async (call: ConversationCall) => ({ status: 200, body: call.call });

  it("passes decisions on, only to who knows the address", async () => {
    let answer: DocumentAnswer = { decision: "allow", answered: true };
    const endpoint = await startDocumentEndpoint(async () => answer, echo);
    expect(await askDocumentEndpoint(endpoint.url, document)).toEqual(answer);
    answer = { decision: "block", answered: false };
    expect(await askDocumentEndpoint(endpoint.url, document)).toEqual(blocked);
    const read = { call: "read", run: "r", step: "s" } as const;
    expect(await askConversationEndpoint(endpoint.url, read)).toEqual({
      status: 200,
      body: "read",
    });
    const guessed = `${new URL(endpoint.url).origin}/other`;
    expect(await askDocumentEndpoint(guessed, document)).toEqual(blocked);
    endpoint.close();
    expect(await askDocumentEndpoint(endpoint.url, document)).toEqual(blocked);
  });

  it("reaches the agents' server through the signed limits", async () => {
    const before = { ...process.env };
    try {
      const writer = new LimitsWriter();
      const answer = { decision: "allow", answered: true } as const;
      const endpoint = await startDocumentEndpoint(async () => answer, echo);
      writer.documents = endpoint.url;
      vi.resetModules();
      const { checkDocument } = await import("./limitsFile.ts");
      expect(await checkDocument(document)).toEqual(blocked);
      writer.open(NodePath.join(base, "limits"));
      expect(await checkDocument(document)).toEqual(blocked);
      const role = { id: "qa", name: "QA", providers: [], models: [], tools: [] };
      writer.write({ ...role, maxRuntimeMode: "auto" }, Number.MAX_SAFE_INTEGER);
      expect(await checkDocument(document)).toEqual(answer);
      endpoint.close();
    } finally {
      process.env = before;
    }
  });

  it("blocks when the check breaks", async () => {
    const endpoint = await startDocumentEndpoint(() => Promise.reject(new Error("broken")), echo);
    expect(await askDocumentEndpoint(endpoint.url, document)).toEqual(blocked);
    endpoint.close();
  });
});

it("prefers the administrator's server address to the user's", () => {
  const file = NodePath.join(base, "config.json");
  const environment = { ROLARIUM_SERVER_URL: "https://user.example" };
  expect(configuredServerUrl(environment, file)).toBe("https://user.example");
  expect(configuredServerUrl({}, file)).toBeUndefined();
  write(file, '{"serverUrl":"https://company.example"}');
  expect(configuredServerUrl(environment, file)).toBe("https://company.example");
  expect(configuredServerUrl({}, file)).toBe("https://company.example");
  for (const broken of ["{", "{}", '{"serverUrl":1}', "null"]) {
    write(file, broken);
    expect(configuredServerUrl(environment, file)).toContain("is not valid");
  }
});
