// oxlint-disable effecttsgo/node-builtin-import -- Read by Electron's main process and by T3 Code's server, outside Effect.
import * as NodeFS from "node:fs";

/**
 * Where an administrator writes the company server's address, in folders that users cannot change.
 * It wins over the environment, which they can.
 */
const MANAGED_FILES: Partial<Record<NodeJS.Platform, string>> = {
  darwin: "/Library/Application Support/Rolegate/config.json",
  linux: "/etc/rolegate/config.json",
  win32: "C:\\Program Files\\Rolegate\\config.json",
};

/** Undefined without a company server. A file that cannot be read gives a value no one accepts. */
export function configuredServerUrl(
  environment: NodeJS.ProcessEnv = process.env,
  // oxlint-disable-next-line t3code/no-global-process-runtime -- See the top of the file.
  file = MANAGED_FILES[process.platform],
): string | undefined {
  if (file !== undefined) {
    try {
      const config: unknown = JSON.parse(NodeFS.readFileSync(file, "utf8"));
      const url =
        typeof config === "object" && config !== null && "serverUrl" in config
          ? config.serverUrl
          : undefined;
      return typeof url === "string" && url ? url : `${file} is not valid`;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return `${file} is not valid`;
    }
  }
  return environment.ROLEGATE_SERVER_URL || undefined;
}
