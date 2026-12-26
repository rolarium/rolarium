export type ScreenIcon = "chat" | "home" | "issues" | "pull-requests";

export interface RoleScreen {
  readonly id: string;
  readonly label: string;
  readonly icon: ScreenIcon;
  readonly path: string;
}

export interface RoleActionField {
  readonly id: string;
  readonly label: string;
  readonly placeholder: string;
  readonly multiline?: boolean;
}

export interface RoleAction {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly fields: readonly RoleActionField[];
  /** `{{fieldId}}` is replaced with the submitted value. */
  readonly prompt: string;
}

export interface Role {
  readonly id: string;
  readonly label: string;
  readonly shortLabel: string;
  /** The first screen is where the role lands. */
  readonly screens: readonly [RoleScreen, ...RoleScreen[]];
  readonly actions: readonly RoleAction[];
}

export const ROLE_HOME_PATH = "/org";

const CHAT_SCREEN: RoleScreen = { id: "chat", label: "Chat", icon: "chat", path: "/" };

// The company server decides who has which role; here is what each one shows, until roles become
// configuration (ADR 0006). Hiding a screen is not access control: the server checks permissions.
// Without a company server, these are also the demo roles.
export const ROLE_EXPERIENCES: readonly Role[] = [
  {
    id: "product-owner",
    label: "Product Owner",
    shortLabel: "PO",
    screens: [{ id: "home", label: "Attività", icon: "home", path: ROLE_HOME_PATH }, CHAT_SCREEN],
    actions: [
      {
        id: "prd",
        label: "Scrivi un PRD",
        description: "Parti da un problema e ottieni una prima bozza da rivedere.",
        fields: [
          { id: "title", label: "Nome dell'iniziativa", placeholder: "Es. Accesso con SSO" },
          {
            id: "problem",
            label: "Problema da risolvere",
            placeholder: "Chi ha il problema e cosa succede oggi?",
            multiline: true,
          },
        ],
        prompt:
          "Aiutami a scrivere un PRD in italiano per: {{title}}\n\nProblema:\n{{problem}}\n\nPrima fammi le domande indispensabili. Poi proponi obiettivi, utenti, requisiti, esclusioni, metriche di successo e questioni aperte. Segnala le ipotesi e non modificare file.",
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
        prompt:
          "Trasforma questa richiesta in requisiti chiari e verificabili, in italiano:\n\n{{request}}\n\nPer ognuno indica criteri di accettazione e casi limite. Elenca a parte ambiguità e domande. Non modificare file.",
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
        prompt:
          "Proponi un backlog in italiano per questo obiettivo:\n\n{{goal}}\n\nDividilo in user story piccole, con criteri di accettazione, dipendenze e priorità motivata. Non creare issue e non modificare file.",
      },
    ],
  },
  {
    id: "software-engineer",
    label: "Software Engineer",
    shortLabel: "SE",
    screens: [
      CHAT_SCREEN,
      { id: "issues", label: "Issue", icon: "issues", path: "/issues" },
      { id: "pull-requests", label: "Pull request", icon: "pull-requests", path: "/pull-requests" },
    ],
    actions: [],
  },
];

/** A role without its own experience yet shows the chat. */
export function toRole({ id, name }: { readonly id: string; readonly name: string }): Role {
  const known = ROLE_EXPERIENCES.find((role) => role.id === id);
  if (known) return { ...known, label: name };
  return { id, label: name, shortLabel: shorten(name), screens: [CHAT_SCREEN], actions: [] };
}

function shorten(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words.map((word) => word[0]).join("") : (words[0] ?? "");
  return letters.slice(0, 3).toUpperCase();
}

export function resolveActiveRole(
  assigned: readonly Role[],
  storedId: string | null,
): Role | undefined {
  return assigned.find((role) => role.id === storedId) ?? assigned[0];
}

export function activeScreenId(role: Role, pathname: string): string | null {
  const owner = role.screens.find(
    (screen) =>
      screen.path !== "/" && (pathname === screen.path || pathname.startsWith(`${screen.path}/`)),
  );
  if (owner) return owner.id;
  // Threads and drafts have their own URLs; pages that belong to no screen highlight nothing.
  const isUtilityPage = /^\/(org|issues|pull-requests|workflows|usage|settings|projects)(\/|$)/;
  if (isUtilityPage.test(pathname)) return null;
  return role.screens.find((screen) => screen.path === "/")?.id ?? null;
}

/** The limit T3 Code puts on the prompt of a `/new` link. */
export const MAX_PROMPT_LENGTH = 8_000;

export function buildPrompt(action: RoleAction, values: Readonly<Record<string, string>>): string {
  return action.prompt.replace(/\{\{(\w+)\}\}/g, (_match, id: string) => (values[id] ?? "").trim());
}

/** A prefilled draft: T3 Code never sends it without the user. */
export function draftHref(prompt: string): string {
  return `/new?prompt=${encodeURIComponent(prompt)}`;
}
