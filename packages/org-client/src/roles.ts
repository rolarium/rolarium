import { readRoleLimits, type RoleLimits } from "@rolarium/policy";

import type {
  AssignedRole,
  Block,
  PromptRun,
  RoleButton,
  RoleConfig,
  ScreenConfig,
} from "./roleConfig";

export interface RoleScreen {
  readonly id: string;
  readonly label: string;
  readonly icon: string;
  readonly path: string;
  /** Only for the screens drawn by this package, all under `ROLE_HOME_PATH`. */
  readonly content?:
    | { readonly title: string; readonly blocks: ReadonlyArray<Block> }
    | "workflow-tasks"
    | "project-code"
    | "project-tasks";
}

export interface Role {
  readonly id: string;
  readonly label: string;
  readonly shortLabel: string;
  /** The first screen is where the role starts. */
  readonly screens: readonly [RoleScreen, ...RoleScreen[]];
  /** Null when this app cannot read them: no agent starts. Absent in the demo roles. */
  readonly limits?: RoleLimits | null;
}

export const ROLE_HOME_PATH = "/org";
export const CLAUDE_CODE_PATH = "/claude-code";

const PAGE_PATHS: Readonly<Record<string, string>> = {
  chat: "/",
  issues: "/issues",
  "pull-requests": "/pull-requests",
  "claude-code": CLAUDE_CODE_PATH,
};

const CHAT: ScreenConfig = { id: "chat", label: "Chat", icon: "chat", type: "page", page: "chat" };

/**
 * Hiding a screen is not access control: the server checks permissions. What this app cannot show
 * is left out, and a role it cannot read at all says so.
 */
export function toRole(role: AssignedRole): Role {
  const { id, name, config } = role;
  const supported = isSupported(config);
  const [first, ...others] = (supported ? config.screens : []).flatMap(toScreen);
  return {
    id,
    label: supported ? config.name : name,
    shortLabel: supported ? config.shortName : name.slice(0, 2).toUpperCase(),
    screens: first ? [first, ...others] : [OUTDATED_APP, ...toScreen(CHAT)],
    limits: readRoleLimits(role),
  };
}

const isSupported = (config: unknown): config is RoleConfig =>
  typeof config === "object" && config !== null && "schema" in config && config.schema === 1;

function toScreen(screen: ScreenConfig): ReadonlyArray<RoleScreen> {
  const { id, label, icon } = screen;
  switch (screen.type) {
    case "page": {
      switch (screen.page) {
        case "workflow-tasks":
        case "project-code":
        case "project-tasks":
          return [{ id, label, icon, path: ownPath(id), content: screen.page }];
      }
      const path = PAGE_PATHS[screen.page];
      return path === undefined ? [] : [{ id, label, icon, path }];
    }
    case "blocks": {
      const { title, blocks } = screen;
      return [{ id, label, icon, path: ownPath(id), content: { title, blocks } }];
    }
    default:
      return [];
  }
}

export const ownPath = (screenId: string) =>
  `${ROLE_HOME_PATH}?screen=${encodeURIComponent(screenId)}`;

const OUTDATED_APP: RoleScreen = {
  id: "outdated-app",
  label: "Notice",
  icon: "home",
  path: ownPath("outdated-app"),
  content: {
    title: "Update the app",
    blocks: [{ type: "text", text: "This role needs a newer version of the app." }],
  },
};

export function resolveActiveRole(
  assigned: readonly Role[],
  storedId: string | null,
): Role | undefined {
  return assigned.find((role) => role.id === storedId) ?? assigned[0];
}

/** `screenId` is the `screen` parameter of the address. */
export function activeScreenId(role: Role, pathname: string, screenId: unknown): string | null {
  if (pathname === ROLE_HOME_PATH) return findOwnScreen(role, screenId)?.id ?? null;
  const owner = role.screens.find(
    (screen) =>
      screen.path !== "/" && (pathname === screen.path || pathname.startsWith(`${screen.path}/`)),
  );
  if (owner) return owner.id;
  // Threads and drafts have their own URLs; pages that belong to no screen highlight nothing.
  const isUtilityPage =
    /^\/(issues|pull-requests|claude-code|workflows|usage|settings|projects)(\/|$)/;
  if (isUtilityPage.test(pathname)) return null;
  return role.screens.find((screen) => screen.path === "/")?.id ?? null;
}

/** Without a valid `screenId`, for example after a new publication, the first one. */
export function findOwnScreen(role: Role, screenId: unknown): RoleScreen | undefined {
  const screens = role.screens.filter((screen) => screen.content);
  return screens.find((screen) => screen.id === String(screenId)) ?? screens[0];
}

/** The limit T3 Code puts on the prompt of a `/new` link. */
export const MAX_PROMPT_LENGTH = 8_000;

/** False for a kind of button that only newer apps know. */
export const canRun = ({ run }: RoleButton): boolean =>
  ["prompt", "skill", "tool", "workflow", "task"].includes(run.type);

/** These buttons end in a draft for the agent, which the user reviews before sending. */
export function buildPrompt(run: PromptRun, values: Readonly<Record<string, string>>): string {
  const fill = (template: string) =>
    template.replace(/\{\{(\w+)\}\}/g, (_match, id: string) => (values[id] ?? "").trim());
  switch (run.type) {
    case "prompt":
      return fill(run.prompt);
    case "skill":
      // How T3 Code writes a skill in a prompt, for every agent.
      return `$${run.skill} ${fill(run.input ?? "")}`.trim();
    case "tool":
      return [
        `Use the tool "${run.tool}" of the MCP server "${run.server}".`,
        ...Object.entries(run.arguments).map(([name, value]) => `${name}: ${fill(value)}`),
      ].join("\n");
  }
}

/** A prefilled draft: T3 Code never sends it without the user. */
export function draftHref(prompt: string): string {
  return `/new?prompt=${encodeURIComponent(prompt)}`;
}

/**
 * T3 Code opens the repository, or offers to clone it for someone who does not have it. Its links
 * need a prompt, which the user can change before sending.
 */
export const repositoryHref = (url: string): string =>
  `${draftHref(REPOSITORY_PROMPT)}&repo=${encodeURIComponent(url)}`;

const REPOSITORY_PROMPT =
  "Give me an overview of this repository: what it does, how it is organized and how to run it. Do not change any files.";

/** Shown without a company server. */
const DEMO_CONFIGS: Readonly<Record<string, RoleConfig>> = {
  "product-owner": {
    schema: 1,
    name: "Product Owner",
    shortName: "PO",
    screens: [
      {
        id: "home",
        label: "Tasks",
        icon: "home",
        type: "blocks",
        title: "What do you want to prepare?",
        blocks: [
          {
            type: "buttons",
            buttons: [
              {
                id: "prd",
                label: "Write a PRD",
                description: "Start from a problem and get a first draft to review.",
                fields: [
                  {
                    id: "title",
                    label: "Initiative name",
                    placeholder: "E.g. Sign-in with SSO",
                  },
                  {
                    id: "problem",
                    label: "Problem to solve",
                    placeholder: "Who has the problem, and what happens today?",
                    multiline: true,
                  },
                ],
                run: {
                  type: "prompt",
                  prompt:
                    "Help me write a PRD for: {{title}}\n\nProblem:\n{{problem}}\n\nFirst ask me the essential questions. Then propose goals, users, requirements, exclusions, success metrics and open questions. Point out assumptions and do not change any files.",
                },
              },
              {
                id: "requirements",
                label: "Define requirements",
                description: "Turn a request into verifiable requirements.",
                fields: [
                  {
                    id: "request",
                    label: "Request",
                    placeholder: "Paste the request or describe it in your own words",
                    multiline: true,
                  },
                ],
                run: {
                  type: "prompt",
                  prompt:
                    "Turn this request into clear, verifiable requirements:\n\n{{request}}\n\nFor each one give acceptance criteria and edge cases. List ambiguities and questions separately. Do not change any files.",
                },
              },
              {
                id: "backlog",
                label: "Prepare the backlog",
                description: "Break a goal into tasks in order of priority.",
                fields: [
                  {
                    id: "goal",
                    label: "Goal",
                    placeholder: "What result do you want to achieve?",
                    multiline: true,
                  },
                ],
                run: {
                  type: "prompt",
                  prompt:
                    "Propose a backlog for this goal:\n\n{{goal}}\n\nBreak it into small user stories, with acceptance criteria, dependencies and a reasoned priority. Do not create issues and do not change any files.",
                },
              },
            ],
          },
        ],
      },
      CHAT,
    ],
  },
  "software-engineer": {
    schema: 1,
    name: "Software Engineer",
    shortName: "SE",
    screens: [
      CHAT,
      { id: "issues", label: "Issues", icon: "issues", type: "page", page: "issues" },
      {
        id: "pull-requests",
        label: "Pull requests",
        icon: "pull-requests",
        type: "page",
        page: "pull-requests",
      },
      {
        id: "claude-code",
        label: "Claude Code",
        icon: "terminal",
        type: "page",
        page: "claude-code",
      },
    ],
  },
};

export const DEMO_ROLES: ReadonlyArray<Role> = Object.entries(DEMO_CONFIGS).map(([id, config]) =>
  toRole({ id, name: config.name, version: 1, config }),
);
