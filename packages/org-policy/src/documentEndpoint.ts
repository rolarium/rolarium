// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-fetch -- Between Electron's main process and T3 Code's server, outside Effect.
import * as NodeCrypto from "node:crypto";
import * as NodeHttp from "node:http";
import type * as NodeNet from "node:net";

import { type ConversationAnswer, type ConversationCall, NO_ANSWER } from "./conversationCall.ts";
import { BLOCKED, type DocumentAnswer, type DocumentCheck, readAnswer } from "./documentCheck.ts";

const MAX_BODY = 4_096;
/** A draft can be long. */
const MAX_CONVERSATION_BODY = 1024 * 1024;
const CONVERSATION = "/conversation";
const CONVERSATION_TIMEOUT_MS = 20_000;
/** A little longer than the desktop app waits for the company server. */
const TIMEOUT_MS = 4_000;

/**
 * Lets the agents' server, a child process, ask the desktop app, which has the company session. It
 * listens on this computer only, at an address nobody can guess. An agent that found it could ask
 * for decisions, and for the documents of its person's projects while claiming to be another agent:
 * the audit would still have the person, the document and that claim.
 */
export async function startDocumentEndpoint(
  check: (document: DocumentCheck) => Promise<DocumentAnswer>,
  callConversation: (call: ConversationCall) => Promise<ConversationAnswer>,
): Promise<{ readonly url: string; readonly close: () => void }> {
  const path = `/${NodeCrypto.randomBytes(32).toString("base64url")}`;
  const server = NodeHttp.createServer(async (request, response) => {
    const isConversation = request.url === path + CONVERSATION;
    if (request.method !== "POST" || (request.url !== path && !isConversation)) {
      response.writeHead(404).end();
      return;
    }
    try {
      const limit = isConversation ? MAX_CONVERSATION_BODY : MAX_BODY;
      const chunks: Array<Buffer> = [];
      let size = 0;
      for await (const chunk of request as AsyncIterable<Buffer>) {
        size += chunk.length;
        if (size > limit) throw new Error("Request too large");
        chunks.push(chunk);
      }
      const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const answer = isConversation
        ? await callConversation(body as ConversationCall)
        : await check(body as DocumentCheck);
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

/** Every fault is the same as no answer. */
export async function askConversationEndpoint(
  url: string,
  call: ConversationCall,
): Promise<ConversationAnswer> {
  try {
    const response = await fetch(url + CONVERSATION, {
      method: "POST",
      body: JSON.stringify(call),
      redirect: "error",
      signal: AbortSignal.timeout(CONVERSATION_TIMEOUT_MS),
    });
    return response.ok ? ((await response.json()) as ConversationAnswer) : NO_ANSWER;
  } catch {
    return NO_ANSWER;
  }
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
