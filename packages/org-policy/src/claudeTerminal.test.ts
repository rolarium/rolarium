// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-fetch -- Starts a real wrapper and calls the hooks as Claude Code does.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";

import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import {
  answerCommand,
  answerHook,
  isRecent,
  launchClaudeTerminal,
  typedCommand,
} from "./claudeTerminal.ts";
import { setActiveAccount } from "./limitsFile.ts";
import type { RoleLimits } from "./roleLimits.ts";

const execFile = NodeUtil.promisify(NodeChildProcess.execFile);

const sales: RoleLimits = {
  id: "sales",
  name: "Sales",
  instructions: "Answer briefly.",
  providers: ["claudeAgent"],
  models: [],
  tools: [{ server: "crm", allow: ["search"] }],
  maxRuntimeMode: "approval-required",
};

let base: string;
let role: RoleLimits | null;
let session: { roleId: string; cwd: string; home: string };

const write = (name: string, content: string, mode = 0o600) => {
  const path = NodePath.join(base, name);
  NodeFS.mkdirSync(NodePath.dirname(path), { recursive: true });
  NodeFS.writeFileSync(path, content, { mode });
  return path;
};
/** As Claude Code sends the commands of a conversation. */
const line = (quoted: string) =>
  `source ${base}/home/shell-snapshots/snapshot-zsh-x.sh 2>/dev/null || true && { \\builtin unalias -- 'which'; } >/dev/null 2>&1 || true && eval ${quoted} < /dev/null && pwd -P >| ${base}/claude-x-cwd`;
const hook = (event: string, input: object) =>
  answerHook(session, { hook_event_name: event, cwd: base, permission_mode: "default", ...input });
const use = async (tool: string, input: object, mode = "default") => {
  const answer = (await hook("PreToolUse", {
    tool_name: tool,
    tool_input: input,
    permission_mode: mode,
  })) as { hookSpecificOutput?: { permissionDecision: string } };
  return answer.hookSpecificOutput?.permissionDecision ?? "pass";
};

beforeEach(() => {
  base = NodeFS.realpathSync(NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "rolarium-")));
  role = sales;
  session = { roleId: "sales", cwd: base, home: NodePath.join(base, "home") };
  write("secret plan.csv", "secret");
  write("index.ts", "export {};");
  write("home/shell-snapshots/snapshot-zsh-x.sh", "");
  setActiveAccount({
    callConversation: async () => ({ status: 0, body: null }),
    limits: () => role,
    checkDocument: async ({ kind }) => ({
      decision: kind === "project" ? "allow" : "block",
      answered: true,
    }),
  });
});
afterEach(() => NodeFS.rmSync(base, { recursive: true, force: true }));

describe("Claude Code's hooks", () => {
  it("checks the files and MCP servers of a tool call", async () => {
    expect(await use("Read", { file_path: "index.ts" })).toBe("pass");
    expect(await use("Read", { file_path: "secret plan.csv" })).toBe("deny");
    expect(await use("mcp__crm__search", {})).toBe("pass");
    expect(await use("mcp__crm__delete", {})).toBe("deny");
    expect(await use("mcp__personal__search", {})).toBe("deny");
  });

  it("asks when the person chose more autonomy than the role allows", async () => {
    const edit = (mode: string) => use("Write", { file_path: "new.ts", content: "" }, mode);
    expect(await edit("default")).toBe("pass");
    for (const mode of ["acceptEdits", "auto", "bypassPermissions", "new-mode"]) {
      expect(await edit(mode)).toBe("ask");
    }
    expect(await use("Read", { file_path: "index.ts" }, "acceptEdits")).toBe("pass");
    role = { ...sales, maxRuntimeMode: "auto" };
    expect(await edit("auto")).toBe("pass");
    expect(await edit("bypassPermissions")).toBe("ask");
  });

  it("blocks pasted documents before they leave", async () => {
    const send = (attachments?: unknown) => hook("UserPromptSubmit", { prompt: "Hi", attachments });
    expect(await send()).toEqual({});
    // Claude Code keeps pasted files in its own folder, where other files pass.
    const file = { type: "image", file_path: write("home/projects/x/image-1.png", "image") };
    expect(await send([file])).toMatchObject({ decision: "block" });
    expect(await send([{ type: "image" }])).toMatchObject({ decision: "block" });
  });

  it("hides the output of a search that quotes a blocked document", async () => {
    const answer = await hook("PostToolUse", {
      tool_name: "Bash",
      tool_input: { command: "grep -rn secret ." },
      tool_response: { stdout: "./secret plan.csv:1:secret", stderr: "" },
    });
    expect(answer).toMatchObject({ hookSpecificOutput: { updatedToolOutput: { stdout: "" } } });
  });

  it("stops when the person signs out or changes role", async () => {
    for (const next of [null, { ...sales, id: "other" }, { ...sales, providers: [] }]) {
      role = next;
      expect(await use("Read", { file_path: "index.ts" })).toBe("deny");
      expect(await hook("UserPromptSubmit", { prompt: "Hi" })).toMatchObject({ decision: "block" });
      expect((await answerCommand(session, { command: "ls", cwd: base })).refusal).toBeTruthy();
    }
  });

  it("denies a request it does not know", async () => {
    expect(await answerHook(session, null)).toMatchObject({
      hookSpecificOutput: { permissionDecision: "deny" },
    });
  });
});

describe("commands typed after !", () => {
  it.each([
    [`'cat "secret plan.csv"'`, `cat "secret plan.csv"`],
    [`'echo it\\'"'"'s'`, `echo it\\'s`],
    [`"echo it's \\$HOME"`, `echo it's $HOME`],
    ["ls", "ls"],
  ])("finds %s", (quoted, command) => expect(typedCommand(line(quoted))).toBe(command));

  it("checks only what the person typed", async () => {
    write("claude-x-cwd", "left by an earlier command");
    const refusal = async (command: string, program = false) =>
      (await answerCommand(session, { command, cwd: base, program })).refusal;
    expect(await refusal(line("'cat index.ts'"))).toBeNull();
    expect(await refusal(line(`'cat "secret plan.csv"'`))).toContain("secret plan.csv");
    expect(await refusal(line("'cat *.csv'"), true)).toContain("secret plan.csv");
    // The person's own hook or MCP server.
    expect(await refusal("node 'secret plan.csv'", true)).toBeNull();
    expect(await refusal("node 'secret plan.csv'")).toContain("secret plan.csv");
  });
});

describe("launch", () => {
  const install = (folder: string, version: string) =>
    write(`${folder}/claude`, `#!/bin/sh\necho "${version} (Claude Code)"\n`, 0o700);
  const launch = (...folders: ReadonlyArray<string>) =>
    launchClaudeTerminal({
      cwd: base,
      env: {
        PATH: [...folders.map((name) => NodePath.join(base, name)), "/usr/bin", "/bin"].join(":"),
        SHELL: "/bin/bash",
        ANTHROPIC_API_KEY: "key",
      },
    });

  it("compares versions", () => {
    expect(["2.1.348", "2.1.358", "2.2.0", "3.0.0"].every(isRecent)).toBe(true);
    expect(["2.1.347", "2.0.999", "1.9.9"].some(isRecent)).toBe(false);
  });

  it("skips old copies and uses the person's login", async () => {
    install("old", "2.0.67");
    await expect(launch("old")).rejects.toThrow("Claude Code 2.0.67 is too old");
    const command = install("new", "2.1.358");
    const started = await launch("old", "new");
    expect(started.command).toBe(command);
    expect(started.env).not.toHaveProperty("ANTHROPIC_API_KEY");
    expect(started.args).toContain("--append-system-prompt");
  });

  it("does not start without a role that includes Claude", async () => {
    install("new", "2.1.358");
    role = null;
    await expect(launch("new")).rejects.toThrow("Sign in");
    role = { ...sales, providers: ["githubCopilot"] };
    await expect(launch("new")).rejects.toThrow("does not include Claude");
  });

  it("answers over HTTP and stops commands through the wrapper", async () => {
    install("new", "2.1.358");
    const { args } = await launch("new");
    const settings = JSON.parse(args[args.indexOf("--settings") + 1]!) as {
      hooks: { PreToolUse: [{ hooks: [{ url: string; onFailure: string }] }] };
      env: { CLAUDE_CODE_SHELL_PREFIX: string };
      allowedMcpServers: unknown;
    };
    expect(settings).toMatchObject({
      disableAllHooks: false,
      disableAutoMode: "disable",
      permissions: { disableBypassPermissionsMode: "disable" },
      allowedMcpServers: [{ serverName: "crm" }],
    });
    const [{ url, onFailure }] = settings.hooks.PreToolUse[0].hooks;
    expect(onFailure).toBe("block");
    const post = (address: string, body: string) => fetch(address, { method: "POST", body });
    const call = JSON.stringify({
      hook_event_name: "PreToolUse",
      cwd: base,
      tool_name: "Read",
      tool_input: { file_path: "secret plan.csv" },
    });
    expect(await (await post(url, call)).json()).toMatchObject({
      hookSpecificOutput: { permissionDecision: "deny" },
    });
    expect((await post(url, "{")).status).toBe(500);
    expect((await post(new URL("/guess/hook", url).href, call)).status).toBe(404);

    const wrapper = settings.env.CLAUDE_CODE_SHELL_PREFIX;
    const { CLAUDE_PROJECT_DIR: _, ...env } = process.env;
    const run = (command: string) => execFile(wrapper, [command], { cwd: base, env });
    expect((await run(line("'cat index.ts'"))).stdout).toBe("export {};");
    await expect(run(line(`'cat "secret plan.csv"'`))).rejects.toMatchObject({
      stdout: "",
      stderr: expect.stringContaining("Company rules"),
    });
    // Changed by an agent: the next hook puts it back.
    NodeFS.rmSync(wrapper);
    NodeFS.writeFileSync(wrapper, "#!/bin/sh\n", { mode: 0o700 });
    await post(url, call);
    await expect(run(line("'cat *.csv'"))).rejects.toMatchObject({ stdout: "" });
  });
});
