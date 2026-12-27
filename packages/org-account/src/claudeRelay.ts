// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- Runs next to the company session, outside T3 Code's Effect runtime.
import * as NodeCrypto from "node:crypto";
import * as NodeHttp from "node:http";
import type * as NodeNet from "node:net";
import * as NodeStream from "node:stream";
import * as NodeStreamPromises from "node:stream/promises";
import type * as NodeStreamWeb from "node:stream/web";

import type { ClaudeRelay } from "@rolegate/policy/claude-access";

/** What the company's gateway accepts. */
const MAX_BODY = 32 * 1024 * 1024;
const PATHS = new Set(["/v1/messages", "/v1/messages/count_tokens"]);
const REQUEST_HEADERS = [
  "accept",
  "anthropic-beta",
  "anthropic-version",
  "content-type",
  "user-agent",
];
const RESPONSE_HEADERS = ["content-type", "request-id", "retry-after", "x-should-retry"];

/** Sends a request to the company's gateway as the signed-in person; null when nobody is. */
export type ForwardToClaude = (
  path: string,
  init: {
    readonly headers: Headers;
    readonly body: Uint8Array<ArrayBuffer>;
    readonly signal: AbortSignal;
  },
) => Promise<Response | null>;

/**
 * Where Claude Code sends its requests on this computer. The relay adds the company session, so
 * that Claude Code and the commands it runs never see it. It listens on this computer only, and
 * answers only who has its key.
 */
export async function startClaudeRelay(
  forward: ForwardToClaude,
): Promise<ClaudeRelay & { readonly close: () => void }> {
  const key = NodeCrypto.randomBytes(32).toString("base64url");
  const server = NodeHttp.createServer((request, response) => {
    void relay(request, response, key, forward).catch((error: unknown) => {
      if (response.destroyed) return;
      console.error("Claude request failed:", error);
      if (response.headersSent) response.destroy();
      else refuse(response, 502, "api_error", "The company server is not responding.");
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  server.unref();
  const { port } = server.address() as NodeNet.AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    key,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}

async function relay(
  request: NodeHttp.IncomingMessage,
  response: NodeHttp.ServerResponse,
  key: string,
  forward: ForwardToClaude,
): Promise<void> {
  const path = request.url ?? "";
  if (request.headers.authorization !== `Bearer ${key}`) {
    refuse(
      response,
      403,
      "permission_error",
      "Claude Code is not using the company's access. Remove ANTHROPIC_AUTH_TOKEN and apiKeyHelper from your Claude Code settings.",
    );
    return;
  }
  if (request.method !== "POST" || !PATHS.has(path.split("?")[0]!)) {
    refuse(response, 404, "not_found_error", "Not available through the company server.");
    return;
  }
  const chunks: Array<Buffer> = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY) {
      refuse(response, 413, "request_too_large", "The request is too large.");
      return;
    }
    chunks.push(chunk);
  }
  const headers = new Headers();
  for (const name of REQUEST_HEADERS) {
    const value = request.headers[name];
    if (typeof value === "string") headers.set(name, value);
  }
  // When the person stops the answer, the gateway and Claude stop too.
  const stopped = new AbortController();
  response.once("close", () => stopped.abort());
  const body = new Uint8Array(Buffer.concat(chunks));
  const answer = await forward(path, { headers, body, signal: stopped.signal });
  if (!answer) {
    refuse(
      response,
      403,
      "permission_error",
      "Sign in to Rolegate and choose a role to use Claude.",
    );
    return;
  }
  const answerHeaders: Record<string, string> = {};
  for (const name of RESPONSE_HEADERS) {
    const value = answer.headers.get(name);
    if (value) answerHeaders[name] = value;
  }
  response.writeHead(answer.status, answerHeaders);
  if (!answer.body) {
    response.end();
    return;
  }
  await NodeStreamPromises.pipeline(
    NodeStream.Readable.fromWeb(answer.body as NodeStreamWeb.ReadableStream),
    response,
  );
}

/** In the form of the Claude API, so that Claude Code shows the message. */
function refuse(
  response: NodeHttp.ServerResponse,
  status: number,
  type: string,
  message: string,
): void {
  response
    .writeHead(status, { "content-type": "application/json" })
    .end(JSON.stringify({ type: "error", error: { type, message } }));
}
