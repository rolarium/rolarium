// oxlint-disable effecttsgo/global-timers, effecttsgo/global-fetch -- Our own route, outside T3 Code's API and its Effect runtime.
import {
  ACCOUNT_PATH,
  type AccountAnswer,
  type AccountBridge,
  type AccountRequest,
  type AccountState,
  type WorkflowAnswer,
  WORKFLOWS_PATH,
} from "./accountContract";

const POLL_MS = 20_000;
/** While a login ends, or T3 Code's server starts. */
const FAST_POLL_MS = 1_000;

/** `unpaired`: T3 Code has not let this browser in yet, or only as a guest. */
export type WebAccountState = AccountState | { readonly status: "unpaired" };

export interface WebAccount extends Omit<AccountBridge, "getState" | "onChange"> {
  /** Asks again now. */
  readonly refresh: () => void;
}

/** The company account in a browser: T3 Code's server holds it, this page asks for it. */
export function startWebAccount(onChange: (state: WebAccountState) => void): WebAccount {
  let last: WebAccountState | undefined;
  /** An answer to an older question must not undo a newer one. */
  let latest = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const show = (state: WebAccountState) => {
    if (JSON.stringify(state) === JSON.stringify(last)) return;
    last = state;
    onChange(state);
  };

  const ask = async (request?: AccountRequest): Promise<AccountAnswer | undefined> => {
    const question = ++latest;
    clearTimeout(timer);
    let result: { readonly state: WebAccountState; readonly url?: string } | undefined;
    try {
      result = await send(request);
    } catch {
      // No answer: what is on screen stays, and the next question may find the server again.
    }
    if (question !== latest) return undefined;
    if (result) show(result.state);
    const status = last?.status;
    if (status !== "disabled" && status !== "unpaired") {
      const fast = status === undefined || status === "signing-in";
      timer = setTimeout(() => void ask(), fast ? FAST_POLL_MS : POLL_MS);
    }
    return result?.state.status === "unpaired" ? undefined : (result as AccountAnswer | undefined);
  };

  void ask();
  // Browsers slow the timers of a hidden page down.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && last?.status !== "disabled") void ask();
  });

  return {
    refresh: () => void ask(),
    signIn: async () => {
      const url = (await ask({ action: "sign-in" }))?.url;
      if (url !== undefined) window.location.assign(url);
    },
    cancelSignIn: async () => void (await ask({ action: "cancel-sign-in" })),
    signOut: async () => void (await ask({ action: "sign-out" })),
    setActiveRole: async (role) => void (await ask({ action: "set-role", role })),
    callWorkflows: async (call) => {
      const response = await fetch(WORKFLOWS_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(call),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return (await response.json()) as WorkflowAnswer;
    },
  };
}

async function send(request: AccountRequest | undefined) {
  const response = await fetch(ACCOUNT_PATH, {
    cache: "no-store",
    ...(request && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    }),
  });
  if (response.status === 401) return { state: { status: "unpaired" } as const };
  // Served without T3 Code's server, or by one without our route.
  const isJson = response.headers.get("content-type")?.includes("json");
  if (response.status === 404 || (response.ok && !isJson)) {
    return { state: { status: "disabled" } as const };
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as AccountAnswer;
}
