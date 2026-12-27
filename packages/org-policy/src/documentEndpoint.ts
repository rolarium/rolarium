// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-fetch -- Between Electron's main process and T3 Code's server, outside Effect.
import * as NodeCrypto from "node:crypto";
import * as NodeHttp from "node:http";
import type * as NodeNet from "node:net";

import { BLOCKED, type DocumentAnswer, type DocumentCheck, readAnswer } from "./documentCheck.ts";

const MAX_BODY = 4_096;
/** A little longer than the desktop app waits for the company server. */
const TIMEOUT_MS = 4_000;

/**
 * Lets the agents' server, a child process, ask the desktop app, which has the company session. It
 * listens on this computer only, at an address nobody can guess. An agent that found it could only
 * ask for decisions.
 */
export async function startDocumentEndpoint(
  check: (document: DocumentCheck) => Promise<DocumentAnswer>,
): Promise<{ readonly url: string; readonly close: () => void }> {
  const path = `/${NodeCrypto.randomBytes(32).toString("base64url")}`;
  const server = NodeHttp.createServer(async (request, response) => {
    if (request.method !== "POST" || request.url !== path) {
      response.writeHead(404).end();
      return;
    }
    try {
      let body = "";
      for await (const chunk of request) {
        body += String(chunk);
        if (body.length > MAX_BODY) throw new Error("Richiesta troppo grande");
      }
      const answer = await check(JSON.parse(body) as DocumentCheck);
      response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(answer));
    } catch {
      response.writeHead(400).end();
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  server.unref();
  const { port } = server.address() as NodeNet.AddressInfo;
  return { url: `http://127.0.0.1:${port}${path}`, close: () => server.close() };
}

/** Anything but the desktop app's own answer blocks. */
export async function askDocumentEndpoint(
  url: string,
  document: DocumentCheck,
): Promise<DocumentAnswer> {
  try {
    const response = await fetch(url, {
      method: "POST",
      body: JSON.stringify(document),
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return BLOCKED;
    const answer: unknown = await response.json();
    const answered = typeof answer === "object" && answer !== null && "answered" in answer;
    return answered && answer.answered === true ? readAnswer(answer) : BLOCKED;
  } catch {
    return BLOCKED;
  }
}
