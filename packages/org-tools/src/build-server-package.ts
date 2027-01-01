// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console, t3code/no-global-process-runtime -- A one-shot build command for the computer it runs on.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

// Builds the server package that the desktop app downloads onto a remote computer, laid out as on
// the releases page. It builds for the computer it runs on and publishes nothing.
const root = NodePath.resolve(import.meta.dirname, "../../..");
const platform = process.platform === "darwin" ? "mac" : process.platform;
const arch = process.arch;
if (platform !== "mac" && platform !== "linux") {
  throw new Error("The server package is built on macOS or Linux.");
}

const { version } = JSON.parse(
  NodeFS.readFileSync(NodePath.join(root, "apps/server/package.json"), "utf8"),
) as { version: string };
const output = NodePath.join(NodePath.resolve(process.argv[2] ?? "release/server"), `v${version}`);
const env = {
  ...process.env,
  PATH: [NodePath.join(root, "node_modules/.bin"), process.env.PATH].join(NodePath.delimiter),
};

const run = (command: string, args: ReadonlyArray<string>) => {
  console.log(`> ${[command, ...args].join(" ")}`);
  NodeChildProcess.execFileSync(command, args, { cwd: root, env, stdio: "inherit" });
};
// With our names in place of T3 Code's.
const runNode = (...args: ReadonlyArray<string>) =>
  run(process.execPath, ["--import", "./packages/org-brand/src/register.ts", ...args]);

run("vp", ["run", "--filter", "t3", "build"]);
run("cargo", [
  "build",
  "--locked",
  "--release",
  "--manifest-path",
  "native/resource-monitor/Cargo.toml",
]);

const monitors = NodePath.join(root, "apps/server/dist/resource-monitor");
const monitor = NodePath.join(monitors, `${process.platform}-${arch}`, "t3-resource-monitor");
NodeFS.mkdirSync(NodePath.dirname(monitor), { recursive: true });
NodeFS.copyFileSync(
  NodePath.join(root, "native/resource-monitor/target/release/t3-resource-monitor"),
  monitor,
);

runNode("apps/server/scripts/cli.ts", "build-exe");
runNode(
  "scripts/build-cli-archive.ts",
  "--platform",
  platform,
  "--arch",
  arch,
  "--version",
  version,
  "--output-dir",
  output,
);

const packages = NodeFS.readdirSync(output).filter((name) => name.endsWith(".tar.gz"));
for (const name of packages.filter((each) =>
  each.endsWith(`-${process.platform}-${arch}.tar.gz`),
)) {
  runNode(
    "scripts/smoke-cli-archive.ts",
    "--archive",
    NodePath.join(output, name),
    "--expect-version",
    version,
  );
}

// The remote computer checks its download against this list.
const sums = packages.sort().map((name) => {
  const hash = NodeCrypto.createHash("sha256");
  hash.update(NodeFS.readFileSync(NodePath.join(output, name)));
  return `${hash.digest("hex")}  ${name}\n`;
});
NodeFS.writeFileSync(NodePath.join(output, "SHA256SUMS"), sums.join(""));
console.log(`Wrote ${packages.join(", ")} and SHA256SUMS to ${output}.`);
