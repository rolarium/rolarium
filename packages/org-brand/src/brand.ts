// oxlint-disable effecttsgo/node-builtin-import -- Runs inside build tools, outside the Effect runtime.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { hashSource } from "generaltranslation/id";

export const APP_NAME = "Rolarium";
const T3_NAME = "T3 Code";

const REPO_ROOT = NodePath.resolve(import.meta.dirname, "../../..");
/** T3 Code's own files. Ours, in packages/org-*, name T3 Code only to credit it. */
const RENAMED_FILE =
  /^(?:apps\/(?:web|desktop|server)|scripts|packages\/(?!org-)[^/]+)\/(?:.*\/)?[^/]+\.(?:[cm]?[jt]sx?|json|html)$/;
const CATALOG = /\/i18n\/translations\/[^/]+\.json$/;

export const rename = (text: string) => text.replaceAll(T3_NAME, APP_NAME);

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
      const dataFormat = ["MESSAGE_TREE", "JSX"].find((format) => hash(source, format) === key);
      if (!dataFormat) throw new Error(`Cannot rename the translation ${key}: unknown key format.`);
      return [hash(renamed, dataFormat), renameValue(translation)];
    }),
  );
}

/** The renamed content of a file, or null when it stays as it is. */
export function renameFile(id: string, content: string): string | null {
  if (!content.includes(T3_NAME)) return null;
  const file = id.replace(/[?#].*$/, "");
  const path = NodePath.relative(REPO_ROOT, file).replaceAll("\\", "/");
  if (!RENAMED_FILE.test(path) || path.includes("node_modules/")) return null;
  if (!CATALOG.test(path)) return rename(content);
  const english = NodeFS.readFileSync(NodePath.join(NodePath.dirname(file), "en.json"), "utf8");
  return JSON.stringify(renameCatalog(JSON.parse(content), JSON.parse(english)));
}

const hash = (source: unknown, dataFormat: string) =>
  hashSource({ source, dataFormat } as Parameters<typeof hashSource>[0]);

function renameValue(value: unknown): unknown {
  const text = JSON.stringify(value);
  return text?.includes(T3_NAME) ? JSON.parse(rename(text)) : value;
}
