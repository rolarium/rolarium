// oxlint-disable effecttsgo/node-builtin-import -- Reads T3 Code's own catalogs.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { describe, expect, it } from "vite-plus/test";

import { renameCatalog, renameFile } from "./brand.ts";
import { IDENTITY } from "./identity.ts";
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
      expect(JSON.stringify(renamed)).not.toMatch(/T3[ -]Code/);
    }
  });
});

it("gives every icon in T3 Code's page an address that changes with the drawing", () => {
  const html = versionIcons(NodeFS.readFileSync(inRepo("apps/web/index.html"), "utf8"));
  expect(html).toMatch(/href="\/favicon\.ico\?v=[0-9a-f]{8}"/);
  expect(html).not.toMatch(/\/(?:favicon\.ico|apple-touch-icon\.png)"/);
});

describe("identity", () => {
  const read = (path: string) => NodeFS.readFileSync(inRepo(path), "utf8");

  it.each(Object.entries(IDENTITY))("still finds every text to replace in %s", (path, texts) => {
    const content = read(path);
    const missing = texts.filter(([find]) => !content.includes(find));
    expect(missing).toEqual([]);
  });

  // Each of these would mix our app with an installed T3 Code, or send data to T3.
  const T3_ONLY =
    /com\.t3tools\.(?:t3code|T3Code)|["'`]t3code(?:-dev)?:(?:\/\/|["'`])|["']\.t3["']|ingest\.t3\.codes|github\.com\/pingdotgg\/t3code\/(?:releases|issues\/new)/;
  const KEPT: Readonly<Record<string, string>> = {
    "apps/server/src/device/sshDevice.raw.cjs": "runs on another computer",
    "apps/web/src/components/settings/MobileAppSettingsRow.tsx": "T3 Code's mobile app",
    "packages/client-runtime/src/appStore.ts": "T3 Code's mobile app",
    "packages/shared/src/devHome.ts": "development data inside a worktree",
  };

  it("leaves no T3 Code id in what we ship", () => {
    const files = [
      "apps/desktop/src",
      "apps/server/src",
      "apps/web/src",
      "packages/client-runtime/src",
      "packages/shared/src",
    ]
      .flatMap((folder) =>
        NodeFS.readdirSync(inRepo(folder), { recursive: true, encoding: "utf8" }).map(
          (name) => `${folder}/${name.replaceAll("\\", "/")}`,
        ),
      )
      .filter(
        (path) => /\.(?:[cm]?[jt]sx?)$/.test(path) && !/\.test\.|testkit|fixtures/i.test(path),
      );
    const found = files.filter((path) => {
      const content = read(path);
      const shipped = (renameFile(inRepo(path), content) ?? content).replace(
        /^\s*(?:\/\/|\*|\/\*).*$/gm,
        "",
      );
      return T3_ONLY.test(shipped);
    });
    expect(found.sort()).toEqual(Object.keys(KEPT).sort());
  });
});
