import { expect, it } from "vite-plus/test";

import { isNewerRelease, parseUnmerged, pullRequestBody, withRelease } from "./alignment.ts";
import { parsePatchList } from "./upstreamPatches.ts";

it("accepts only later stable releases", () => {
  expect(isNewerRelease("v0.1.19", "v0.1.18")).toBe(true);
  expect(isNewerRelease("v0.10.0", "v0.9.9")).toBe(true);
  expect(isNewerRelease("v0.1.18", "v0.1.18")).toBe(false);
  expect(isNewerRelease("v0.1.17", "v0.1.18")).toBe(false);
  expect(isNewerRelease("v0.1.19-nightly.20261227.1", "v0.1.18")).toBe(false);
});

it("records the new release where the check reads it", () => {
  const list = "# List\n\nRelease di partenza: `v0.1.18`.\n";
  expect(parsePatchList(withRelease(list, "v0.1.19")).release).toBe("v0.1.19");
});

it("tells our deletions from real conflicts", () => {
  const entry = (stage: number, path: string) => `100644 abc ${stage}\t${path}\0`;
  const output =
    entry(1, "a.ts") +
    entry(2, "a.ts") +
    entry(3, "a.ts") +
    entry(1, "b c.png") +
    entry(3, "b c.png");
  expect(parseUnmerged(output)).toEqual([
    { path: "a.ts", deletedByUs: false },
    { path: "b c.png", deletedByUs: true },
  ]);
});

it("lists every conflict in the pull request", () => {
  const release = { from: "v0.1.18", to: "v0.1.19" };
  expect(pullRequestBody({ ...release, conflicts: ["a.ts"] })).toContain("- [ ] `a.ts`");
  expect(pullRequestBody({ ...release, conflicts: [] })).toContain("None.");
});
