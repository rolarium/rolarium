import { readRoleLimits, type RoleLimits } from "@rolegate/policy";

import type {
  AssignedRole,
  Block,
  ButtonRun,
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
  readonly content?: { readonly title: string; readonly blocks: ReadonlyArray<Block> };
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

const PAGE_PATHS: Readonly<Record<string, string>> = {
  chat: "/",
  issues: "/issues",
  "pull-requests": "/pull-requests",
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
      const path = PAGE_PATHS[screen.page];
      return path === undefined ? [] : [{ id, label, icon, path }];
    }
    case "blocks": {
      const { title, blocks } = screen;
      return [{ id, label, icon, path: blocksPath(id), content: { title, blocks } }];
    }
    default:
      return [];
  }
}

export const blocksPath = (screenId: string) =>
  `${ROLE_HOME_PATH}?screen=${encodeURIComponent(screenId)}`;

const OUTDATED_APP: RoleScreen = {
  id: "outdated-app",
  label: "Avviso",
  icon: "home",
  path: blocksPath("outdated-app"),
  content: {
    title: "Aggiorna l'app",
    blocks: [{ type: "text", text: "Questo ruolo richiede una versione più recente dell'app." }],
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
  if (pathname === ROLE_HOME_PATH) return findBlocksScreen(role, screenId)?.id ?? null;
  const owner = role.screens.find(
    (screen) =>
      screen.path !== "/" && (pathname === screen.path || pathname.startsWith(`${screen.path}/`)),
  );
  if (owner) return owner.id;
  // Threads and drafts have their own URLs; pages that belong to no screen highlight nothing.
  const isUtilityPage = /^\/(issues|pull-requests|workflows|usage|settings|projects)(\/|$)/;
  if (isUtilityPage.test(pathname)) return null;
  return role.screens.find((screen) => screen.path === "/")?.id ?? null;
}

/** Without a valid `screenId`, for example after a new publication, the first one. */
export function findBlocksScreen(role: Role, screenId: unknown): RoleScreen | undefined {
  const screens = role.screens.filter((screen) => screen.content);
  return screens.find((screen) => screen.id === String(screenId)) ?? screens[0];
}

/** The limit T3 Code puts on the prompt of a `/new` link. */
export const MAX_PROMPT_LENGTH = 8_000;

/** False for a kind of button that only newer apps know. */
export const canRun = ({ run }: RoleButton): boolean =>
  run.type === "prompt" || run.type === "skill" || run.type === "tool";

/** Every button ends in a draft for the agent, which the user reviews before sending. */
export function buildPrompt(run: ButtonRun, values: Readonly<Record<string, string>>): string {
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
        `Usa lo strumento "${run.tool}" del server MCP "${run.server}".`,
        ...Object.entries(run.arguments).map(([name, value]) => `${name}: ${fill(value)}`),
      ].join("\n");
  }
}

/** A prefilled draft: T3 Code never sends it without the user. */
export function draftHref(prompt: string): string {
  return `/new?prompt=${encodeURIComponent(prompt)}`;
}

/** Shown without a company server. */
const DEMO_CONFIGS: Readonly<Record<string, RoleConfig>> = {
  "product-owner": {
    schema: 1,
    name: "Product Owner",
    shortName: "PO",
    screens: [
      {
        id: "home",
        label: "Attività",
        icon: "home",
        type: "blocks",
        title: "Cosa vuoi preparare?",
        blocks: [
          {
            type: "buttons",
            buttons: [
              {
                id: "prd",
                label: "Scrivi un PRD",
                description: "Parti da un problema e ottieni una prima bozza da rivedere.",
                fields: [
                  {
                    id: "title",
                    label: "Nome dell'iniziativa",
                    placeholder: "Es. Accesso con SSO",
                  },
                  {
                    id: "problem",
                    label: "Problema da risolvere",
                    placeholder: "Chi ha il problema e cosa succede oggi?",
                    multiline: true,
                  },
                ],
                run: {
                  type: "prompt",
                  prompt:
                    "Aiutami a scrivere un PRD in italiano per: {{title}}\n\nProblema:\n{{problem}}\n\nPrima fammi le domande indispensabili. Poi proponi obiettivi, utenti, requisiti, esclusioni, metriche di successo e questioni aperte. Segnala le ipotesi e non modificare file.",
                },
              },
              {
                id: "requirements",
                label: "Definisci i requisiti",
                description: "Trasforma una richiesta in requisiti verificabili.",
                fields: [
                  {
                    id: "request",
                    label: "Richiesta",
                    placeholder: "Incolla la richiesta o descrivila con parole tue",
                    multiline: true,
                  },
                ],
                run: {
                  type: "prompt",
                  prompt:
                    "Trasforma questa richiesta in requisiti chiari e verificabili, in italiano:\n\n{{request}}\n\nPer ognuno indica criteri di accettazione e casi limite. Elenca a parte ambiguità e domande. Non modificare file.",
                },
              },
              {
                id: "backlog",
                label: "Prepara il backlog",
                description: "Dividi un obiettivo in attività ordinate per priorità.",
                fields: [
                  {
                    id: "goal",
                    label: "Obiettivo",
                    placeholder: "Quale risultato vuoi raggiungere?",
                    multiline: true,
                  },
                ],
                run: {
                  type: "prompt",
                  prompt:
                    "Proponi un backlog in italiano per questo obiettivo:\n\n{{goal}}\n\nDividilo in user story piccole, con criteri di accettazione, dipendenze e priorità motivata. Non creare issue e non modificare file.",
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
      { id: "issues", label: "Issue", icon: "issues", type: "page", page: "issues" },
      {
        id: "pull-requests",
        label: "Pull request",
        icon: "pull-requests",
        type: "page",
        page: "pull-requests",
      },
    ],
  },
};

export const DEMO_ROLES: ReadonlyArray<Role> = Object.entries(DEMO_CONFIGS).map(([id, config]) =>
  toRole({ id, name: config.name, version: 1, config }),
);
