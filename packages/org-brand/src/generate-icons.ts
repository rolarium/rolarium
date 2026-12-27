// oxlint-disable effecttsgo/node-builtin-import -- A standalone macOS script: it draws with `sips`.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { BACKGROUNDS, iconSvg } from "./mark.ts";

const ROOT = NodePath.resolve(import.meta.dirname, "../../..");
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
/** T3 Code's file names, so that nothing that reads the icons has to change. */
const FILES = {
  prod: { app: "black", web: "t3-black", windows: "t3-black" },
  nightly: { app: "nightly", web: "nightly", windows: "nightly" },
  dev: { app: "blueprint", web: "blueprint", windows: "blueprint" },
} as const;

const work = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "rolarium-icons-"));

function png(background: string, size: number, inset = 0): Buffer {
  const svg = NodePath.join(work, "icon.svg");
  const output = NodePath.join(work, "icon.png");
  NodeFS.writeFileSync(svg, iconSvg({ background, size, inset }));
  NodeChildProcess.execFileSync("sips", ["-s", "format", "png", svg, "--out", output]);
  return NodeFS.readFileSync(output);
}

function ico(background: string): Buffer {
  const images = ICO_SIZES.map((size) => ({ size, data: png(background, size) }));
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, data }, index) => {
    const entry = 6 + 16 * index;
    header.writeUInt8(size % 256, entry);
    header.writeUInt8(size % 256, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(data.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map(({ data }) => data)]);
}

try {
  for (const channel of ["prod", "nightly", "dev"] as const) {
    const background = BACKGROUNDS[channel];
    const { app, web, windows } = FILES[channel];
    const save = (name: string, data: Buffer | string) =>
      NodeFS.writeFileSync(NodePath.join(ROOT, "assets", channel, name), data);
    save(`${app}-ios-1024.png`, png(background, 1024));
    save(`${app}-universal-1024.png`, png(background, 1024));
    save(`${app}-macos-1024.png`, png(background, 1024, 100 / 1024));
    const icon = ico(background);
    save(`${windows}-windows.ico`, icon);
    const webFiles = {
      "favicon.ico": icon,
      "favicon-16x16.png": png(background, 16),
      "favicon-32x32.png": png(background, 32),
      "apple-touch-icon.png": png(background, 180),
      "icon-192x192.png": png(background, 192),
      "icon-512x512.png": png(background, 512),
    };
    for (const [name, data] of Object.entries(webFiles)) {
      save(`${web}-web-${name.replace("apple-touch-icon", "apple-touch-180")}`, data);
      if (channel === "dev") {
        NodeFS.writeFileSync(NodePath.join(ROOT, "apps/web/public", name), data);
      }
    }
  }
  NodeFS.writeFileSync(
    NodePath.join(ROOT, "assets/prod/logo.svg"),
    iconSvg({ background: BACKGROUNDS.prod, size: 128 }),
  );
} finally {
  NodeFS.rmSync(work, { recursive: true });
}
