// oxlint-disable effecttsgo/node-builtin-import -- Runs outside T3 Code's Effect runtime.
import * as NodeCrypto from "node:crypto";
import * as NodeHttp from "node:http";
import type * as NodeNet from "node:net";

const DONE_PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Signed in</title>
<body style="font-family:system-ui;padding:3rem"><h1>Signed in</h1><p>You can close this page and go back to the app.</p></body></html>`;

export interface LoopbackCode {
  readonly code: string;
  readonly verifier: string;
}

/**
 * Signs in through the user's own browser (RFC 8252). The company server sends the browser back to
 * a port that only this computer can reach; PKCE makes the code useless to any other program.
 */
export async function requestLoginCode(
  serverUrl: URL,
  openExternal: (url: string) => Promise<unknown>,
  signal: AbortSignal,
  {
    returnTo,
    askAgain = false,
  }: { readonly returnTo?: string | undefined; readonly askAgain?: boolean } = {},
): Promise<LoopbackCode> {
  const state = NodeCrypto.randomBytes(32).toString("base64url");
  const verifier = NodeCrypto.randomBytes(32).toString("base64url");
  const received = Promise.withResolvers<string>();
  // Nobody waits for it yet if opening the browser fails first.
  received.promise.catch(() => {});

  const server = NodeHttp.createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const code = url.searchParams.get("code");
    // Any page can call this port, so an answer without our state is ignored.
    if (url.pathname !== "/callback" || !code || url.searchParams.get("state") !== state) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(returnTo === undefined ? 200 : 303, {
      ...(returnTo !== undefined && { Location: returnTo }),
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      Connection: "close",
    });
    response.end(DONE_PAGE, () => received.resolve(code));
  });
  const abort = () => received.reject(signal.reason);
  signal.addEventListener("abort", abort, { once: true });
  try {
    signal.throwIfAborted();
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const url = new URL("/auth/login", serverUrl);
    url.search = new URLSearchParams({
      client: "desktop",
      port: String((server.address() as NodeNet.AddressInfo).port),
      state,
      code_challenge: NodeCrypto.createHash("sha256").update(verifier).digest("base64url"),
      ...(askAgain && { prompt: "login" }),
    }).toString();
    await openExternal(url.href);
    return { code: await received.promise, verifier };
  } finally {
    signal.removeEventListener("abort", abort);
    server.close();
    server.closeIdleConnections();
  }
}
