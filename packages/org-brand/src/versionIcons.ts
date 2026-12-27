import * as NodeCrypto from "node:crypto";

import { BACKGROUNDS, iconSvg } from "./mark.ts";

const drawings = Object.values(BACKGROUNDS).map((background) => iconSvg({ background, size: 1 }));
const VERSION = NodeCrypto.createHash("sha256").update(drawings.join("")).digest("hex").slice(0, 8);

/** Browsers keep a tab's icon for its address, also after the file changes. A new drawing gets a new one. */
export const versionIcons = (html: string) =>
  html.replace(/(["'])(\/(?:favicon\.ico|apple-touch-icon\.png))\1/g, `$1$2?v=${VERSION}$1`);
