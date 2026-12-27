// oxlint-disable t3code/no-untranslated-copy -- The screens we add are in English only.
import { CLAUDE_TERMINAL_THREAD } from "@rolarium/policy/claude-terminal";
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { AuthTerminalOperateScope } from "@t3tools/contracts/auth";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { useState } from "react";

import { useProjects } from "../state/entities";
import { usePrimaryEnvironmentId } from "../state/environments";
import { primaryServerKeybindingsAtom } from "../state/server";
import { useEnvironmentScope } from "../state/session";
import { terminalEnvironment } from "../state/terminal";
import { useKnownTerminalSessions } from "../state/terminalSessions";
import { useAtomCommand } from "../state/use-atom-command";
import { TerminalViewport } from "./ThreadTerminalDrawer";
import { Button } from "./ui/button";

const THREAD_ID = ThreadId.make(CLAUDE_TERMINAL_THREAD);
const CLAUDE = ProviderInstanceId.make("claudeAgent");

/** The original Claude Code, one for each project. The server decides what runs and its limits. */
export function OrgClaudeTerminal() {
  const environmentId = usePrimaryEnvironmentId();
  const projects = useProjects().filter((project) => project.environmentId === environmentId);
  const sessions = useKnownTerminalSessions({ environmentId, threadId: THREAD_ID });
  const running = sessions?.find(({ state }) => state.summary?.status === "running");
  const [chosenId, setChosenId] = useState<string | null>(null);
  const wanted = chosenId ?? running?.target.terminalId;
  const project = projects.find(({ id }) => id === wanted) ?? projects[0];
  return (
    // Covers T3 Code's thread list, which has nothing to do with this terminal.
    <main className="visible fixed inset-0 z-60 flex flex-col bg-background text-foreground">
      {project ? (
        <ProjectTerminal
          key={project.id}
          project={project}
          projects={projects}
          status={
            sessions?.find(({ target }) => target.terminalId === project.id)?.state.summary?.status
          }
          onProject={setChosenId}
        />
      ) : (
        <p className="m-auto max-w-md px-6 text-center text-sm text-muted-foreground">
          Claude Code works in a project folder. Add a project in the chat first.
        </p>
      )}
    </main>
  );
}

function ProjectTerminal({
  project,
  projects,
  status,
  onProject,
}: {
  readonly project: EnvironmentProject;
  readonly projects: ReadonlyArray<EnvironmentProject>;
  /** Undefined when this project has no terminal. */
  readonly status: string | undefined;
  readonly onProject: (id: string) => void;
}) {
  const { environmentId } = project;
  const canOperate = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const closeTerminal = useAtomCommand(terminalEnvironment.close, "terminal close");
  const [started, setStarted] = useState(false);
  const open = started || status === "running" || status === "starting";
  const close = () =>
    closeTerminal({
      environmentId,
      input: { threadId: THREAD_ID, terminalId: project.id, deleteHistory: true },
    });
  const start = async () => {
    // One that ended while this page was closed.
    if (status !== undefined) await close();
    setStarted(true);
  };
  const end = () => {
    setStarted(false);
    void close();
  };
  return (
    <>
      <header
        className="flex min-h-13 shrink-0 items-center gap-3 border-b border-border px-4"
        style={{
          paddingInlineStart:
            "max(1rem, calc(var(--desktop-window-controls-inset, 0px) - 4rem + 0.5rem))",
          paddingTop: "env(titlebar-area-height, 0px)",
        }}
      >
        <h1 className="text-sm font-medium">Claude Code</h1>
        <select
          aria-label="Project"
          className="min-w-0 max-w-72 rounded-md border border-input bg-background px-2 py-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          value={project.id}
          onChange={(event) => onProject(event.currentTarget.value)}
        >
          {projects.map(({ id, title }) => (
            <option key={id} value={id}>
              {title}
            </option>
          ))}
        </select>
        {open ? (
          <Button size="xs" variant="outline" className="ms-auto" onClick={end}>
            Close Claude Code
          </Button>
        ) : null}
      </header>
      {open ? (
        <div data-thread-terminal-drawer className="min-h-0 flex-1 p-2">
          <TerminalViewport
            threadRef={scopeThreadRef(environmentId, THREAD_ID)}
            threadId={THREAD_ID}
            terminalId={project.id}
            terminalLabel="Claude Code"
            cwd={project.workspaceRoot}
            providerInstanceId={CLAUDE}
            advancedTypography={false}
            onSessionExited={end}
            autoFocus
            visible
            keybindings={keybindings}
          />
        </div>
      ) : (
        <div className="m-auto flex max-w-md flex-col items-center gap-4 px-6 text-center">
          <p className="text-sm text-muted-foreground">
            The original Claude Code opens here and works in {project.workspaceRoot}. You sign in
            with your own Claude account. Your role&apos;s rules also apply here.
          </p>
          <Button disabled={!canOperate} onClick={() => void start()}>
            Start Claude Code
          </Button>
        </div>
      )}
    </>
  );
}
