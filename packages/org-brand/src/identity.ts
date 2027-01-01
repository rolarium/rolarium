/** Where our code, releases and issues are. We own no domain, so the app's id is GitHub's. */
const REPOSITORY = "rolarium/rolarium";
export const RELEASES_PAGE = `https://github.com/${REPOSITORY}/releases`;
/** T3 Code's is `t3`: with the same name, only one of the two would run in a terminal. */
export const COMMAND = "rolarium";
const APP_ID = "io.github.rolarium.rolarium";
const T3_REPOSITORY = "pingdotgg/t3code";
const T3_APP_ID = "com.t3tools.t3code";

type Replacements = ReadonlyArray<readonly [find: string, replacement: string]>;

const HOME: Replacements = [['".t3"', '".rolarium"']];
const OWN_ID: Replacements = [[T3_APP_ID, APP_ID]];
const OWN_REPOSITORY: Replacements = [[T3_REPOSITORY, REPOSITORY]];

/**
 * What tells our app from T3 Code on the same computer, and the T3 services it must not use. Like
 * the name, it changes while building, so T3 Code's files and tests stay as they are. A test fails
 * when a text is no longer in its file, or when T3 Code adds an id that is not here.
 */
export const IDENTITY: Readonly<Record<string, Replacements>> = {
  // Ids known to the operating system.
  "apps/desktop/scripts/electron-launcher.mjs": [
    ...OWN_ID,
    ['["t3code-dev"] : ["t3code"]', '["rolarium-dev"] : ["rolarium"]'],
  ],
  "apps/desktop/src/app/DesktopEnvironment.ts": OWN_ID,
  "apps/desktop/src/app/DesktopEarlyElectronStartup.ts": [
    ["com.t3tools.T3Code", "io.github.rolarium.Rolarium"],
  ],
  "apps/desktop/src/snapShot/KdeSnapShot.ts": [
    ["com.t3tools.T3Code", "io.github.rolarium.Rolarium"],
    ['"t3code"', '"rolarium"'],
  ],
  "apps/server/src/cloud/bootService.ts": [
    ...OWN_ID,
    ['BOOT_SERVICE_NAME = "t3code"', 'BOOT_SERVICE_NAME = "rolarium"'],
    ['localAppData, "t3code"', 'localAppData, "rolarium"'],
    ["t3code.service", "rolarium.service"],
  ],
  "apps/server/src/serviceLauncher.ts": [
    ['localAppData, "t3code"', 'localAppData, "rolarium"'],
    ["`t3code-${domain}", "`rolarium-${domain}"],
  ],
  "scripts/build-desktop-artifact.ts": [
    [`DESKTOP_APP_ID = "${T3_APP_ID}"`, `DESKTOP_APP_ID = "${APP_ID}"`],
    ["com.t3tools.T3Code", "io.github.rolarium.Rolarium"],
    [`/usr/share/metainfo/${T3_APP_ID}`, `/usr/share/metainfo/${APP_ID}`],
    ["/usr/share/doc/t3code/", "/usr/share/doc/rolarium/"],
    ['["t3code", "t3code-dev"]', '["rolarium", "rolarium-dev"]'],
    ['executableName: "t3code"', 'executableName: "rolarium"'],
    ['name: "t3code"', 'name: "rolarium"'],
    ["T3 Tools <hello@t3.codes>", "Rolarium <rolarium@users.noreply.github.com>"],
    ['author: "T3 Tools"', 'author: "Rolarium"'],
    ['homepage: "https://t3.codes"', `homepage: "https://github.com/${REPOSITORY}"`],
  ],

  // The command in a terminal. `brand.ts` renames it in texts; these are file names and the names
  // that the program compares. The executable inside a server package stays `t3`.
  "apps/desktop/src/app/DesktopCliCommand.ts": [
    ['path.join(directory, "t3")', `path.join(directory, "${COMMAND}")`],
    ['["t3.cmd", "t3.exe"] : ["t3"]', `["${COMMAND}.cmd", "${COMMAND}.exe"] : ["${COMMAND}"]`],
  ],
  "apps/desktop/src/app/DesktopCliShim.ts": [
    ['"t3.cmd" : "t3"', `"${COMMAND}.cmd" : "${COMMAND}"`],
  ],
  "apps/desktop/src/wsl/wslCliCommand.ts": [
    ["$local_bin/t3", `$local_bin/${COMMAND}`],
    ["$home_bin/t3", `$home_bin/${COMMAND}`],
    ["$entry/t3", `$entry/${COMMAND}`],
    ["${entry%/}/t3", `\${entry%/}/${COMMAND}`],
    ["$dir/t3", `$dir/${COMMAND}`],
  ],
  "apps/server/src/binCli.ts": [
    ['Command.make("t3"', `Command.make("${COMMAND}"`],
    ['commandPath: ["t3"', `commandPath: ["${COMMAND}"`],
  ],
  "apps/server/src/cli/invocation.ts": [
    ['resolveCommandPath("t3")', `resolveCommandPath("${COMMAND}")`],
    ["`t3 ${", `\`${COMMAND} \${`],
  ],
  "apps/server/src/cli/update.ts": [
    ['["t3", "update"]', `["${COMMAND}", "update"]`],
    ["/t3code.service", "/rolarium.service"],
  ],
  "apps/server/src/cliVersion.ts": [["[1mt3", `[1m${COMMAND}`]],
  "apps/server/src/feedback/FeedbackReport.ts": [['"t3",', `"${COMMAND}",`]],

  // T3 Code's installers, for another computer or this one: its server ignores the role's limits.
  "apps/server/src/cli/install.ts": [
    ["irm https://t3.codes/install.ps1 | iex", RELEASES_PAGE],
    ["curl -fsSL https://t3.codes/install.sh | sh", RELEASES_PAGE],
    ["Keep using npx t3.", "Move it to another folder."],
  ],
  "apps/server/src/cli/pair.ts": [
    ["npx t3@${target.descriptor.serverVersion} pair", `${COMMAND} pair`],
  ],
  "apps/server/src/cloud/servicePreflight.ts": [
    ["curl -fsSL https://t3.codes/install.sh | T3CODE_VERSION=${version} sh", RELEASES_PAGE],
  ],
  "apps/web/src/components/InstallT3Commands.tsx": [
    ["irm https://t3.codes/install.ps1 | iex", RELEASES_PAGE],
    ["curl -fsSL https://t3.codes/install.sh | sh", RELEASES_PAGE],
  ],
  "packages/ssh/src/tunnel.ts": [["https://t3.codes/install.sh", RELEASES_PAGE]],

  // T3 Code's phone app, which ignores them too. We have none.
  "apps/web/src/components/settings/SettingsPanels.tsx": [
    ["<MobileAppSettingsRow />", "{null}"],
    [
      "See your agents, import projects, and set up your phone.",
      "See your agents and import projects.",
    ],
  ],
  "apps/web/src/components/settings/settingsSearch.ts": [
    // Searching the settings would otherwise still find the row.
    ['id: "mobile-app",', 'id: "mobile-app",\n    cloudOnly: true,'],
  ],
  "apps/web/src/onboarding/welcomePage.logic.ts": [["input.isPrimary &&", "false &&"]],

  // Folders.
  "apps/desktop/src/app/DesktopStatePaths.ts": HOME,
  "apps/desktop/src/app/DesktopUserData.ts": [
    ['"t3code-dev"', '"rolarium-dev"'],
    ['"t3code-v2"', '"rolarium"'],
    // Takes over an older T3 Code's encryption key.
    ['"t3code", "Local State"', '"rolarium", "Local State"'],
  ],
  "apps/desktop/src/app/DesktopLegacyLocalStorage.ts": [['"t3code"', '"rolarium"']],
  "apps/desktop/src/backend/DesktopBackendRecoveryDirectory.ts": [
    ["t3code-backend-recovery", "rolarium-backend-recovery"],
  ],
  "apps/desktop/src/compileCache.ts": [['"t3code"', '"rolarium"']],
  "apps/desktop/src/snapShot/GnomeCaptureSetup.ts": [['"t3code"', '"rolarium"']],
  "apps/desktop/src/snapShot/HyprlandSnapShot.ts": [['"t3code"', '"rolarium"']],
  "apps/desktop/src/wsl/DesktopWslEnvironment.ts": [["$HOME/.t3/", "$HOME/.rolarium/"]],
  "apps/server/src/cli/browser.ts": HOME,
  "apps/server/src/cliCompileCache.ts": [['"t3code"', '"rolarium"']],
  "apps/server/src/os-jank.ts": HOME,
  "apps/server/src/project/AgentSessionScanner.ts": [["/.t3/worktrees/", "/.rolarium/worktrees/"]],
  "scripts/dev-runner.ts": HOME,

  // Links that open the app.
  "apps/desktop/src/electron/ElectronProtocol.ts": [
    ['"t3code"', '"rolarium"'],
    ['"t3code-dev"', '"rolarium-dev"'],
  ],
  "apps/server/src/httpCors.ts": [
    ["t3code://", "rolarium://"],
    ["t3code-dev://", "rolarium-dev://"],
  ],
  "packages/shared/src/codexAuthHandoff.ts": [
    ['"t3code-dev" : "t3code"', '"rolarium-dev" : "rolarium"'],
    ['"t3code-dev:" : "t3code:"', '"rolarium-dev:" : "rolarium:"'],
  ],
  "packages/shared/src/promptLinks.ts": [['"t3code"', '"rolarium"']],
  "packages/shared/src/providerAuthReturnUrl.ts": [
    ['"t3code:", "t3code-dev:"', '"rolarium:", "rolarium-dev:"'],
  ],
  "packages/shared/src/remote.ts": [["t3code://", "rolarium://"]],

  // Where an administrator puts T3 Code's own policy.
  "packages/shared/src/managedPolicyFile.ts": [
    ...HOME,
    ...OWN_ID,
    ["Application Support/T3Code/", "Application Support/Rolarium/"],
    ["Program Files\\\\T3Code\\\\", "Program Files\\\\Rolarium\\\\"],
    ["/etc/t3code/", "/etc/rolarium/"],
    ["Policies\\\\T3Tools\\\\T3Code", "Policies\\\\Rolarium"],
  ],
  "apps/server/src/policy/policyTemplates.ts": [
    ...OWN_ID,
    [
      'prefix="t3code" namespace="T3Tools.Policies.T3Code"',
      'prefix="rolarium" namespace="Rolarium.Policies"',
    ],
  ],

  // T3 services. Nothing is sent while the policy in org-policy keeps telemetry off; this address
  // makes sure that it could not arrive either.
  "apps/server/src/telemetry/AnalyticsService.ts": [
    ["https://ingest.t3.codes", "https://telemetry.invalid"],
  ],
  // A T3 Code server would not apply the role's limits.
  "packages/shared/src/cliRelease.ts": [
    ...OWN_REPOSITORY,
    ["https://t3.codes/download?channel=nightly", RELEASES_PAGE],
    ['"https://t3.codes/download"', `"${RELEASES_PAGE}"`],
  ],
  "apps/desktop/src/updates/DesktopUpdates.ts": [
    ['"pingdotgg" && feed.repo === "t3code"', '"rolarium" && feed.repo === "rolarium"'],
  ],

  // Links and reports that people would take for ours.
  "apps/desktop/src/app/DesktopStartupRecovery.ts": OWN_REPOSITORY,
  "apps/server/src/triage/TriageService.ts": OWN_REPOSITORY,
  "apps/server/src/triage/triagePrompt.ts": OWN_REPOSITORY,
  "apps/web/src/branding.ts": [["https://t3.codes/download", RELEASES_PAGE]],
  "apps/web/src/legalLinks.ts": [
    ["https://t3.codes/privacy-policy", `https://github.com/${REPOSITORY}#privacy`],
  ],
  "apps/web/src/lib/bootError.ts": [
    ...OWN_REPOSITORY,
    ["https://t3.codes/download", RELEASES_PAGE],
  ],
  "packages/client-runtime/src/githubStarPrompt.ts": OWN_REPOSITORY,
};

export const applyIdentity = (path: string, content: string) =>
  (IDENTITY[path] ?? []).reduce(
    (text, [find, replacement]) => text.replaceAll(find, replacement),
    content,
  );
