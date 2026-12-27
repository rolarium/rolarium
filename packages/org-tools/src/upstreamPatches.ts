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
    throw new Error("UPSTREAM_PATCHES.md does not name the stable release it starts from.");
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

/** Whether a list names a path, on its own or with a folder that ends in "/". */
const names = (list: ReadonlySet<string>, path: string) =>
  list.has(path) || Array.from(list).some((entry) => entry.endsWith("/") && path.startsWith(entry));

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
        problems.push(`${path}: new file outside packages/org-*, not listed`);
      }
    } else {
      patched.add(path);
      if (!names(list.patched, path)) {
        problems.push(
          `${path}: T3 Code file ${status === "D" ? "deleted" : "changed"}, not listed`,
        );
      }
    }
  }
  for (const path of list.patched) {
    const used = path.endsWith("/")
      ? Array.from(patched).some((file) => file.startsWith(path))
      : patched.has(path);
    if (!used) problems.push(`${path}: listed, but the same as in T3 Code`);
  }
  for (const path of list.added) {
    if (!added.has(path)) problems.push(`${path}: listed as a new file, but it is not one`);
  }
  return problems;
}
