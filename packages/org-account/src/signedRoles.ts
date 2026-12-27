import * as NodeCrypto from "node:crypto";

import type { AccountUser } from "@rolarium/client/account";

const TYPE = "rolegate-roles+jwt";

export interface VerifiedRoles {
  readonly user: AccountUser;
  readonly expiresAt: number;
  /** Only when the server says so: otherwise the chat goes through its gateway. */
  readonly ownClaudeLogin: boolean;
}

/**
 * Reads the roles only when `server` signed them with `key`, the one it gave at sign-in. Anything
 * else, such as a copy changed on this computer, gives null.
 */
export function verifyRoles(signed: string, key: string, server: string): VerifiedRoles | null {
  try {
    const [header, payload, signature, ...rest] = signed.split(".");
    if (!header || !payload || !signature || rest.length > 0) return null;
    const publicKey = NodeCrypto.createPublicKey({
      key: Buffer.from(key, "base64url"),
      format: "der",
      type: "spki",
    });
    if (publicKey.asymmetricKeyType !== "ed25519") return null;
    const content = Buffer.from(`${header}.${payload}`);
    if (!NodeCrypto.verify(null, content, publicKey, Buffer.from(signature, "base64url"))) {
      return null;
    }
    const value = decode(payload);
    if (decode(header).typ !== TYPE || value.server !== server) return null;
    const user = parseUser(value.user, value.roles);
    return user && typeof value.expiresAt === "number"
      ? { user, expiresAt: value.expiresAt, ownClaudeLogin: value.claudeAccess === "own-login" }
      : null;
  } catch {
    return null;
  }
}

function decode(part: string): Record<string, unknown> {
  const value: unknown = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
  if (!isRecord(value)) throw new Error("Invalid content");
  return value;
}

function parseUser(user: unknown, roles: unknown): AccountUser | null {
  if (!isRecord(user) || !Array.isArray(roles)) return null;
  const text = (field: unknown) => (typeof field === "string" ? field : null);
  return {
    name: text(user.name),
    email: text(user.email),
    roles: roles.flatMap((role: unknown) =>
      isRecord(role) &&
      typeof role.id === "string" &&
      typeof role.name === "string" &&
      typeof role.version === "number"
        ? [
            {
              id: role.id,
              name: role.name,
              version: role.version,
              config: role.config,
              models: role.models,
            },
          ]
        : [],
    ),
  };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
