// Loaded with `node --import`, before any program.
import * as NodeModule from "node:module";
import * as NodeURL from "node:url";

import { renameFile } from "./brand.ts";

/** Does what the build plugin does, for programs that Node runs from source. */
NodeModule.registerHooks({
  load(url, context, nextLoad) {
    const loaded = nextLoad(url, context);
    if (!url.startsWith("file:") || loaded.source == null) return loaded;
    const content =
      typeof loaded.source === "string" ? loaded.source : new TextDecoder().decode(loaded.source);
    const renamed = renameFile(NodeURL.fileURLToPath(url), content);
    return renamed === null ? loaded : { ...loaded, source: renamed };
  },
});
