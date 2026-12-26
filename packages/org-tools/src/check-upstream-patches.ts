// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- A one-shot CI check that runs without installing dependencies.
import * as NodeChildProcess from "node:child_process";

import { findProblems, parseChanges, parsePatchList } from "./upstreamPatches.ts";

const UPSTREAM = "https://github.com/pingdotgg/t3code.git";

const git = (...args: ReadonlyArray<string>) =>
  NodeChildProcess.execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

const list = parsePatchList(git("show", "HEAD:UPSTREAM_PATCHES.md"));

// The release comes from T3 Code itself, so a tag moved in our fork cannot hide a change.
git("fetch", "--quiet", "--no-tags", UPSTREAM, `refs/tags/${list.release}`);
const release = git("rev-parse", "FETCH_HEAD^{commit}").trim();

const problems: Array<string> = [];
// A squashed alignment has the right files but loses the shared history the next merge needs.
if (git("merge-base", release, "HEAD").trim() !== release) {
  problems.push(`${list.release}: non è nella storia del ramo. Va unita con merge, senza squash`);
}
problems.push(
  ...findProblems(
    list,
    parseChanges(git("diff", "--name-status", "--no-renames", "-z", release, "HEAD")),
  ),
);

if (problems.length > 0) {
  console.error(`Differenze non previste rispetto a T3 Code ${list.release}:`);
  for (const problem of problems) console.error(`- ${problem}`);
  console.error("Sposta il codice in packages/org-* oppure aggiorna UPSTREAM_PATCHES.md.");
  process.exitCode = 1;
} else {
  console.log(`Nessuna differenza imprevista rispetto a T3 Code ${list.release}.`);
}
