import { activeRoleLimits } from "./limitsFile.ts";
import { modelSlug } from "./openCode.ts";

interface PastRun {
  readonly id: string;
  readonly modelSelection: { readonly model: string };
}

/**
 * Why the earlier part of a conversation may not go to another agent, or undefined. It holds what
 * was read under the document rules of the agent, or service, that received it.
 *
 * Side chats and forks merged back give no runs: OpenCode copies the session of their parent, so
 * they have its service, and `guardSession` keeps it.
 */
export function refuseHistory(transfer: {
  readonly fromProviderInstanceId: string;
  readonly toProviderInstanceId: string;
  readonly targetRunId: string;
  /** The runs of the items, and the one that would receive them when it is in the same thread. */
  readonly runs?: ReadonlyArray<PastRun> | undefined;
  readonly items?:
    | ReadonlyArray<{
        readonly id?: string;
        readonly type?: string;
        readonly runId?: string | null;
      }>
    | undefined;
}): string | undefined {
  const limits = activeRoleLimits();
  // Without a company server there are no rules to keep.
  if (limits === undefined) return undefined;
  const {
    fromProviderInstanceId,
    toProviderInstanceId,
    targetRunId,
    runs = [],
    items = [],
  } = transfer;
  const models = limits?.openCode?.models ?? [];
  const serviceOf = (id: string | null | undefined) => {
    const slug = runs.find((run) => run.id === id)?.modelSelection.model;
    return models.find((model) => modelSlug(model) === slug)?.serviceId;
  };
  const target = serviceOf(targetRunId);
  // A message that was refused reached no service.
  const reached = items.filter(({ type }) => type !== "user_message" && type !== "error");
  return fromProviderInstanceId === toProviderInstanceId &&
    reached.every(({ runId }) => serviceOf(runId) === target)
    ? undefined
    : "Company rules keep a conversation with the agent it started with. To use another one, start a new conversation.";
}
