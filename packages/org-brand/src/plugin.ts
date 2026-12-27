import type { Plugin } from "vite-plus";

import { APP_NAME, rename, renameFile } from "./brand.ts";
import { versionIcons } from "./versionIcons.ts";

export { APP_NAME, rename };

/**
 * Shows our name in place of T3 Code's while building, so T3 Code's files stay as they are.
 * Tests keep T3 Code's name: they are T3 Code's own tests.
 */
export function brandPlugin(): Plugin {
  const active = !process.env.VITEST;
  return {
    name: "rolarium:brand",
    enforce: "pre",
    transform(code, id) {
      const renamed = active ? renameFile(id, code) : null;
      return renamed === null ? null : { code: renamed, map: null };
    },
    transformIndexHtml: {
      order: "pre",
      handler: (html) => (active ? versionIcons(rename(html)) : html),
    },
  };
}
