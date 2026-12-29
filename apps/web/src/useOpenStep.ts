import type { OpenStep } from "@rolarium/client";
import { readStepThread, stepThreadId, WORK_STEP } from "@rolarium/policy/step-thread";
import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  findPromptLinkProjects,
  promptLinkSourceControl,
} from "@t3tools/client-runtime/prompt-links";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { resolveNewThreadEnvMode, resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { useRouter } from "@tanstack/react-router";

import { composerDraftHasUserContent, DraftId, useComposerDraftStore } from "./composerDraftStore";
import { useScratchProject } from "./hooks/useScratchProject";
import { getClientSettings } from "./hooks/useSettings";
import {
  deriveLogicalProjectKeyFromSettings,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import { resolveNewDraftStartFromOrigin } from "./lib/chatThreadActions";
import { newThreadId } from "./lib/utils";
import { readNewThreadProject } from "./lib/newThreadProject";
import { sortScopedProjectsForSidebar } from "./components/Sidebar.logic";
import { appAtomRegistry } from "./rpc/atomRegistry";
import { readProjects, readThreadShells } from "./state/entities";
import { environmentServerConfigsAtom } from "./state/server";

const FIRST_PROMPT = (title: string) =>
  `Help me with "${title}". Read it with the read_task tool of rolarium-project, then start.`;
const AGAIN_PROMPT = (title: string) =>
  `"${title}" was sent back. Read it again with the read_task tool of rolarium-project, and help me answer the comment.`;
/** Only the id: the document rules decide which service may receive the rest. */
const WORK_PROMPT = (task: string) =>
  `Help me with the task ${task}. Read it with the read_task tool of rolarium-project, then start.`;

/** The person's copy of a repository, the one they used last. */
function findRepositoryProject(url: string) {
  const repository = promptLinkSourceControl.repository(url);
  if (repository === null) return undefined;
  const projects = readProjects().filter((project) => project.isScratch !== true);
  const recent = sortScopedProjectsForSidebar(projects, readThreadShells(), "updated_at");
  const [project] = findPromptLinkProjects(recent, repository);
  return project && readNewThreadProject(project);
}

/** Where and how freely a new conversation in the project works, as in T3 Code's own. */
function newThreadOptions(project: NonNullable<ReturnType<typeof findRepositoryProject>>) {
  const config = appAtomRegistry.get(environmentServerConfigsAtom).get(project.environmentId);
  const projectSettings = resolveProjectSettings(
    config?.settings ?? DEFAULT_SERVER_SETTINGS,
    project.id,
    project,
    null,
  );
  const { defaultRuntimeMode, newWorktreesStartFromOrigin } = projectSettings.settings;
  const envMode = resolveNewThreadEnvMode({
    projectSettings,
    workspaceRoot: project.workspaceRoot,
    newProjectsRoot: config?.newProjectsRoot,
    projectHasThreads: readThreadShells().some(({ projectId }) => projectId === project.id),
  });
  return {
    envMode,
    startFromOrigin: resolveNewDraftStartFromOrigin({ envMode, newWorktreesStartFromOrigin }),
    runtimeMode: defaultRuntimeMode,
  };
}

/**
 * Opens the conversation about a workflow step, or about a task to carry out: the one that exists,
 * or a new one, in the repository it needs or else outside any code project. It prepares the message; the person sends it.
 */
export function useOpenStep() {
  const router = useRouter();
  const { openScratchProject, scratchEnvironmentId } = useScratchProject();

  const open: OpenStep = async ({ run, step, title, openedAt, repository }) => {
    const isAbout = (threadId: string) => {
      const found = readStepThread(threadId);
      return found?.run === run && found.step === step;
    };
    const store = useComposerDraftStore.getState();
    const existing = readThreadShells().find(({ id }) => isAbout(id));
    if (existing) {
      const { environmentId, id: threadId } = existing;
      const ref = scopeThreadRef(environmentId, threadId);
      const lastMessage = existing.latestUserAuthoredMessageAt ?? existing.latestUserMessageAt;
      // The step opened again after the person last wrote here.
      const again =
        step !== WORK_STEP &&
        lastMessage !== null &&
        Date.parse(lastMessage) < Date.parse(openedAt);
      if (again && !composerDraftHasUserContent(store.getComposerDraft(ref))) {
        store.setPrompt(ref, AGAIN_PROMPT(title));
      }
      await router.navigate({
        to: "/$environmentId/$threadId",
        params: { environmentId, threadId },
      });
      return true;
    }
    const waiting = Object.keys(store.draftThreadsByThreadKey).find(isAbout);
    if (waiting) {
      await router.navigate({ to: "/draft/$draftId", params: { draftId: waiting } });
      return true;
    }
    const code = repository === undefined ? undefined : findRepositoryProject(repository);
    if (repository !== undefined && !code) return "no-repository";
    const environmentId = scratchEnvironmentId(null);
    const project = code ?? (environmentId && (await openScratchProject(environmentId)));
    if (!project) return false;
    const id = stepThreadId({ run, step }, newThreadId().slice(0, 8));
    // The page next to the chat reads the step from the address, also before the first message.
    const draftId = DraftId.make(id);
    const { setLogicalProjectDraftThreadId, applyStickyState, setPrompt } =
      useComposerDraftStore.getState();
    setLogicalProjectDraftThreadId(
      deriveLogicalProjectKeyFromSettings(
        project,
        selectProjectGroupingSettings(getClientSettings()),
      ),
      scopeProjectRef(project.environmentId, project.id),
      draftId,
      {
        threadId: ThreadId.make(id),
        ...(code ? newThreadOptions(code) : { envMode: "local" as const }),
      },
    );
    applyStickyState(draftId);
    setPrompt(draftId, step === WORK_STEP ? WORK_PROMPT(title) : FIRST_PROMPT(title));
    await router.navigate({ to: "/draft/$draftId", params: { draftId } });
    return true;
  };
  return open;
}
