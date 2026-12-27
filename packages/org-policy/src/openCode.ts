import type { Relay } from "./claudeAccess.ts";
import type { RoleLimits, RoleModel } from "./roleLimits.ts";

/** The only provider OpenCode has with a company server. */
export const OPENCODE_PROVIDER = "rolarium";

/** What the relay for models reads. OpenCode puts its own `Authorization` over any other. */
export const MODEL_KEY_HEADER = "x-rolarium-key";

/**
 * Our plugin depends on hooks that OpenCode can change, and one that no longer runs gives no error.
 * Add a version after `openCode.live.test.ts` passes with it.
 */
export const OPENCODE_VERSIONS: ReadonlyArray<string> = ["2.6.7"];

/** One OpenCode process serves every conversation, also after the person changes role. */
export interface OpenCodeAccess {
  readonly relay: Relay;
  /** The models of all the person's roles, listed when the process starts. */
  readonly models: ReadonlyArray<RoleModel>;
}

export const modelSlug = (model: RoleModel) => `${OPENCODE_PROVIDER}/${model.id}`;

/** The model with this name in T3 Code, or undefined when the role leaves it out. */
export const roleModel = (role: RoleLimits, slug: string): RoleModel | undefined =>
  role.models.find((model) => modelSlug(model) === slug);

/** What a short text is written with when the model chosen in the settings is not the role's. */
export function writingModel(role: RoleLimits | null | undefined, slug: string): string {
  if (!role) return slug;
  const model = roleModel(role, slug) ?? role.models[0];
  return model === undefined ? slug : modelSlug(model);
}

/** Commit messages, pull requests and review guides carry changed files that no rule has checked. */
const CHECKED_WRITING = new Set([
  "generateThreadTitle",
  "generateBranchName",
  "generateTranscriptionPostProcessing",
]);

/** Why OpenCode may not write this short text with a company server, or undefined. */
export const refuseWriting = (operation: string): string | undefined =>
  CHECKED_WRITING.has(operation)
    ? undefined
    : "Company rules do not let these models receive file changes for a short text. Write it yourself or choose Claude for text generation in Settings.";

/** Why this version may not run with a company server, or undefined. */
export const refuseVersion = (version: string): string | undefined =>
  OPENCODE_VERSIONS.includes(version)
    ? undefined
    : `The company rules are verified only with OpenCode ${OPENCODE_VERSIONS.join(", ")}, not with ${version}. Install it with: npm install -g @opencode/cli@${OPENCODE_VERSIONS.at(-1)}`;
