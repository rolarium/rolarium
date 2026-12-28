// oxlint-disable effecttsgo/global-date, effecttsgo/global-timers, effecttsgo/global-fetch -- Plain TypeScript inside T3 Code's server, which calls it from a single route.
import type { AccountAnswer, AccountRequest, WorkflowAnswer } from "@rolarium/client/account";
import { isDesktopLimited, setActiveAccount } from "@rolarium/policy/file";
import { configuredServerUrl } from "@rolarium/policy/server-url";
import type { RoleLimits } from "@rolarium/policy";

import { CompanyAccount } from "./CompanyAccount.ts";
import { startRelays } from "./relay.ts";
import { readServerUrl } from "./serverUrl.ts";

/** How long an admin's change can take to reach the agents. */
const REFRESH_INTERVAL_MS = 60_000;
/** An open page asks again, but not at every request. */
const PAGE_REFRESH_MS = 10_000;
const LOOPBACK = new Set(["127.0.0.1", "[::1]", "localhost"]);

/**
 * The company account when T3 Code runs in a browser. It lives in T3 Code's server, next to the
 * agents, and every page connected to that server shares it: the page only shows it.
 *
 * The session is kept in memory only. Here there is no system keychain, and an agent runs as the
 * same user, so it could read a file.
 */
export class EngineAccount {
  readonly #account: CompanyAccount;
  #loginUrl = Promise.withResolvers<string>();
  #refreshedAt = 0;

  constructor(serverUrl: URL) {
    let limits = (): RoleLimits | null => null;
    let relay: Awaited<ReturnType<typeof startRelays>> | undefined;
    this.#account = new CompanyAccount({
      serverUrl,
      fetch: (url, init) => fetch(url, init),
      openExternal: async (url) => this.#loginUrl.resolve(url),
      load: () => null,
      save: () => {},
      onChange: () => {},
      onLimits: (role, expiresAt) => {
        limits = () => (expiresAt > Date.now() ? role : null);
      },
      relay: (gateway) => relay?.(gateway),
      now: Date.now,
    });
    // Long before anyone can finish signing in.
    void startRelays(this.#account.forward).then((started) => (relay = started));
    setActiveAccount({
      limits: () => limits(),
      checkDocument: (document) => this.#account.checkDocument(document),
      callConversation: (call) => this.#account.callConversation(call),
    });
    setInterval(() => this.#refresh(), REFRESH_INTERVAL_MS).unref();
  }

  read(): AccountAnswer {
    if (Date.now() - this.#refreshedAt > PAGE_REFRESH_MS) this.#refresh();
    return { state: this.#account.state };
  }

  /** `origin` is the address of the page that asks, already checked by T3 Code. */
  async run(request: unknown, origin: string | undefined): Promise<AccountAnswer | null> {
    if (!isRequest(request)) return null;
    switch (request.action) {
      case "sign-in":
        return this.#signIn(origin);
      case "cancel-sign-in":
        this.#account.cancelSignIn();
        break;
      case "sign-out":
        await this.#account.signOut();
        break;
      case "set-role":
        this.#account.setActiveRole(request.role);
        break;
    }
    return { state: this.#account.state };
  }

  callWorkflows(call: unknown): Promise<WorkflowAnswer | null> {
    return this.#account.callWorkflows(call);
  }

  async #signIn(origin: string | undefined): Promise<AccountAnswer> {
    // The company server sends the browser back to this computer, and nowhere else.
    if (!origin || !URL.canParse(origin) || !LOOPBACK.has(new URL(origin).hostname)) {
      return {
        state: {
          status: "signed-out",
          message:
            "Open this page on the computer where Rolarium is running, at its localhost address, and sign in from there.",
        },
      };
    }
    const login = Promise.withResolvers<string>();
    this.#loginUrl = login;
    const done = this.#account.signIn(new URL("/", origin).href);
    const url = await Promise.race([login.promise, done.then(() => undefined)]);
    return { state: this.#account.state, ...(url !== undefined && { url }) };
  }

  #refresh(): void {
    this.#refreshedAt = Date.now();
    void this.#account.refresh();
  }
}

/** Null without a company server, or when the desktop app that started this server has the account. */
export function startEngineAccount(
  environment: NodeJS.ProcessEnv = process.env,
): EngineAccount | null {
  if (isDesktopLimited(environment)) return null;
  const serverUrl = readServerUrl(configuredServerUrl(environment));
  return serverUrl && new EngineAccount(serverUrl);
}

function isRequest(value: unknown): value is AccountRequest {
  if (typeof value !== "object" || value === null || !("action" in value)) return false;
  const { action } = value;
  if (action === "set-role") return "role" in value && typeof value.role === "string";
  return action === "sign-in" || action === "cancel-sign-in" || action === "sign-out";
}
