const OWN_PACKAGE = /^packages\/org-[^/]+\//;

export interface PatchList {
  readonly release: string;
  /** T3 Code files we change. */
  readonly patched: ReadonlySet<string>;
  /** Files we add inside T3 Code's folders. */
  readonly added: ReadonlySet<string>;
}

export interface Change {
  /** Git's status letter: A, M, D or T. */
  readonly status: string;
  readonly path: string;
}

export function parsePatchList(markdown: string): PatchList {
  const release = /^Release di partenza: `(v\d+\.\d+\.\d+)`/m.exec(markdown)?.[1];
  if (!release) {
    throw new Error("UPSTREAM_PATCHES.md non indica la release stabile di partenza.");
  }
  const paths = (pattern: RegExp) =>
    new Set(Array.from(markdown.matchAll(pattern), (match) => match[1] ?? ""));
  return { release, patched: paths(/^\| `([^`]+)`/gm), added: paths(/^- `([^`]+)`/gm) };
}

/** Parses `git diff --name-status --no-renames -z`. */
export function parseChanges(output: string): ReadonlyArray<Change> {
  const fields = output.split("\0");
  const changes: Array<Change> = [];
  for (let index = 0; index + 1 < fields.length; index += 2) {
    changes.push({ status: fields[index] ?? "", path: fields[index + 1] ?? "" });
  }
  return changes;
}

export function findProblems(
  list: PatchList,
  changes: ReadonlyArray<Change>,
): ReadonlyArray<string> {
  const problems: Array<string> = [];
  const patched = new Set<string>();
  const added = new Set<string>();
  for (const { status, path } of changes) {
    if (status === "A") {
      added.add(path);
      if (!OWN_PACKAGE.test(path) && !list.added.has(path)) {
        problems.push(`${path}: file nuovo fuori da packages/org-*, non in elenco`);
      }
    } else {
      patched.add(path);
      if (!list.patched.has(path)) {
        problems.push(
          `${path}: file di T3 Code ${status === "D" ? "eliminato" : "modificato"}, non in elenco`,
        );
      }
    }
  }
  for (const path of list.patched) {
    if (!patched.has(path)) problems.push(`${path}: in elenco, ma uguale a T3 Code`);
  }
  for (const path of list.added) {
    if (!added.has(path)) problems.push(`${path}: in elenco come file nuovo, ma non lo è`);
  }
  return problems;
}
