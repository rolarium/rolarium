// oxlint-disable effecttsgo/global-console -- Runs outside T3 Code's Effect runtime.
import type { AccountState, WorkflowAnswer } from "@rolarium/client/account";

import { readRoleLimits, type RoleLimits } from "@rolarium/policy";
import type { Relay } from "@rolarium/policy/claude-access";
import {
  type ConversationAnswer,
  type ConversationCall,
  NO_ANSWER,
} from "@rolarium/policy/conversation";
import {
  BLOCKED,
  type DocumentAnswer,
  type DocumentCheck,
  readAnswer,
} from "@rolarium/policy/documents";

import { requestLoginCode } from "./loopbackLogin.ts";
import type { Forward, Gateway } from "./relay.ts";
import { isRecord, type VerifiedRoles, verifyRoles } from "./signedRoles.ts";
import { conversationRequest, readWorkflowCall, type WorkflowRequest } from "./workflowCall.ts";

const ROLES_PATH = "/api/me/signed-roles";
const REQUEST_TIMEOUT_MS = 10_000;
/** Someone is waiting to send a message, and Copilot lets a slow hook through. */
const CHECK_TIMEOUT_MS = 3_000;
/** Agents read the same files again and again. A new rule reaches them within this time. */
const ALLOWED_FOR_MS = 60_000;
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
  /** Tells the agents what they may do; null while they may not start. */
  readonly onLimits: (limits: RoleLimits | null, expiresAt: number) => void;
  /** Where agents reach `forward`; undefined when that could not start. */
  readonly relay: (gateway: Gateway) => Relay | undefined;
  readonly now: () => number;
}

interface StoredSession {
  /** The token is only ever sent to the server that issued it. */
  readonly server: string;
  readonly token: string;
  /** The server's public key, received at sign-in: later answers cannot replace it. */
  readonly rolesKey: string;
  /** User, roles and expiry, as the server signed them. */
  readonly signed: string;
}

interface Session extends StoredSession {
  readonly verified: VerifiedRoles;
}

export class CompanyAccount {
  readonly #host: AccountHost;
  #session: Session | null;
  #login: AbortController | null = null;
  #state: AccountState = { status: "signed-out" };
  #activeRoleId: string | null = null;
  /** Documents allowed a moment ago, for this session, with the time each answer ends. */
  #allowed = new Map<string, number>();

  /** After a sign-out the sign-in service must ask who it is, or it brings the same person back. */
  #askAgain = false;

  constructor(host: AccountHost) {
    this.#host = host;
    this.#session = parseSession(host.load(), host.serverUrl.origin);
    if (this.#session && this.#session.verified.expiresAt > host.now()) {
      this.#state = this.#signedIn(this.#session);
    } else {
      this.#session = null;
    }
  }

  get state(): AccountState {
    return this.#state;
  }

  /** The window chooses which of the assigned roles is active. */
  setActiveRole(id: string | null): void {
    this.#activeRoleId = id;
    this.#sendLimits();
    if (this.#session && this.#state.status === "signed-in") {
      this.#setState(this.#signedIn(this.#session, this.#state.offline));
    }
  }

  /**
   * Resolves to true once signed in. A new attempt replaces the one in progress. The browser ends
   * on `returnTo`, or on a page that says to go back to the app.
   */
  async signIn(returnTo?: string): Promise<boolean> {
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
        { returnTo, askAgain: this.#askAgain },
      );
      const issued = await this.#request("/auth/desktop/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, code_verifier: verifier }),
      });
      const { access_token: token, roles_key: rolesKey } = await readJson(issued);
      if (typeof token !== "string" || typeof rolesKey !== "string") throw new Error("token");
      const { signed } = await readJson(await this.#request(ROLES_PATH, {}, token));
      const session = readSession(
        { server: this.#host.serverUrl.origin, token, rolesKey, signed },
        this.#host.serverUrl.origin,
      );
      if (!session) throw new Error("Invalid signature on the roles");
      if (this.#login !== login) {
        void this.#revoke(token);
        return false;
      }
      this.#login = null;
      this.#askAgain = false;
      this.#keep(session);
      return true;
    } catch (error) {
      if (this.#login !== login) return false;
      this.#login = null;
      console.error("Rolarium sign-in failed:", error);
      this.#setState({
        status: "signed-out",
        message: timeout.aborted ? "Sign-in expired. Try again." : "Sign-in failed. Try again.",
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
    this.#askAgain = true;
    this.#forget();
    if (token) await this.#revoke(token);
  }

  /** Asks the server for the current roles, so that a change by an admin reaches an open app. */
  async refresh(): Promise<void> {
    const session = this.#session;
    if (!session) return;
    if (session.verified.expiresAt <= this.#host.now()) {
      this.#forget("Your session has expired. Sign in again.");
      return;
    }
    let response: Response;
    let next: Session | null = null;
    try {
      response = await this.#request(ROLES_PATH, {}, session.token);
      if (response.ok) {
        const { signed } = await readJson(response);
        next = readSession({ ...session, signed }, session.server);
        if (!next) console.error("Roles rejected: the server's signature is not valid.");
      }
    } catch {
      if (this.#session === session) this.#showOffline(session);
      return;
    }
    // The user signed out, or in again, while the server was answering.
    if (this.#session !== session) return;
    if (response.status === 401) this.#forget("Your session is no longer valid. Sign in again.");
    else if (next) this.#keep(next);
    else this.#showOffline(session);
  }

  /**
   * Asks the company server whether a document may go to a provider, as the active role. Every
   * failure blocks: a server that is down, slow or out of date must not let documents out.
   */
  async checkDocument(check: DocumentCheck): Promise<DocumentAnswer> {
    const session = this.#session;
    const role = this.#activeRoleId;
    if (!session || !role) return BLOCKED;
    const now = this.#host.now();
    for (const [key, until] of this.#allowed) if (until <= now) this.#allowed.delete(key);
    const { sha256, destination, kind } = check;
    const key = [role, destination, kind, sha256].join(" ");
    if (this.#allowed.has(key)) return { decision: "allow", answered: true };
    try {
      const response = await this.#request(
        "/api/documents/check",
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Rolarium-Role": role },
          body: JSON.stringify(check),
          signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
        },
        session.token,
      );
      const answer = readAnswer(await readJson(response));
      // The user signed out while the server was answering.
      if (this.#session?.token !== session.token) return BLOCKED;
      if (answer.decision === "allow") this.#allowed.set(key, now + ALLOWED_FOR_MS);
      return answer;
    } catch (error) {
      console.error("Document check failed:", error);
      return BLOCKED;
    }
  }

  /** Asks the company server about workflows. Null when the page asked for something else. */
  async callWorkflows(call: unknown): Promise<WorkflowAnswer | null> {
    const request = readWorkflowCall(call);
    return request && this.#send(request);
  }

  /** For an agent, which works as the active role. */
  async callConversation(call: ConversationCall): Promise<ConversationAnswer> {
    const role = this.#activeRoleId;
    const request = role === null ? null : conversationRequest(role, call);
    return request ? this.#send(request) : NO_ANSWER;
  }

  async #send(request: WorkflowRequest): Promise<WorkflowAnswer> {
    const session = this.#session;
    if (!session) return { status: 401, body: null };
    const { role, method, path, body } = request;
    try {
      const response = await this.#request(
        path,
        {
          method,
          headers: { "X-Rolarium-Role": role, "Content-Type": "application/json" },
          ...(body !== undefined && { body: JSON.stringify(body) }),
        },
        session.token,
      );
      if (response.status === 401) void this.refresh();
      const text = await response.text();
      return { status: response.status, body: text === "" ? null : JSON.parse(text) };
    } catch (error) {
      console.error("Workflow request failed:", error);
      return { status: 0, body: null };
    }
  }

  /** Sends a request of the chat to the company's gateway, as the active role. */
  readonly forward: Forward = async (gateway, path, { headers, body, signal }) => {
    const session = this.#session;
    const role = this.#activeRoleId;
    if (!session || !role) return null;
    const sent = new Headers(headers);
    sent.set("X-Rolarium-Role", role);
    const init = { method: "POST", headers: sent, body, signal };
    const response = await this.#request(`/gateway/${gateway}${path}`, init, session.token);
    if (response.status !== 401) return response;
    // The session has ended. Claude Code would explain a 401 as its own sign-in.
    await response.body?.cancel();
    void this.refresh();
    return null;
  };

  #showOffline(session: Session): void {
    this.#setState(this.#signedIn(session, true));
  }

  #signedIn({ verified: { user } }: Session, offline = false): AccountState {
    const active = user.roles.some(({ id }) => id === this.#activeRoleId);
    const activeRoleId = active ? this.#activeRoleId : null;
    return { status: "signed-in", user, offline, activeRoleId };
  }

  #keep(session: Session): void {
    if (session.signed !== this.#session?.signed || session.token !== this.#session.token) {
      const { server, token, rolesKey, signed } = session;
      this.#host.save(JSON.stringify({ server, token, rolesKey, signed } satisfies StoredSession));
    }
    if (session.token !== this.#session?.token) this.#allowed.clear();
    this.#session = session;
    this.#sendLimits();
    this.#setState(this.#signedIn(session));
  }

  #forget(message?: string): void {
    this.#session = null;
    this.#allowed.clear();
    this.#sendLimits();
    this.#host.save(null);
    this.#setState({ status: "signed-out", ...(message && { message }) });
  }

  #sendLimits(): void {
    const verified = this.#session?.verified;
    const role = verified?.user.roles.find(({ id }) => id === this.#activeRoleId);
    const limits = role ? readRoleLimits(role) : null;
    const claude = verified?.ownClaudeLogin ? "own-login" : this.#host.relay("claude");
    const relay = this.#host.relay("models");
    const models = (verified?.user.roles ?? []).flatMap(
      (each) => readRoleLimits(each)?.models ?? [],
    );
    const openCode = relay && {
      relay,
      models: [...new Map(models.map((model) => [model.id, model])).values()],
    };
    this.#host.onLimits(
      limits && { ...limits, ...(claude && { claude }), ...(openCode && { openCode }) },
      verified?.expiresAt ?? 0,
    );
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
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      ...init,
      headers,
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
    });
  }
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const value: unknown = await response.json();
  if (!isRecord(value)) throw new Error("Invalid response");
  return value;
}

function parseSession(stored: string | null, server: string): Session | null {
  if (stored === null) return null;
  try {
    return readSession(JSON.parse(stored), server);
  } catch {
    return null;
  }
}

/** Null when the session is for another server, damaged, or its roles are not signed by the server. */
function readSession(value: unknown, server: string): Session | null {
  if (!isRecord(value) || value.server !== server) return null;
  const { token, rolesKey, signed } = value;
  if (typeof token !== "string" || typeof rolesKey !== "string" || typeof signed !== "string") {
    return null;
  }
  const verified = verifyRoles(signed, rolesKey, server);
  return verified && { server, token, rolesKey, signed, verified };
}
