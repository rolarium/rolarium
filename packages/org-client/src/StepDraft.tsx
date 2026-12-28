// oxlint-disable effecttsgo/global-timers -- Plain React, outside T3 Code's Effect runtime.
import { useCallback, useEffect, useRef, useState } from "react";

import { callWorkflows } from "./account";
import { ErrorText, FIELD_CLASS, PRIMARY_CLASS, SECONDARY_CLASS } from "./form";
import type { Role } from "./roles";
import { MAX_ANSWER_LENGTH, messageOf, publishingProblem, TooLong } from "./workflowText";

/** What `server/src/conversationRoutes.ts` of the platform repository answers. */
interface Step {
  readonly position: number;
  readonly open: boolean;
  readonly title: string;
  readonly project: { readonly name: string } | null;
  readonly draft: string;
  readonly draftVersion: number;
  readonly rejection: { readonly title: string; readonly comment: string } | null;
  readonly missing: ReadonlyArray<string>;
  /** Only for a task written without a workflow, which this person creates. */
  readonly creation?: Creation;
}

interface Creation {
  readonly created: {
    readonly id: string;
    readonly title: string;
    readonly url: string | null;
    readonly place: string;
  } | null;
  /** The place was asked and did not answer: the text cannot change until it does. */
  readonly uncertain: boolean;
  /** The preview is of the draft before the last save. */
  readonly isOld?: boolean;
  readonly preview: {
    /** Null when the project has no place for tasks. */
    readonly place: string | null;
    readonly title: string;
    readonly markdown: string;
  } | null;
}

/** Often enough to see the agent's draft appear while it works. */
const POLL_MS = 3_000;
const PAUSE_MS = 1_000;
const RETRY_MS = 5_000;
const UNCERTAIN = { error: "not_created", problem: "unreachable" };

/**
 * The draft of a step, which the agent and the person both write. Each save names the version it
 * starts from: the server refuses one that would undo a change nobody has seen here.
 */
export function StepDraft({
  role,
  run,
  step: stepId,
  onHandedIn,
}: {
  readonly role: Role;
  readonly run: string;
  readonly step: string;
  readonly onHandedIn?: () => void;
}) {
  const [step, setStep] = useState<Step>();
  /** What the person typed and nobody saved yet, with the version it starts from. */
  const [edit, setEdit] = useState<{ readonly text: string; readonly basedOn: number }>();
  const [unsaved, setUnsaved] = useState<{ readonly attempts: number; readonly why: string }>();
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [unreachable, setUnreachable] = useState<string>();
  /** An answer to an older question must not undo a newer one. */
  const latest = useRef(0);
  const key = { role: role.id, run, step: stepId };

  const reload = useCallback(async () => {
    const question = ++latest.current;
    const answer = await callWorkflows({ role: role.id, run, step: stepId, call: "conversation" });
    if (question !== latest.current) return;
    if (answer.status === 200) setStep(answer.body as Step);
    setUnreachable(answer.status === 200 ? undefined : messageOf(answer));
  }, [role.id, run, stepId]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Reads from the company server, which cannot tell the page that the agent saved.
  useEffect(() => {
    const ask = () => {
      if (!document.hidden) void reload();
    };
    ask();
    const timer = setInterval(ask, POLL_MS);
    document.addEventListener("visibilitychange", ask);
    return () => {
      latest.current++;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", ask);
    };
  }, [reload]);

  const text = edit?.text ?? step?.draft ?? "";
  const tooLong = text.length > MAX_ANSWER_LENGTH;
  const conflict = edit !== undefined && step !== undefined && step.draftVersion > edit.basedOn;
  const canSave = edit !== undefined && step?.open === true && !conflict && !tooLong && !sending;

  const save = async ({ text: content, basedOn }: NonNullable<typeof edit>) => {
    // What was asked before this save would show the draft as it was.
    const question = ++latest.current;
    const answer = await callWorkflows({ ...key, call: "draft", basedOn, content });
    const failed = answer.status !== 200 && answer.status !== 409;
    setUnsaved((current) =>
      failed ? { attempts: (current?.attempts ?? 0) + 1, why: messageOf(answer) } : undefined,
    );
    // After a refusal, what is there now tells whether someone else wrote or the step closed.
    if (answer.status !== 200) return void reload();
    const { version, missing } = answer.body as {
      readonly version: number;
      readonly missing: ReadonlyArray<string>;
    };
    if (question === latest.current) {
      setStep(
        (current) =>
          current && {
            ...current,
            draft: content,
            draftVersion: version,
            missing,
            ...(current.creation && { creation: { ...current.creation, isOld: true } }),
          },
      );
    }
    // The person may have gone on typing meanwhile.
    setEdit((current) =>
      current === undefined || current.text === content
        ? undefined
        : { ...current, basedOn: version },
    );
    // Only the server composes the preview of a task.
    if (step?.creation) void reload();
  };
  const saveLater = useRef(save);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The timer below must call the latest render's function without restarting for it.
  useEffect(() => {
    saveLater.current = save;
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Saves on the company server once the person pauses.
  useEffect(() => {
    if (!canSave) return;
    const pause = unsaved === undefined ? PAUSE_MS : RETRY_MS;
    const timer = setTimeout(() => void saveLater.current(edit), pause);
    return () => clearTimeout(timer);
  }, [canSave, edit, unsaved]);

  const handIn = async (position: number) => {
    setSending(true);
    setProblem(undefined);
    const answer = await callWorkflows({
      role: role.id,
      call: "answer",
      run,
      position,
      outcome: "done",
      result: text,
    });
    setSending(false);
    if (answer.status === 204) {
      setEdit(undefined);
      onHandedIn?.();
    } else setProblem(messageOf(answer));
    void reload();
  };

  const create = async (version: number) => {
    setSending(true);
    setProblem(undefined);
    const answer = await callWorkflows({ role: role.id, call: "create-task", run, version });
    await reload();
    setSending(false);
    if (answer.status !== 201) setProblem(messageOf(answer));
  };

  if (!step) return unreachable ? <ErrorText>{unreachable}</ErrorText> : null;
  const { rejection, missing, open, creation, draftVersion } = step;
  if (creation?.created) {
    const { id, title, url, place } = creation.created;
    return (
      <p role="status" className="text-sm">
        Created in {place}:{" "}
        {url ? (
          <a href={url} target="_blank" rel="noreferrer" className="underline">
            {title}
          </a>
        ) : (
          title
        )}{" "}
        <span className="text-muted-foreground">({id})</span>
      </p>
    );
  }
  if (creation?.uncertain) {
    return (
      <div className="flex flex-col gap-3">
        <p className="max-h-80 overflow-y-auto rounded-md bg-muted px-3 py-2 text-sm whitespace-pre-wrap">
          {step.draft}
        </p>
        <ErrorText>
          {sending
            ? "Creating the task…"
            : (problem ?? messageOf({ status: 422, body: UNCERTAIN }))}
        </ErrorText>
        <button
          type="button"
          className={`${PRIMARY_CLASS} self-start`}
          disabled={sending}
          onClick={() => void create(draftVersion)}
        >
          Try again
        </button>
      </div>
    );
  }
  if (!open) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        This step is closed. If someone sends it back, you can go on here.
      </p>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {rejection ? (
        <div className="rounded-md border border-border px-3 py-2 text-sm">
          <p className="font-medium">Sent back: {rejection.title}</p>
          {rejection.comment ? (
            <p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap">{rejection.comment}</p>
          ) : null}
        </div>
      ) : null}
      <label className="flex min-h-0 flex-1 flex-col gap-1.5 text-sm font-medium">
        <span className="sr-only">Draft</span>
        <textarea
          rows={12}
          className={`${FIELD_CLASS} min-h-40 flex-1 resize-none font-mono font-normal`}
          placeholder="Empty for now. The agent writes here, and so can you."
          value={text}
          readOnly={sending}
          onChange={(event) => {
            const { value } = event.currentTarget;
            setEdit((current) => ({
              text: value,
              basedOn: current?.basedOn ?? step.draftVersion,
            }));
          }}
        />
      </label>
      {conflict ? (
        <div role="alert" className="flex flex-col gap-2 text-sm">
          <p>The draft changed while you were writing. Which one do you keep?</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={SECONDARY_CLASS} onClick={() => setEdit(undefined)}>
              The new one
            </button>
            <button
              type="button"
              className={SECONDARY_CLASS}
              onClick={() => setEdit({ text, basedOn: step.draftVersion })}
            >
              Mine
            </button>
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          {edit === undefined ? (text ? "Saved." : "") : "Saving…"}{" "}
          {missing.length > 0 ? `Still to write: ${missing.join(", ")}.` : ""}
        </p>
      )}
      {tooLong ? <TooLong what="Draft" text={text} /> : null}
      {edit && unsaved ? (
        <ErrorText>Not saved yet. {unsaved.why}</ErrorText>
      ) : unreachable ? (
        <ErrorText>{unreachable}</ErrorText>
      ) : null}
      {problem ? <ErrorText>{problem}</ErrorText> : null}
      {creation?.preview ? (
        <>
          {creation.preview.place === null ? (
            <ErrorText>{publishingProblem("no_destination")}</ErrorText>
          ) : missing.length === 0 ? (
            <details className="shrink-0 rounded-md border border-border px-3 py-2 text-sm">
              <summary className="cursor-default rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
                What others will see{" "}
                <span className="text-muted-foreground">· {creation.preview.place}</span>
              </summary>
              <p className="mt-3 font-medium">{creation.preview.title}</p>
              <p className="mt-1 max-h-60 overflow-y-auto whitespace-pre-wrap">
                {creation.preview.markdown}
              </p>
            </details>
          ) : null}
          <button
            type="button"
            className={`${PRIMARY_CLASS} self-start`}
            // It creates what was saved and shown, so not while the person is still typing.
            disabled={
              sending ||
              edit !== undefined ||
              creation.isOld === true ||
              missing.length > 0 ||
              creation.preview.place === null
            }
            onClick={() => void create(draftVersion)}
          >
            Create the task
          </button>
        </>
      ) : (
        <button
          type="button"
          className={`${PRIMARY_CLASS} self-start`}
          disabled={sending || conflict || tooLong || !text.trim()}
          onClick={() => void handIn(step.position)}
        >
          Hand in
        </button>
      )}
    </div>
  );
}
