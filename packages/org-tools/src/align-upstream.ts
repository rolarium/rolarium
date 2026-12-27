// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- A one-shot command that runs without installing dependencies.
/**
 * Opens a pull request that merges T3 Code's latest stable release. Never merges it, and works in a
 * folder of its own, so it can run while someone uses this checkout.
 *
 *   node packages/org-tools/src/align-upstream.ts            opens the pull request
 *   node packages/org-tools/src/align-upstream.ts --dry-run  only says what would conflict
 */
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";

import { isNewerRelease, parseUnmerged, pullRequestBody, withRelease } from "./alignment.ts";
import { parsePatchList } from "./upstreamPatches.ts";

const UPSTREAM = "pingdotgg/t3code";
const REPOSITORY = "rolarium/rolarium";
const PATCH_LIST = "UPSTREAM_PATCHES.md";
const LOCKFILE = "pnpm-lock.yaml";

const { values: options } = NodeUtil.parseArgs({
  options: {
    "dry-run": { type: "boolean", default: false },
    // To repeat an alignment of the past.
    base: { type: "string", default: "origin/main" },
    release: { type: "string" },
  },
});

const run = (command: string, args: ReadonlyArray<string>, cwd?: string) =>
  NodeChildProcess.execFileSync(command, args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();

run("git", ["fetch", "--quiet", "origin", "main"]);
const { release: from } = parsePatchList(run("git", ["show", `${options.base}:${PATCH_LIST}`]));
const to =
  options.release ?? run("gh", ["api", `repos/${UPSTREAM}/releases/latest`, "--jq", ".tag_name"]);
const branch = `align-${to}`;

if (!isNewerRelease(to, from)) {
  console.log(`Already at T3 Code ${from}; the latest stable release is ${to}.`);
} else if (!options["dry-run"] && run("git", ["ls-remote", "--heads", "origin", branch])) {
  console.log(`The branch ${branch} is already on GitHub.`);
} else {
  align();
}

function align() {
  run("git", [
    "fetch",
    "--quiet",
    "--no-tags",
    `https://github.com/${UPSTREAM}.git`,
    `refs/tags/${to}`,
  ]);
  const release = run("git", ["rev-parse", "FETCH_HEAD^{commit}"]);
  const parent = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "rolarium-align-"));
  const folder = NodePath.join(parent, "client");
  // The branch may stop at a conflict, which the hooks for finished work would refuse.
  const git = (...args: ReadonlyArray<string>) =>
    run("git", ["-c", "core.hooksPath=/dev/null", ...args], folder);
  try {
    run("git", ["worktree", "add", "--quiet", "--detach", folder, options.base]);
    const merge = NodeChildProcess.spawnSync("git", ["merge", "--no-ff", "--no-commit", release], {
      cwd: folder,
      encoding: "utf8",
    });
    const unmerged = parseUnmerged(git("ls-files", "--unmerged", "-z"));
    if (merge.status !== 0 && unmerged.length === 0) throw new Error(merge.stderr || merge.stdout);

    // T3 Code's files that we removed on purpose stay removed. The lockfile is generated.
    for (const { path, deletedByUs } of unmerged) {
      if (deletedByUs) git("rm", "--quiet", "--force", "--", path);
      else if (path === LOCKFILE) git("checkout", "--theirs", "--", path);
    }
    const conflicts = unmerged
      .filter(({ path, deletedByUs }) => !deletedByUs && path !== LOCKFILE)
      .map(({ path }) => path);
    console.log(`T3 Code ${from} to ${to}: ${conflicts.length} files in conflict.`);
    for (const path of conflicts) console.log(`- ${path}`);
    if (options["dry-run"]) return;

    const list = NodePath.join(folder, PATCH_LIST);
    NodeFS.writeFileSync(list, withRelease(NodeFS.readFileSync(list, "utf8"), to));
    git("add", "--all");
    git("commit", "--quiet", "--message", `chore: merge T3 Code ${to}`);
    git("push", "--quiet", "origin", `HEAD:refs/heads/${branch}`);
    console.log(
      run("gh", [
        "pr",
        "create",
        `--repo=${REPOSITORY}`,
        "--base=main",
        `--head=${branch}`,
        `--title=Align with T3 Code ${to}`,
        "--assignee=@me",
        `--body=${pullRequestBody({ from, to, conflicts })}`,
        ...(conflicts.length === 0 ? [] : ["--draft"]),
      ]),
    );
  } finally {
    run("git", ["worktree", "remove", "--force", folder]);
    NodeFS.rmSync(parent, { recursive: true, force: true });
  }
}
