import type { StepToOpen } from "@rolarium/client";
import { readStepThread, stepThreadId } from "@rolarium/policy/step-thread";
import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { useRouter } from "@tanstack/react-router";

import { composerDraftHasUserContent, DraftId, useComposerDraftStore } from "./composerDraftStore";
import { useScratchProject } from "./hooks/useScratchProject";
import { getClientSettings } from "./hooks/useSettings";
import {
  deriveLogicalProjectKeyFromSettings,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import { newThreadId } from "./lib/utils";
import { readThreadShells } from "./state/entities";

const FIRST_PROMPT = (title: string) =>
  `Help me with "${title}". Read the step with the read_task tool of rolarium-project, then start.`;
const AGAIN_PROMPT = (title: string) =>
  `"${title}" was sent back. Read the step again with the read_task tool of rolarium-project, and help me answer the comment.`;

/**
 * Opens the conversation about a workflow step: the one that exists, or a new one outside any code
 * project. It prepares the message; the person sends it.
 */
export function useOpenStep() {
  const router = useRouter();
  const { openScratchProject, scratchEnvironmentId } = useScratchProject();

  return async ({ run, step, title, openedAt }: StepToOpen): Promise<boolean> => {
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
      const again = lastMessage !== null && Date.parse(lastMessage) < Date.parse(openedAt);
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
    const environmentId = scratchEnvironmentId(null);
    const project = environmentId && (await openScratchProject(environmentId));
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
      { threadId: ThreadId.make(id), envMode: "local" },
    );
    applyStickyState(draftId);
    setPrompt(draftId, FIRST_PROMPT(title));
    await router.navigate({ to: "/draft/$draftId", params: { draftId } });
    return true;
  };
}
