const PREFIX = "rolarium-";
const STEP_THREAD =
  /^rolarium-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})-(\w{1,32})-[0-9a-f]{8}$/;

/** A step of a workflow run, whose conversation may read the project's documents. */
export interface WorkflowStep {
  readonly run: string;
  readonly step: string;
}

/**
 * The id of a conversation about a step says which one: T3 Code keeps nothing else for us, and an
 * id cannot change. It grants nothing: the company server checks the person at every request.
 * `suffix` allows a new conversation after the first was deleted.
 */
export const stepThreadId = ({ run, step }: WorkflowStep, suffix: string): string =>
  `${PREFIX}${run}-${step}-${suffix}`;

export function readStepThread(threadId: string): WorkflowStep | undefined {
  const [, run, step] = STEP_THREAD.exec(threadId) ?? [];
  return run === undefined || step === undefined ? undefined : { run, step };
}
