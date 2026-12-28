// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console, effecttsgo/global-date, effecttsgo/global-timers -- Runs in Electron's main process, outside T3 Code's Effect runtime.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { CompanyAccount, readServerUrl, startRelays } from "@rolarium/account";
import type { AccountState } from "@rolarium/client/account";
import { NO_ANSWER } from "@rolarium/policy/conversation";
import { BLOCKED } from "@rolarium/policy/documents";
import { startDocumentEndpoint } from "@rolarium/policy/endpoint";
import { LimitsWriter } from "@rolarium/policy/file";
import { configuredServerUrl } from "@rolarium/policy/server-url";

import * as Channels from "./channels.ts";

/** How long an admin's change can take to reach an open app. */
const REFRESH_INTERVAL_MS = 60_000;
/** Coming back to the window asks again, but not at every click. */
const FOCUS_REFRESH_MS = 10_000;

interface Sender {
  readonly mainFrame: unknown;
  getType(): string;
}

interface AppWindow {
  readonly webContents: Sender & { send(channel: string, state: AccountState): void };
  isDestroyed(): boolean;
  isMinimized(): boolean;
  restore(): void;
  show(): void;
}

/** The parts of Electron in use, so that this package needs no dependency on it. */
interface MainElectron {
  readonly app: {
    whenReady(): Promise<unknown>;
    getPath(name: "userData"): string;
    focus(options: { steal: boolean }): void;
    on(event: "browser-window-focus", listener: () => void): unknown;
  };
  readonly BrowserWindow: { getAllWindows(): Array<AppWindow> };
  readonly ipcMain: {
    handle(
      channel: string,
      listener: (
        event: { readonly sender: Sender; readonly senderFrame: unknown },
        value: unknown,
      ) => unknown,
    ): void;
  };
  readonly net: { fetch(url: string, init?: RequestInit): Promise<Response> };
  readonly safeStorage: {
    isEncryptionAvailable(): boolean;
    encryptString(value: string): Buffer;
    decryptString(value: Buffer): string;
  };
  readonly shell: { openExternal(url: string): Promise<void> };
}

/** Call once, before the app is ready. Throws when the configured server address is not valid. */
export function startCompanyAccount(electron: MainElectron) {
  const { app, BrowserWindow, ipcMain, net, shell } = electron;
  const serverUrl = readServerUrl(configuredServerUrl());
  // Before the agents' server starts: without limits to read, it runs no agent.
  const limits = serverUrl ? new LimitsWriter() : null;
  const ready: Promise<CompanyAccount | null> = serverUrl
    ? app.whenReady().then(async () => {
        const folder = app.getPath("userData");
        const endpoint = await startDocumentEndpoint(
          async (document) => (await ready)?.checkDocument(document) ?? BLOCKED,
          async (call) => (await ready)?.callConversation(call) ?? NO_ANSWER,
        ).catch((error: unknown) => {
          console.error("Document checks did not start, documents stay blocked:", error);
          return undefined;
        });
        if (limits) limits.documents = endpoint?.url;
        const relay = await startRelays(
          async (gateway, path, init) => (await ready)?.forward(gateway, path, init) ?? null,
        );
        writeLimits(() => limits?.open(NodePath.join(folder, "rolarium-limits")));
        return new CompanyAccount({
          serverUrl,
          // Electron's own fetch follows the computer's proxy and certificate settings.
          fetch: (url, init) => net.fetch(url, init),
          openExternal: (url) => shell.openExternal(url),
          ...encryptedFile(electron, NodePath.join(folder, "rolarium-session")),
          onChange: (state) => {
            for (const window of BrowserWindow.getAllWindows()) {
              if (!window.isDestroyed()) window.webContents.send(Channels.CHANGED, state);
            }
          },
          onLimits: (role, expiresAt) => writeLimits(() => limits?.write(role, expiresAt)),
          relay,
          now: Date.now,
        });
      })
    : Promise.resolve(null);

  const handle = (
    channel: string,
    run: (account: CompanyAccount, sender: Sender, value: unknown) => unknown,
  ) =>
    ipcMain.handle(channel, async ({ sender, senderFrame }, value) => {
      // Preview pages share ipcMain with the app window.
      if (sender.getType() !== "window" || sender.mainFrame !== senderFrame) {
        throw new Error(`Rejected ${channel} from a sender that is not an app window.`);
      }
      const account = await ready;
      if (account) return run(account, sender, value);
      return channel === Channels.GET_STATE ? { status: "disabled" } : undefined;
    });

  handle(Channels.GET_STATE, (account) => account.state);
  handle(Channels.CANCEL_SIGN_IN, (account) => account.cancelSignIn());
  handle(Channels.SIGN_OUT, (account) => account.signOut());
  handle(Channels.SET_ACTIVE_ROLE, (account, _sender, id) =>
    typeof id === "string" ? account.setActiveRole(id) : undefined,
  );
  handle(Channels.CALL_WORKFLOWS, (account, _sender, call) => account.callWorkflows(call));
  handle(Channels.SIGN_IN, async (account, sender) => {
    if (!(await account.signIn())) return;
    // The browser is in front now: bring the user back.
    const window = BrowserWindow.getAllWindows().find(({ webContents }) => webContents === sender);
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.show();
    app.focus({ steal: true });
  });

  void ready.then((account) => {
    if (!account) return;
    let last = 0;
    const refresh = () => {
      last = Date.now();
      void account.refresh();
    };
    refresh();
    setInterval(refresh, REFRESH_INTERVAL_MS).unref();
    app.on("browser-window-focus", () => {
      if (Date.now() - last > FOCUS_REFRESH_MS) refresh();
    });
  });
}

function writeLimits(write: () => void): void {
  try {
    write();
  } catch (error) {
    console.error("Role limits not saved, agents stay stopped:", error);
  }
}

function encryptedFile({ safeStorage }: MainElectron, path: string) {
  return {
    load: (): string | null => {
      try {
        return safeStorage.decryptString(NodeFS.readFileSync(path));
      } catch {
        // Missing, or encrypted by another user or computer: sign in again.
        return null;
      }
    },
    save: (value: string | null): void => {
      try {
        if (value !== null && safeStorage.isEncryptionAvailable()) {
          NodeFS.writeFileSync(path, safeStorage.encryptString(value), { mode: 0o600 });
          return;
        }
        NodeFS.rmSync(path, { force: true });
        if (value !== null) {
          console.warn(
            "Encryption not available: the Rolarium session lasts until the app closes.",
          );
        }
      } catch (error) {
        console.error("Rolarium session not saved:", error);
      }
    },
  };
}
