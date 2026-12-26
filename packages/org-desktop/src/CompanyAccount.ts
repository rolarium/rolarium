// oxlint-disable effecttsgo/global-console -- Runs in Electron's main process, outside T3 Code's Effect runtime.
import type { AccountState, AccountUser } from "@rolegate/client/account";

import { requestLoginCode } from "./loopbackLogin.ts";

const REQUEST_TIMEOUT_MS = 10_000;
/** As long as the server keeps a login open. */
const LOGIN_TIMEOUT_MS = 10 * 60_000;

export interface AccountHost {
  readonly serverUrl: URL;
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  readonly openExternal: (url: string) => Promise<unknown>;
  /** Encrypted storage. `load` returns null when there is nothing readable. */
  readonly load: () => string | null;
  readonly save: (value: string | null) => void;
  readonly onChange: (state: AccountState) => void;
  readonly now: () => number;
}

interface Session {
  /** The token is only ever sent to the server that issued it. */
  readonly server: string;
  readonly token: string;
  readonly expiresAt: number;
  readonly user: AccountUser;
}

export class CompanyAccount {
  readonly #host: AccountHost;
  #session: Session | null;
  #login: AbortController | null = null;
  #state: AccountState = { status: "signed-out" };

  constructor(host: AccountHost) {
    this.#host = host;
    this.#session = parseSession(host.load(), host.serverUrl.origin);
    if (this.#session && this.#session.expiresAt > host.now()) {
      this.#state = { status: "signed-in", user: this.#session.user, offline: false };
    } else {
      this.#session = null;
    }
  }

  get state(): AccountState {
    return this.#state;
  }

  /** Resolves to true once signed in. A new attempt replaces the one in progress. */
  async signIn(): Promise<boolean> {
    this.#login?.abort();
    const login = new AbortController();
    this.#login = login;
    this.#setState({ status: "signing-in" });
    const timeout = AbortSignal.timeout(LOGIN_TIMEOUT_MS);
    const signal = AbortSignal.any([login.signal, timeout]);
    try {
      const { code, verifier } = await requestLoginCode(
        this.#host.serverUrl,
        this.#host.openExternal,
        signal,
      );
      const issued = await this.#request("/auth/desktop/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, code_verifier: verifier }),
      });
      const { access_token: token, expires_in: seconds } = await readJson(issued);
      if (typeof token !== "string" || typeof seconds !== "number") throw new Error("token");
      const user = parseUser(await readJson(await this.#request("/api/me", {}, token)));
      if (!user) throw new Error("user");
      if (this.#login !== login) {
        void this.#revoke(token);
        return false;
      }
      this.#login = null;
      const expiresAt = this.#host.now() + seconds * 1_000;
      this.#keep({ server: this.#host.serverUrl.origin, token, expiresAt, user });
      return true;
    } catch (error) {
      if (this.#login !== login) return false;
      this.#login = null;
      console.error("Accesso a Rolegate non riuscito:", error);
      this.#setState({
        status: "signed-out",
        message: timeout.aborted ? "Accesso scaduto. Riprova." : "Accesso non riuscito. Riprova.",
      });
      return false;
    }
  }

  cancelSignIn(): void {
    if (!this.#login) return;
    this.#login.abort();
    this.#login = null;
    this.#setState({ status: "signed-out" });
  }

  async signOut(): Promise<void> {
    this.cancelSignIn();
    const token = this.#session?.token;
    this.#forget();
    if (token) await this.#revoke(token);
  }

  /** Asks the server for the current roles, so that a change by an admin reaches an open app. */
  async refresh(): Promise<void> {
    const session = this.#session;
    if (!session) return;
    if (session.expiresAt <= this.#host.now()) {
      this.#forget("La sessione è scaduta. Accedi di nuovo.");
      return;
    }
    let response: Response;
    let user: AccountUser | null = null;
    try {
      response = await this.#request("/api/me", {}, session.token);
      if (response.ok) user = parseUser(await response.json());
    } catch {
      if (this.#session === session) this.#showOffline(session);
      return;
    }
    // The user signed out, or in again, while the server was answering.
    if (this.#session !== session) return;
    if (response.status === 401) this.#forget("La sessione non è più valida. Accedi di nuovo.");
    else if (user) this.#keep({ ...session, user });
    else this.#showOffline(session);
  }

  #showOffline(session: Session): void {
    this.#setState({ status: "signed-in", user: session.user, offline: true });
  }

  #keep(session: Session): void {
    const next = JSON.stringify(session);
    if (next !== JSON.stringify(this.#session)) this.#host.save(next);
    this.#session = session;
    this.#setState({ status: "signed-in", user: session.user, offline: false });
  }

  #forget(message?: string): void {
    this.#session = null;
    this.#host.save(null);
    this.#setState({ status: "signed-out", ...(message && { message }) });
  }

  #setState(state: AccountState): void {
    if (JSON.stringify(state) === JSON.stringify(this.#state)) return;
    this.#state = state;
    this.#host.onChange(state);
  }

  /** Best effort: offline, the session ends on the server when it expires. */
  async #revoke(token: string): Promise<void> {
    await this.#request("/api/logout", { method: "POST" }, token).catch(() => undefined);
  }

  #request(path: string, init: RequestInit, token?: string): Promise<Response> {
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return this.#host.fetch(new URL(path, this.#host.serverUrl).href, {
      ...init,
      headers,
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  }
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const value: unknown = await response.json();
  if (!isRecord(value)) throw new Error("Risposta non valida");
  return value;
}

function parseSession(stored: string | null, server: string): Session | null {
  if (stored === null) return null;
  try {
    const value: unknown = JSON.parse(stored);
    if (!isRecord(value) || value.server !== server) return null;
    const { token, expiresAt } = value;
    const user = parseUser(value.user);
    if (typeof token !== "string" || typeof expiresAt !== "number" || !user) return null;
    return { server, token, expiresAt, user };
  } catch {
    return null;
  }
}

function parseUser(value: unknown): AccountUser | null {
  if (!isRecord(value) || !Array.isArray(value.roles)) return null;
  const roles = value.roles.flatMap((role: unknown) =>
    isRecord(role) && typeof role.id === "string" && typeof role.name === "string"
      ? [{ id: role.id, name: role.name }]
      : [],
  );
  const text = (field: unknown) => (typeof field === "string" ? field : null);
  return { name: text(value.name), email: text(value.email), roles };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
