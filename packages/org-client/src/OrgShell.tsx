import { Menu } from "@base-ui/react/menu";
import { type AnyRouter, useRouterState } from "@tanstack/react-router";
import {
  BriefcaseIcon,
  CalendarIcon,
  ChartColumnIcon,
  CheckIcon,
  ChevronDownIcon,
  CircleDotIcon,
  FileTextIcon,
  GitBranchIcon,
  LayoutGridIcon,
  type LucideIcon,
  MessageSquareIcon,
  SearchIcon,
  ShieldIcon,
  SquareIcon,
  TableIcon,
  TerminalIcon,
  UsersIcon,
} from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { recheckPairing, useAccount } from "./account";
import { AboutMenu, AccountGate, AccountMenu } from "./AccountGate";
import { activateRole, selectRole, useActiveRole, useAssignedRoles } from "./activeRole";
import { readStepThread, WORK_STEP } from "@rolarium/policy/step-thread";
import { StepPanel } from "./StepPanel";
import { activeScreenId, CLAUDE_CODE_PATH, type Role, ROLE_HOME_PATH } from "./roles";

const ICONS: Readonly<Record<string, LucideIcon>> = {
  briefcase: BriefcaseIcon,
  calendar: CalendarIcon,
  chart: ChartColumnIcon,
  chat: MessageSquareIcon,
  document: FileTextIcon,
  home: LayoutGridIcon,
  issues: CircleDotIcon,
  people: UsersIcon,
  "pull-requests": GitBranchIcon,
  search: SearchIcon,
  shield: ShieldIcon,
  table: TableIcon,
  terminal: TerminalIcon,
};

// Pages shown before sign-in, to guests, or without the app shell.
const PAGES_WITHOUT_RAIL =
  /^\/(pair|welcome|guest|connect|connect-agent|approve-agent|threads)(\/|$)/;

/** Our screens, which cover T3 Code's own. */
const OWN_PATHS = new Set([ROLE_HOME_PATH, CLAUDE_CODE_PATH]);

// `contain: layout` makes T3 Code's fixed elements (sidebar, title bar controls) position against
// this box instead of the window, so the rail needs no change in T3 Code's own components.
const CONTENT_STYLE = {
  contain: "layout",
  "--workspace-controls-left":
    "calc(max(0px, env(titlebar-area-x, 0px) - 4rem) + var(--workspace-controls-left-inset))",
} as CSSProperties;

export function OrgShell({
  router,
  children,
}: {
  readonly router: AnyRouter;
  readonly children: ReactNode;
}) {
  const pathname = useRouterState({
    router,
    select: (state) => state.location.pathname as string,
  });
  const account = useAccount();
  const role = useActiveRole();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Sends the role to the holder of the account and to T3 Code's stores, before T3 Code can start a conversation.
  useLayoutEffect(() => activateRole(role, account), [role, account]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- T3 Code leaves its pairing page once the browser is let in, without telling us otherwise.
  useEffect(recheckPairing, [pathname]);
  // T3 Code asks for its own pairing first, and shows a guest what was shared.
  if (account.status === "unpaired") return children;
  // T3 Code starts only once we know who is using it.
  if (!role) return <AccountGate account={account} />;
  return (
    <RoleShell router={router} pathname={pathname} role={role}>
      {children}
    </RoleShell>
  );
}

function RoleShell({
  router,
  pathname,
  role,
  children,
}: {
  readonly router: AnyRouter;
  readonly pathname: string;
  readonly role: Role;
  readonly children: ReactNode;
}) {
  const showRail = !PAGES_WITHOUT_RAIL.test(pathname);
  // `/draft/<id>` before the first message, `/<environment>/<id>` after it.
  const thread = readStepThread(pathname.split("/")[2] ?? "");
  // A task to carry out has no draft to show.
  const step = thread?.step === WORK_STEP ? undefined : thread;
  // In a browser T3 Code opens a thread of its own as soon as it mounts on the start page, so the
  // role's first screen must be in place before.
  const [started, setStarted] = useState(pathname !== "/" || role.screens[0].path === "/");
  // The wrapper stays when the rail hides, so T3 Code never remounts.
  return (
    <div className="relative flex h-dvh w-full overflow-hidden">
      <StartScreen
        router={router}
        pathname={pathname}
        role={role}
        onStarted={() => setStarted(true)}
      />
      {showRail ? <RoleRail router={router} pathname={pathname} role={role} /> : null}
      <div
        // Our screens turn themselves visible again: what it covers must also leave the tab order.
        className={`relative h-dvh min-w-0 flex-1 ${OWN_PATHS.has(pathname) ? "invisible" : ""}`}
        data-testid="org-content"
        style={showRail ? CONTENT_STYLE : undefined}
      >
        {started ? children : null}
      </div>
      {step && role.limits !== undefined ? (
        <StepPanel key={`${role.id}/${step.run}/${step.step}`} role={role} {...step} />
      ) : null}
    </div>
  );
}

/**
 * An app opened on its start page goes to the role's first screen, once; after T3 Code's welcome
 * page, if there is one.
 */
function StartScreen({
  router,
  pathname,
  role,
  onStarted,
}: {
  readonly router: AnyRouter;
  readonly pathname: string;
  readonly role: Role;
  readonly onStarted: () => void;
}) {
  const done = useRef(false);
  const { path } = role.screens[0];
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Moves the router, which lives outside React, once it is about to start.
  useLayoutEffect(() => {
    if (done.current || PAGES_WITHOUT_RAIL.test(pathname)) return;
    done.current = true;
    if (path === "/" || pathname !== "/") return;
    router.history.replace(path);
    void router.load().finally(onStarted);
  }, [router, pathname, path, onStarted]);
  return null;
}

function RoleRail({
  router,
  pathname,
  role,
}: {
  readonly router: AnyRouter;
  readonly pathname: string;
  readonly role: Role;
}) {
  const account = useAccount();
  const roles = useAssignedRoles();
  const screenId = useRouterState({
    router,
    select: (state) => (state.location.search as { readonly screen?: unknown }).screen,
  });
  const activeId = activeScreenId(role, pathname, screenId);
  return (
    <nav
      aria-label="Role and screens"
      className="flex w-16 shrink-0 flex-col items-center gap-1 border-e border-border bg-background px-1 pb-3 text-foreground [-webkit-app-region:drag]"
      // T3 Code sets the inset (90px at 100% zoom) only on macOS, whose window buttons sit over the rail.
      style={{
        paddingTop:
          "calc(env(titlebar-area-height, 0px) + var(--desktop-window-controls-inset, 0px) * 0.4 + 0.5rem)",
      }}
    >
      {roles.length > 1 ? (
        <RoleSelector
          role={role}
          roles={roles}
          demo={account.status === "disabled"}
          onSelect={(next) => {
            selectRole(next.id);
            router.history.push(next.screens[0].path);
          }}
        />
      ) : null}
      {role.screens.map((screen) => {
        const Icon = ICONS[screen.icon] ?? SquareIcon;
        const active = screen.id === activeId;
        return (
          <button
            key={screen.id}
            type="button"
            aria-current={active ? "page" : undefined}
            className={`flex w-full flex-col items-center gap-1 rounded-md px-0.5 py-2 text-center text-[11px] leading-tight outline-none [-webkit-app-region:no-drag] focus-visible:ring-2 focus-visible:ring-ring ${
              active
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            }`}
            onClick={() => router.history.push(screen.path)}
          >
            <Icon aria-hidden className="size-4" />
            {screen.label}
          </button>
        );
      })}
      {account.status === "signed-in" ? <AccountMenu account={account} /> : <AboutMenu />}
    </nav>
  );
}

function RoleSelector({
  role,
  roles,
  demo,
  onSelect,
}: {
  readonly role: Role;
  readonly roles: readonly Role[];
  readonly demo: boolean;
  readonly onSelect: (role: Role) => void;
}) {
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={`Active role: ${role.label}. Change role`}
        className="mb-2 flex h-9 w-full items-center justify-center gap-0.5 rounded-md border border-border text-xs font-semibold outline-none [-webkit-app-region:no-drag] hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
      >
        {role.shortLabel}
        <ChevronDownIcon aria-hidden className="size-3 text-muted-foreground" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="right" align="start" sideOffset={8} className="z-50">
          <Menu.Popup className="min-w-52 rounded-lg border border-border bg-popover p-1 text-sm text-popover-foreground shadow-lg outline-none">
            <Menu.RadioGroup
              value={role.id}
              onValueChange={(id: string) => {
                const next = roles.find((candidate) => candidate.id === id);
                if (next) onSelect(next);
              }}
            >
              {roles.map((candidate) => (
                <Menu.RadioItem
                  key={candidate.id}
                  value={candidate.id}
                  closeOnClick
                  className="flex cursor-default items-center justify-between gap-3 rounded-md px-2 py-1.5 outline-none data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                >
                  {candidate.label}
                  <Menu.RadioItemIndicator>
                    <CheckIcon aria-hidden className="size-4" />
                  </Menu.RadioItemIndicator>
                </Menu.RadioItem>
              ))}
            </Menu.RadioGroup>
            {demo ? (
              <p className="mt-1 border-t border-border px-2 pt-2 pb-1 text-xs text-muted-foreground">
                Demo roles
              </p>
            ) : null}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
