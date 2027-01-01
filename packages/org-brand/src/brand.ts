// oxlint-disable effecttsgo/node-builtin-import -- Runs inside build tools, outside the Effect runtime.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { hashSource } from "generaltranslation/id";

import { applyIdentity, COMMAND, RELEASES_PAGE } from "./identity.ts";

export const APP_NAME = "Rolarium";
/**
 * Also as German joins it to another word: "T3-Code-Server". Not in `context`, a note for
 * translators that is part of a translation's key.
 */
const T3_NAME = /(?<!context(?:: |=)"[^"]*)T3[ -]Code/g;
/** `npx t3` runs T3 Code's own server, which would not apply the role's limits. */
const T3_PACKAGE = /npx t3@latest/g;
/**
 * The command where a text names it. Not T3 Chat, the T3 team, a branch prefix or the message of a
 * checkpoint's commit.
 */
const T3_COMMAND =
  /(?:npx )?(?<![\w@./-])(?<!context(?:: |=)"[^"]*)t3(?=\\?`|<\/code>|\s+(?!(?:chat|checkpoint|or|team)\b)(?:--|\()?[A-Za-z])|(?<="c":"|[a-z] )t3(?=")/g;
/** In a translation of such a text the next word can be in any alphabet. */
const T3_COMMAND_TRANSLATED = /(?:npx )?(?<![\w@./-])t3(?![\w@./-])/g;

const REPO_ROOT = NodePath.resolve(import.meta.dirname, "../../..");
/** T3 Code's own files. Ours, in packages/org-*, name T3 Code only to credit it. */
const RENAMED_FILE =
  /^(?:apps\/(?:web|desktop|server)|scripts|packages\/(?!org-)[^/]+)\/(?:.*\/)?[^/]+\.(?:[cm]?[jt]sx?|json|html)$/;
const CATALOG = /\/i18n\/translations\/[^/]+\.json$/;

const renameApp = (text: string) => text.replace(T3_NAME, APP_NAME);

export const rename = (text: string) =>
  renameApp(text).replace(T3_PACKAGE, RELEASES_PAGE).replace(T3_COMMAND, COMMAND);

/**
 * T3 Code finds a translation by the hash of its English text, so a renamed text needs a renamed
 * key. `english` is T3 Code's own English catalog, which has the text behind every key.
 */
export function renameCatalog(
  catalog: Readonly<Record<string, unknown>>,
  english: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(catalog).map(([key, translation]) => {
      const source = english[key];
      const renamed = renameValue(source);
      if (renamed === source) return [key, renameValue(translation)];
      const namesCommand = JSON.stringify(source).match(T3_COMMAND) !== null;
      const dataFormat = ["MESSAGE_TREE", "JSX"].find((format) => hash(source, format) === key);
      if (!dataFormat) throw new Error(`Cannot rename the translation ${key}: unknown key format.`);
      return [hash(renamed, dataFormat), renameValue(translation, namesCommand)];
    }),
  );
}

/** The renamed content of a file, or null when it stays as it is. */
export function renameFile(id: string, content: string): string | null {
  const file = id.replace(/[?#].*$/, "");
  const path = NodePath.relative(REPO_ROOT, file).replaceAll("\\", "/");
  if (!RENAMED_FILE.test(path) || path.includes("node_modules/")) return null;
  if (!CATALOG.test(path)) {
    const identified = applyIdentity(path, content);
    // In the build scripts `t3` is the package, which keeps its name.
    const renamed = path.startsWith("scripts/") ? renameApp(identified) : rename(identified);
    return renamed === content ? null : renamed;
  }
  const english = NodeFS.readFileSync(NodePath.join(NodePath.dirname(file), "en.json"), "utf8");
  return JSON.stringify(renameCatalog(JSON.parse(content), JSON.parse(english)));
}

const hash = (source: unknown, dataFormat: string) =>
  hashSource({ source, dataFormat } as Parameters<typeof hashSource>[0]);

function renameValue(value: unknown, namesCommand = false): unknown {
  const text = JSON.stringify(value);
  if (text === undefined) return value;
  const renamed = rename(text);
  const complete = namesCommand ? renamed.replace(T3_COMMAND_TRANSLATED, COMMAND) : renamed;
  return complete === text ? value : JSON.parse(complete);
}
