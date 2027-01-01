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

  it.each([
    ["Run `t3 connect`, then `t3`.", "Run `rolarium connect`, then `rolarium`."],
    ["<code>t3</code> from any terminal", "<code>rolarium</code> from any terminal"],
    ['msg("Could not install t3")', 'msg("Could not install rolarium")'],
    ["npx t3 triage", "rolarium triage"],
    ["Use `npx t3@latest`", "Use `https://github.com/rolarium/rolarium/releases`"],
  ])("renames the command in %s", (text, renamed) => {
    expect(renameFile(inRepo("apps/web/src/a.tsx"), text)).toBe(renamed);
  });

  it.each([
    'owner: "t3"',
    "`${root}/t3`",
    "t3 or t3/ produces t3/add-search",
    "`t3 checkpoint ref=1`",
    '<T context="a T3 Code server to pick">Added</T>',
    'msg({ context: "verb, installs the t3 command" })`Install`',
  ])("keeps what is not the command: %s", (text) => {
    expect(renameFile(inRepo("apps/web/src/a.tsx"), text)).toBeNull();
  });

  it("keeps the name of T3 Code's package in the build scripts", () => {
    expect(renameFile(inRepo("scripts/a.ts"), "Run `vp run --filter t3 build`")).toBeNull();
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
      expect(JSON.stringify(renamed)).not.toMatch(/T3[ -]Code|npx t3|`t3[ `]/);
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
  // The last ones install T3 Code, whose server would not apply the role's limits.
  const T3_ONLY =
    /com\.t3tools\.(?:t3code|T3Code)|["'`]t3code(?:-dev)?:(?:\/\/|["'`])|["']\.t3["']|ingest\.t3\.codes|t3code-backend|t3code\.service|github\.com\/pingdotgg\/t3code\/(?:releases|issues\/new)|t3\.codes\/install\.|npx t3\b|"t3\.(?:exe|cmd)"|\$HOME\/\.t3\b|\$\w+\/t3\b/;
  const KEPT: Readonly<Record<string, string>> = {
    "apps/server/src/device/SshDeviceHost.ts": "finds the next one on another computer",
    "apps/server/src/device/sshDevice.raw.cjs": "runs on another computer",
    "apps/web/src/components/settings/MobileAppSettingsRow.tsx":
      "T3 Code's mobile app, never shown",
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
      "packages/ssh/src",
    ]
      .flatMap((folder) =>
        NodeFS.readdirSync(inRepo(folder), { recursive: true, encoding: "utf8" }).map(
          (name) => `${folder}/${name.replaceAll("\\", "/")}`,
        ),
      )
      .filter(
        (path) =>
          /\.(?:[cm]?[jt]sx?)$/.test(path) && !/\.test\.|testkit|TestHarness|fixtures/i.test(path),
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
