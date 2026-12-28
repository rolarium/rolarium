// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-date -- Shared by Electron's main process, outside Effect, and by T3 Code's server.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";

import { type ConversationAnswer, type ConversationCall, NO_ANSWER } from "./conversationCall.ts";
import { BLOCKED, type DocumentAnswer, type DocumentCheck } from "./documentCheck.ts";
import { askConversationEndpoint, askDocumentEndpoint } from "./documentEndpoint.ts";
import type { RoleLimits } from "./roleLimits.ts";
import { configuredServerUrl } from "./serverUrl.ts";

const FILE_VARIABLE = "ROLARIUM_LIMITS_FILE";
const KEY_VARIABLE = "ROLARIUM_LIMITS_KEY";

interface Content {
  /** Grows at every write: an older file, put back, is refused. */
  readonly sequence: number;
  readonly expiresAt: number;
  /** Null while no agent may start. */
  readonly role: RoleLimits | null;
  /** Where to ask about documents and workflow steps. Signed with the rest, so an agent cannot answer in its place. */
  readonly documents?: string | undefined;
}

/**
 * Tells the agents' server, a child process, the limits of the active role. An agent can write to
 * the same folder, so the file is signed with a key that exists only in this process.
 */
export class LimitsWriter {
  readonly #environment: NodeJS.ProcessEnv;
  readonly #privateKey: NodeCrypto.KeyObject;
  #path: string | undefined;
  #sequence = 0;
  /** Set it before `open`: without it, every document is blocked. */
  documents: string | undefined;

  /** From here on, a server started with `environment` runs no agent until `open` and `write`. */
  constructor(environment: NodeJS.ProcessEnv = process.env) {
    const { privateKey, publicKey } = NodeCrypto.generateKeyPairSync("ed25519");
    this.#privateKey = privateKey;
    this.#environment = environment;
    delete environment[FILE_VARIABLE];
    environment[KEY_VARIABLE] = publicKey
      .export({ format: "der", type: "spki" })
      .toString("base64url");
  }

  open(path: string): void {
    this.#path = path;
    this.#environment[FILE_VARIABLE] = path;
    this.write(null);
  }

  /** Throws when it cannot write; no agent starts then, rather than under the previous limits. */
  write(role: RoleLimits | null, expiresAt = 0): void {
    if (this.#path === undefined) throw new Error("Limits file not open");
    this.#sequence += 1;
    const content = JSON.stringify({
      sequence: this.#sequence,
      expiresAt,
      role,
      documents: this.documents,
    } satisfies Content);
    const signature = NodeCrypto.sign(null, Buffer.from(content), this.#privateKey);
    // Renaming replaces the file in one step, so a reader never finds half of it.
    const temporary = `${this.#path}.new`;
    try {
      NodeFS.writeFileSync(temporary, `${signature.toString("base64url")}\n${content}`, {
        mode: 0o600,
      });
      NodeFS.renameSync(temporary, this.#path);
    } catch (error) {
      NodeFS.rmSync(this.#path, { force: true });
      throw error;
    }
  }
}

/**
 * The limits to apply now: undefined without a company server, null when no agent may start. A
 * file that is missing, changed, expired or replaced with an older one gives null.
 */
export function createLimitsReader(environment: NodeJS.ProcessEnv = process.env) {
  const read = createReader(environment);
  return (): RoleLimits | null | undefined => {
    const content = read();
    return content && content.role;
  };
}

function createReader(environment: NodeJS.ProcessEnv) {
  let lastSequence = 0;
  return (): Content | null | undefined => {
    const path = environment[FILE_VARIABLE];
    const key = environment[KEY_VARIABLE];
    // With a company server but no desktop app, nothing starts until an account takes over.
    if (!path && !key) return configuredServerUrl(environment) ? null : undefined;
    if (!path || !key) return null;
    try {
      const [signature = "", content = ""] = NodeFS.readFileSync(toLocalPath(path), "utf8").split(
        "\n",
      );
      const publicKey = NodeCrypto.createPublicKey({
        key: Buffer.from(key, "base64url"),
        format: "der",
        type: "spki",
      });
      const signed = Buffer.from(signature, "base64url");
      if (!NodeCrypto.verify(null, Buffer.from(content), publicKey, signed)) return null;
      const parsed = JSON.parse(content) as Content;
      if (parsed.sequence < lastSequence) return null;
      lastSequence = parsed.sequence;
      return parsed.expiresAt > Date.now() ? parsed : null;
    } catch {
      return null;
    }
  };
}

let readActive = createLimitsReader();

/** The limits of the active role, as `createLimitsReader` describes them. */
export const activeRoleLimits = () => readActive();

const readDesktop = createReader(process.env);
let askAboutDocument = async (document: DocumentCheck): Promise<DocumentAnswer> => {
  const endpoint = readDesktop()?.documents;
  return endpoint === undefined ? BLOCKED : askDocumentEndpoint(endpoint, document);
};

let askAboutConversation = async (call: ConversationCall): Promise<ConversationAnswer> => {
  const endpoint = readDesktop()?.documents;
  return endpoint === undefined ? NO_ANSWER : askConversationEndpoint(endpoint, call);
};

/** Asks the company server what a conversation about a workflow step needs. */
export const callConversation = (call: ConversationCall) => askAboutConversation(call);

/** Asks the company server about a document. Whatever goes wrong, the answer is to block it. */
export const checkDocument = (document: DocumentCheck) => askAboutDocument(document);

/** Without the desktop app, T3 Code's server holds the account itself and needs no file. */
export function setActiveAccount(account: {
  readonly limits: () => RoleLimits | null;
  readonly checkDocument: typeof checkDocument;
  readonly callConversation: typeof callConversation;
}): void {
  readActive = account.limits;
  askAboutDocument = account.checkDocument;
  askAboutConversation = account.callConversation;
}

/** Whether a desktop app started this process and sends it the limits. */
export const isDesktopLimited = (environment: NodeJS.ProcessEnv): boolean =>
  Boolean(environment[KEY_VARIABLE]);

/** Inside WSL, where Windows drives are mounted under `/mnt`. */
function toLocalPath(path: string): string {
  const drive = /^([A-Za-z]):[\\/](.*)$/s.exec(path);
  // oxlint-disable-next-line t3code/no-global-process-runtime -- See the top of the file.
  if (process.platform === "win32" || !drive) return path;
  return `/mnt/${drive[1]!.toLowerCase()}/${drive[2]!.replaceAll("\\", "/")}`;
}
