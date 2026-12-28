// oxlint-disable effecttsgo/global-timers, effecttsgo/global-date -- Plain React, outside T3 Code's Effect runtime.
import { useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";

import { callWorkflows } from "./account";
import type { WorkflowAnswer, WorkflowCall } from "./accountContract";
import {
  BackButton,
  ErrorText,
  FIELD_CLASS,
  Fields,
  isIncomplete,
  PRIMARY_CLASS,
  SECONDARY_CLASS,
  type Values,
} from "./form";
import type { ButtonField, RoleButton } from "./roleConfig";
import { draftHref, MAX_PROMPT_LENGTH, type Role } from "./roles";

/** What `server/src/workflows.ts` of the platform repository answers. */
interface Startable {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly fields: ReadonlyArray<ButtonField>;
}

interface Task {
  readonly runId: string;
  readonly position: number;
  readonly workflow: string;
  readonly type: "chat" | "approval";
  readonly title: string;
  readonly content: string;
  readonly openedAt: string;
  /** An approval someone else must give. */
  readonly ownWork: boolean;
}

type Outcome = "done" | "approved" | "rejected";

interface Run {
  readonly id: string;
  readonly name: string;
  readonly status: "running" | "completed" | "cancelled" | "failed";
  readonly startedAt: string;
}

interface RunStep {
  readonly position: number;
  readonly title: string;
  readonly outcome: Outcome | null;
  readonly result: string | null;
}

/** The limit the company server puts on what a person writes. */
const MAX_ANSWER_LENGTH = 20_000;
const POLL_MS = 15_000;
/** The server opens the next step a moment after an answer. */
const NEXT_STEP_MS = 1_500;

const OUTCOMES: Record<Outcome, string> = {
  done: "Handed in",
  approved: "Approved",
  rejected: "Rejected",
};
const STATUSES: Record<Run["status"], string> = {
  running: "In progress",
  completed: "Completed",
  cancelled: "Cancelled",
  failed: "Stopped by an error",
};

const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });
const formatDate = (value: string) => dateFormat.format(new Date(value));

function messageOf({ status, body }: WorkflowAnswer): string {
  if (status === 0) return "The company server did not answer. Try again.";
  const { error, missing } = (body ?? {}) as {
    readonly error?: unknown;
    readonly missing?: ReadonlyArray<string>;
  };
  switch (error) {
    case "closed":
      return "This step is already closed.";
    case "incomplete":
      return `Not complete yet. Still to write: ${missing?.join(", ")}.`;
    case "own_work":
      return "Someone else must approve this: you started it or worked on it.";
    case "not_found":
      return "This is no longer available for your role.";
    default:
      return "Something went wrong. Try again.";
  }
}

/** Asks as the role shown, now, every few seconds and when the window comes back in front. */
function usePolled<T>(role: string, call: "list" | "tasks" | "runs") {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  /** An answer to an older question must not undo a newer one. */
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const question = ++latest.current;
    const answer = await callWorkflows({ role, call });
    if (question !== latest.current) return;
    if (answer.status === 200) setData(answer.body as T);
    setError(answer.status === 200 ? undefined : messageOf(answer));
  }, [role, call]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Reads from the company server, which cannot tell the page about a new step.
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
  return { data, error, reload };
}

/** What a button that starts a workflow opens. */
export function StartWorkflow({
  role,
  button,
  workflowId,
  onBack,
}: {
  readonly role: Role;
  readonly button: RoleButton;
  readonly workflowId: string;
  readonly onBack: () => void;
}) {
  const router = useRouter();
  const { data, error, reload } = usePolled<{ readonly startable: ReadonlyArray<Startable> }>(
    role.id,
    "list",
  );
  const [values, setValues] = useState<Values>({});
  const [state, setState] = useState<"editing" | "sending" | "started">("editing");
  const [problem, setProblem] = useState<string>();
  const workflow = data?.startable.find(({ id }) => id === workflowId);
  const tasks = role.screens.find(({ content }) => content === "workflow-tasks");
  const fields = workflow?.fields ?? [];
  const tooLong = fields.find(({ id }) => (values[id]?.length ?? 0) > MAX_ANSWER_LENGTH);

  const start = async ({ id, version }: Startable) => {
    setState("sending");
    setProblem(undefined);
    const input = Object.fromEntries(fields.map((field) => [field.id, values[field.id] ?? ""]));
    const call: WorkflowCall = { role: role.id, call: "start", workflow: id, version, input };
    const answer = await callWorkflows(call);
    if (answer.status === 201) return setState("started");
    setState("editing");
    if (answer.status === 409) {
      setProblem("The workflow has just changed. Check the fields and start it again.");
      void reload();
    } else if (answer.status === 0) {
      setProblem(
        "The company server did not answer, and the workflow may have started. Check what you started before trying again.",
      );
    } else setProblem(messageOf(answer));
  };

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (workflow && state === "editing" && !tooLong) void start(workflow);
      }}
    >
      <BackButton onBack={onBack} />
      <header>
        <h1 className="text-2xl font-semibold">{button.label}</h1>
        {button.description ? (
          <p className="mt-1 text-sm text-muted-foreground">{button.description}</p>
        ) : null}
      </header>
      {state === "started" ? (
        <>
          <p role="status" className="text-sm">
            Started. Each step now goes to the people who do it.
          </p>
          {tasks ? (
            <button
              type="button"
              className={`${PRIMARY_CLASS} self-start`}
              onClick={() => router.history.push(tasks.path)}
            >
              Open {tasks.label}
            </button>
          ) : null}
        </>
      ) : workflow ? (
        <>
          <Fields
            fields={fields}
            values={values}
            onChange={(id, value) => setValues((current) => ({ ...current, [id]: value }))}
          />
          {tooLong ? <TooLong what={tooLong.label} text={values[tooLong.id]!} /> : null}
          {problem ? <ErrorText>{problem}</ErrorText> : null}
          <button
            type="submit"
            disabled={state === "sending" || isIncomplete(fields, values) || tooLong !== undefined}
            className={`${PRIMARY_CLASS} self-start`}
          >
            Start
          </button>
        </>
      ) : error ? (
        <ErrorText>{error}</ErrorText>
      ) : data ? (
        <p className="text-sm text-muted-foreground">
          Your role cannot start this workflow. Ask your admin.
        </p>
      ) : null}
    </form>
  );
}

function TooLong({ what, text }: { readonly what: string; readonly text: string }) {
  return (
    <ErrorText>
      “{what}” is too long: remove at least {text.length - MAX_ANSWER_LENGTH} characters.
    </ErrorText>
  );
}

/** The steps waiting for the role, and what the person started. */
export function WorkflowTasks({ role, title }: { readonly role: Role; readonly title: string }) {
  const tasks = usePolled<{ readonly tasks: ReadonlyArray<Task>; readonly more: boolean }>(
    role.id,
    "tasks",
  );
  const runs = usePolled<{ readonly runs: ReadonlyArray<Run>; readonly more: boolean }>(
    role.id,
    "runs",
  );
  const { reload: reloadTasks } = tasks;
  const { reload: reloadRuns } = runs;
  const changed = () => {
    const reload = () => {
      void reloadTasks();
      void reloadRuns();
    };
    reload();
    setTimeout(reload, NEXT_STEP_MS);
  };
  return (
    <>
      <header>
        <p className="text-sm text-muted-foreground">{role.label}</p>
        <h1 className="mt-1 text-2xl font-semibold">{title}</h1>
      </header>
      <section aria-label="Waiting for your role" className="flex flex-col gap-4">
        <h2 className="font-medium">Waiting for your role</h2>
        {tasks.error ? <ErrorText>{tasks.error}</ErrorText> : null}
        {tasks.data?.tasks.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing is waiting.</p>
        ) : null}
        {tasks.data?.tasks.map((task) => (
          <TaskCard
            key={`${task.runId}/${task.position}`}
            role={role}
            task={task}
            onAnswered={changed}
          />
        ))}
        {tasks.data?.more ? (
          <p className="text-sm text-muted-foreground">
            More steps are waiting. They appear as these are done.
          </p>
        ) : null}
      </section>
      <section aria-label="Started by you" className="flex flex-col gap-4">
        <h2 className="font-medium">Started by you</h2>
        {runs.error ? <ErrorText>{runs.error}</ErrorText> : null}
        {runs.data?.runs.length === 0 ? (
          <p className="text-sm text-muted-foreground">You have not started any workflow.</p>
        ) : null}
        {runs.data && runs.data.runs.length > 0 ? (
          <ul className="divide-y divide-border border-y border-border">
            {runs.data.runs.map((run) => (
              <li key={run.id}>
                <RunRow role={role} run={run} onCancelled={changed} />
              </li>
            ))}
          </ul>
        ) : null}
        {runs.data?.more ? (
          <p className="text-sm text-muted-foreground">Only the latest ones are shown.</p>
        ) : null}
      </section>
    </>
  );
}

function TaskCard({
  role,
  task,
  onAnswered,
}: {
  readonly role: Role;
  readonly task: Task;
  readonly onAnswered: () => void;
}) {
  const router = useRouter();
  const [result, setResult] = useState("");
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [copied, setCopied] = useState(false);
  const { runId: run, position, type, content } = task;
  const isChat = type === "chat";
  const label = isChat ? "Result" : "Comment";
  const tooLong = result.length > MAX_ANSWER_LENGTH;

  const answer = async (outcome: Outcome) => {
    setSending(true);
    setProblem(undefined);
    const call: WorkflowCall = {
      role: role.id,
      call: "answer",
      run,
      position,
      outcome,
      result,
    };
    const sent = await callWorkflows(call);
    if (sent.status !== 204) {
      setSending(false);
      setProblem(messageOf(sent));
    }
    // Once answered it leaves the list: until then nobody can answer twice.
    onAnswered();
  };

  return (
    <article
      aria-label={task.title}
      className="flex flex-col gap-4 rounded-lg border border-border p-4"
    >
      <header>
        <h3 className="font-medium">{task.title}</h3>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {task.workflow} · {formatDate(task.openedAt)}
        </p>
      </header>
      <p className="max-h-80 overflow-y-auto rounded-md bg-muted px-3 py-2 text-sm whitespace-pre-wrap">
        {content}
      </p>
      {task.ownWork ? (
        <p className="text-sm text-muted-foreground">
          Someone else must approve this: you started it or worked on it.
        </p>
      ) : (
        <>
          {isChat ? (
            <div className="flex flex-wrap items-center gap-3">
              {content.length <= MAX_PROMPT_LENGTH ? (
                <button
                  type="button"
                  className={SECONDARY_CLASS}
                  onClick={() => router.history.push(draftHref(content))}
                >
                  Open the draft in the chat
                </button>
              ) : (
                <button
                  type="button"
                  className={SECONDARY_CLASS}
                  onClick={() =>
                    void navigator.clipboard.writeText(content).then(
                      () => setCopied(true),
                      () => setProblem("Copying did not work. Select the text and copy it."),
                    )
                  }
                >
                  {copied ? "Copied" : "Copy the request"}
                </button>
              )}
              <p className="text-sm text-muted-foreground">
                {content.length <= MAX_PROMPT_LENGTH
                  ? "Then come back here and paste the result."
                  : "It is long: paste it into a new chat, then paste the result here."}
              </p>
            </div>
          ) : null}
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {label}
            <textarea
              rows={isChat ? 6 : 3}
              className={FIELD_CLASS}
              value={result}
              onChange={(event) => setResult(event.currentTarget.value)}
            />
          </label>
          {tooLong ? <TooLong what={label} text={result} /> : null}
          {problem ? <ErrorText>{problem}</ErrorText> : null}
          <div className="flex flex-wrap gap-3">
            {isChat ? (
              <button
                type="button"
                className={PRIMARY_CLASS}
                disabled={sending || tooLong || !result.trim()}
                onClick={() => void answer("done")}
              >
                Hand in
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className={PRIMARY_CLASS}
                  disabled={sending || tooLong}
                  onClick={() => void answer("approved")}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className={SECONDARY_CLASS}
                  disabled={sending || tooLong}
                  onClick={() => void answer("rejected")}
                >
                  Reject
                </button>
              </>
            )}
          </div>
        </>
      )}
    </article>
  );
}

function RunRow({
  role,
  run,
  onCancelled,
}: {
  readonly role: Role;
  readonly run: Run;
  readonly onCancelled: () => void;
}) {
  const [steps, setSteps] = useState<ReadonlyArray<RunStep>>();
  const [problem, setProblem] = useState<string>();
  const [confirming, setConfirming] = useState(false);
  const load = async () => {
    const answer = await callWorkflows({ role: role.id, call: "run", run: run.id });
    setProblem(answer.status === 200 ? undefined : messageOf(answer));
    if (answer.status === 200) {
      setSteps((answer.body as { readonly tasks: ReadonlyArray<RunStep> }).tasks);
    }
  };
  const cancel = async () => {
    setConfirming(false);
    const answer = await callWorkflows({ role: role.id, call: "cancel", run: run.id });
    setProblem(answer.status === 204 ? undefined : messageOf(answer));
    onCancelled();
  };
  return (
    <details
      className="px-2 py-3 text-sm"
      onToggle={(event) => {
        if (event.currentTarget.open) void load();
      }}
    >
      <summary className="cursor-default rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="font-medium">{run.name}</span>{" "}
        <span className="text-muted-foreground">
          · {STATUSES[run.status]} · {formatDate(run.startedAt)}
        </span>
      </summary>
      <div className="mt-3 flex flex-col gap-3">
        {problem ? <ErrorText>{problem}</ErrorText> : null}
        <ol className="flex flex-col gap-3">
          {steps?.map((step) => (
            <li key={step.position}>
              {step.title}{" "}
              <span className="text-muted-foreground">
                ·{" "}
                {step.outcome
                  ? OUTCOMES[step.outcome]
                  : run.status === "running"
                    ? "Waiting"
                    : "Not done"}
              </span>
              {step.result ? (
                <p className="mt-1 max-h-60 overflow-y-auto rounded-md bg-muted px-3 py-2 whitespace-pre-wrap">
                  {step.result}
                </p>
              ) : null}
            </li>
          ))}
        </ol>
        {run.status !== "running" && run.status !== "failed" ? null : confirming ? (
          <div className="flex flex-wrap items-center gap-3">
            <span>Cancel this workflow? It cannot be resumed.</span>
            <button type="button" className={SECONDARY_CLASS} onClick={() => void cancel()}>
              Cancel the workflow
            </button>
            <button type="button" className={SECONDARY_CLASS} onClick={() => setConfirming(false)}>
              Keep it
            </button>
          </div>
        ) : (
          <button
            type="button"
            className={`${SECONDARY_CLASS} self-start`}
            onClick={() => setConfirming(true)}
          >
            Cancel
          </button>
        )}
      </div>
    </details>
  );
}
