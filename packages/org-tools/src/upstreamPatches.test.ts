import { describe, expect, it } from "vite-plus/test";

import { findProblems, parseChanges, parsePatchList } from "./upstreamPatches.ts";

const list = parsePatchList(`Release di partenza: \`v1.2.3\`.

| File | Modifica |
| ---- | -------- |
| \`apps/web/src/AppRoot.tsx\` | Aggancio |

- \`apps/web/src/routes/org.tsx\`: pagina.
`);
const expected = "M\0apps/web/src/AppRoot.tsx\0A\0apps/web/src/routes/org.tsx\0";
const check = (output: string) => findProblems(list, parseChanges(output));

describe("upstream patches", () => {
  it("reads the release and accepts listed files and our packages", () => {
    expect(list.release).toBe("v1.2.3");
    expect(check(`${expected}A\0packages/org-client/src/index.ts\0`)).toEqual([]);
  });

  it("rejects unlisted changes, deletions and new files", () => {
    const output = `${expected}M\0apps/web/src/main.tsx\0D\0LICENSE\0A\0packages/organizer/a.ts\0`;
    expect(check(output)).toHaveLength(3);
  });

  it("does not let the list of new files cover a change to a T3 Code file", () => {
    const output = "M\0apps/web/src/AppRoot.tsx\0M\0apps/web/src/routes/org.tsx\0";
    expect(check(output)).toHaveLength(2);
  });

  it("rejects entries that no longer differ from T3 Code", () => {
    expect(check("A\0apps/web/src/routes/org.tsx\0")).toHaveLength(1);
  });

  it("lets a folder cover its files, while at least one differs", () => {
    const folder = parsePatchList("Release di partenza: `v1.2.3`\n| `assets/` | Icone |\n");
    expect(findProblems(folder, parseChanges("M\0assets/a.png\0D\0assets/b/c.svg\0"))).toEqual([]);
    expect(findProblems(folder, parseChanges("M\0assetsx.png\0"))).toHaveLength(2);
  });

  it("needs a stable release", () => {
    expect(() => parsePatchList("Release di partenza: `v1.2.3-nightly.1`")).toThrow();
  });
});
