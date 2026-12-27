export interface Alignment {
  readonly from: string;
  readonly to: string;
  /** Files that someone has to resolve; each still has Git's conflict markers, or both versions. */
  readonly conflicts: ReadonlyArray<string>;
}

const STABLE = /^v(\d+)\.(\d+)\.(\d+)$/;

/** Whether `candidate` is a stable release after `current`. */
export function isNewerRelease(candidate: string, current: string): boolean {
  const [next, now] = [candidate, current].map((tag) => STABLE.exec(tag)?.slice(1).map(Number));
  if (!next || !now) return false;
  const index = next.findIndex((part, position) => part !== now[position]);
  return index >= 0 && next[index]! > now[index]!;
}

/** Records the release that the branch now starts from. */
export function withRelease(patchList: string, release: string): string {
  return patchList.replace(/^(Release di partenza: `)[^`]+/m, `$1${release}`);
}

/** The paths of `git ls-files --unmerged -z`, and whether we had deleted each. */
export function parseUnmerged(output: string) {
  const stages = new Map<string, Set<string>>();
  for (const entry of output.split("\0").filter(Boolean)) {
    const [info = "", path = ""] = entry.split("\t");
    const known = stages.get(path) ?? new Set();
    stages.set(path, known.add(info.split(" ")[2] ?? ""));
  }
  // Stage 2 is our version.
  return Array.from(stages, ([path, known]) => ({ path, deletedByUs: !known.has("2") }));
}

export function pullRequestBody({ from, to, conflicts }: Alignment): string {
  const link = `https://github.com/pingdotgg/t3code/releases/tag/${to}`;
  const list = conflicts.map((path) => `- [ ] \`${path}\``).join("\n");
  return `Brings in [T3 Code ${to}](${link}); we were at ${from}. Opened by \`align-upstream.ts\`, which never merges.

## Conflicts

${conflicts.length === 0 ? "None." : `This stays a draft until they are resolved:\n\n${list}`}

## Before merging

- [ ] \`pnpm-lock.yaml\` regenerated with \`pnpm install\`
- [ ] Full check and tests pass
- [ ] Web and desktop start
- [ ] New workflows disabled on GitHub after the merge
- [ ] Merged with a merge commit, never a squash
`;
}
