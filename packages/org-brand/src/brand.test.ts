// oxlint-disable effecttsgo/node-builtin-import -- Reads T3 Code's own catalogs.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { describe, expect, it } from "vite-plus/test";

import { renameCatalog, renameFile } from "./brand.ts";
import { versionIcons } from "./versionIcons.ts";

const ROOT = NodePath.resolve(import.meta.dirname, "../../..");
const inRepo = (path: string) => NodePath.join(ROOT, path);

describe("renameFile", () => {
  it("renames T3 Code's files, also when a build tool adds a query", () => {
    expect(renameFile(inRepo("apps/web/src/a.tsx"), "`T3 Code home`")).toBe("`Rolarium home`");
    expect(renameFile(inRepo("apps/desktop/src/a.html?raw"), "T3 Code")).toBe("Rolarium");
  });

  it("keeps our files, which credit T3 Code, and libraries", () => {
    for (const path of [
      "packages/org-client/src/a.tsx",
      "node_modules/a/b.js",
      "apps/web/node_modules/a/b.js",
      "LICENSE",
    ]) {
      expect(renameFile(inRepo(path), "T3 Code")).toBeNull();
    }
  });
});

describe("renameCatalog", () => {
  it.each(["web", "desktop"])("renames every %s translation without losing one", (app) => {
    const folder = inRepo(`apps/${app}/src/i18n/translations`);
    const read = (name: string) =>
      JSON.parse(NodeFS.readFileSync(NodePath.join(folder, name), "utf8"));
    const english = read("en.json");
    for (const name of NodeFS.readdirSync(folder)) {
      const catalog = read(name);
      const renamed = renameCatalog(catalog, english);
      expect(Object.keys(renamed)).toHaveLength(Object.keys(catalog).length);
      expect(JSON.stringify(renamed)).not.toContain("T3 Code");
    }
  });
});

it("gives every icon in T3 Code's page an address that changes with the drawing", () => {
  const html = versionIcons(NodeFS.readFileSync(inRepo("apps/web/index.html"), "utf8"));
  expect(html).toMatch(/href="\/favicon\.ico\?v=[0-9a-f]{8}"/);
  expect(html).not.toMatch(/\/(?:favicon\.ico|apple-touch-icon\.png)"/);
});
