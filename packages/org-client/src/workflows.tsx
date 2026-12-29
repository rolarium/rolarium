// oxlint-disable effecttsgo/global-timers, effecttsgo/global-date -- Plain React, outside T3 Code's Effect runtime.
import { useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";

import { callWorkflows } from "./account";
import type { WorkflowCall } from "./accountContract";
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
import type { Role } from "./roles";
import { StepDraft } from "./StepDraft";
import { MAX_ANSWER_LENGTH, messageOf, publishingProblem, TooLong } from "./workflowText";

/** What `server/src/workflows.ts` of the platform repository answers. */
interface Startable {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly fields: ReadonlyArray<ButtonField>;
  /** Templates of the documents it can be about. Absent from an older server. */
  readonly about?: ReadonlyArray<string>;
}

interface DocumentLink {
  readonly title: string;
  readonly url: string | null;
}

/** A published document that a new run can be about. */
interface Published {
  readonly run: string;
  readonly template: string;
  /** The id of its project. */
  readonly project: string;
  readonly title: string;
  readonly publishedAt: string;
  /** What was already published about it. */
  readonly related: ReadonlyArray<DocumentLink & { readonly run: string }>;
}

/** A published document that a new run can change. */
interface Changeable {
  readonly run: string;
  readonly workflow: string;
  readonly project: string;
  readonly title: string;
  readonly publishedAt: string;
  /** Absent from an older server, as is what it is about. */
  readonly projectId?: string;
  readonly about?: string | null;
}

export interface ProjectChoice {
  readonly id: string;
  readonly name: string;
}

/** What T3 Code needs to open the conversation about a step. */
export interface StepToOpen {
  readonly run: string;
  readonly step: string;
  readonly title: string;
  readonly openedAt: string;
  /** The address of the code to open it in. Without one, it opens outside any code. */
  readonly repository?: string | undefined;
}

/** `no-repository`: this computer does not have the code. */
export type OpenStep = (step: StepToOpen) => Promise<boolean | "no-repository">;

interface Task {
  readonly runId: string;
  readonly position: number;
  readonly stepId: string;
  readonly project: string | null;
  readonly workflow: string;
  readonly type: "chat" | "approval";
  readonly title: string;
  readonly content: string;
  readonly openedAt: string;
  /** An approval someone else must give. */
  readonly ownWork: boolean;
  /** The document it is about, if any. */
  readonly about?: DocumentLink | null;
  /** What the server publishes after the approval. */
  readonly previews: ReadonlyArray<{
    /** One of the tasks to create, and not a document. */
    readonly task: boolean;
    /** Null when it is complete. */
    readonly view: string | null;
    readonly place: string;
    readonly title: string;
    readonly markdown: string;
  }>;
}

type Outcome = "done" | "approved" | "rejected";

interface Run {
  readonly id: string;
  readonly name: string;
  readonly status: "running" | "not_published" | "completed" | "cancelled" | "failed";
  readonly startedAt: string;
}

interface RunStep {
  readonly position: number;
  readonly title: string;
  readonly outcome: Outcome | null;
  readonly result: string | null;
}

interface Publication {
  readonly position: number;
  readonly step: string;
  readonly task: boolean;
  readonly view: string | null;
  /** Null when there was none. */
  readonly place: string | null;
  readonly problem: string | null;
  readonly title: string | null;
  readonly url: string | null;
  /** What it is called there. */
  readonly document: string | null;
}

interface RunDetails {
  readonly tasks: ReadonlyArray<RunStep>;
  readonly publications: ReadonlyArray<Publication>;
}

const viewName = (view: string | null) => (view === null ? "Complete document" : `View “${view}”`);

const POLL_MS = 15_000;
/** The server opens the next step a moment after an answer. */
const NEXT_STEP_MS = 1_500;
/** For the first step of a run, which the person who starts it is often the one to do. */
const FIRST_STEP_MS = 400;
const FIRST_STEP_ATTEMPTS = 10;

const OUTCOMES: Record<Outcome, string> = {
  done: "Handed in",
  approved: "Approved",
  rejected: "Rejected",
};
const STATUSES: Record<Run["status"], string> = {
  running: "In progress",
  not_published: "Not published",
  completed: "Completed",
  cancelled: "Cancelled",
  failed: "Stopped by an error",
};

const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });
const formatDate = (value: string) => dateFormat.format(new Date(value));

/** Asks as the role shown, now, every few seconds and when the window comes back in front. */
export function usePolled<T>(
  role: string,
  call: "list" | "tasks" | "runs" | "task-templates" | "repositories" | "work",
) {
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

/** The step to write that a run just started has for this role, once the server opens it. */
async function findFirstStep(role: string, run: string): Promise<StepToOpen | undefined> {
  for (let attempt = 0; attempt < FIRST_STEP_ATTEMPTS; attempt++) {
    const { status, body } = await callWorkflows({ role, call: "tasks" });
    const { tasks } =
      status === 200 ? (body as { readonly tasks: ReadonlyArray<Task> }) : { tasks: [] };
    const task = tasks.find(({ runId }) => runId === run);
    if (task) {
      const { stepId: step, title, openedAt } = task;
      return task.type === "chat" ? { run, step, title, openedAt } : undefined;
    }
    await new Promise((resolve) => setTimeout(resolve, FIRST_STEP_MS));
  }
  return undefined;
}

/** Nothing to choose for someone who is in one project. */
export function ProjectField({
  projects,
  value,
  onChange,
}: {
  readonly projects: ReadonlyArray<ProjectChoice>;
  readonly value: string;
  readonly onChange: (id: string) => void;
}) {
  if (projects.length <= 1) return null;
  return (
    <label className="flex flex-col gap-1.5 text-sm font-medium">
      Project
      <select
        required
        className={FIELD_CLASS}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
      >
        <option value="" disabled>
          Choose a project
        </option>
        {projects.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

const CHANGE_FIELD: ButtonField = {
  id: "request",
  label: "What should change?",
  placeholder: "The agent starts from the published text",
  multiline: true,
};

function DocumentTitle({ title, url }: DocumentLink) {
  return url && /^https?:/.test(url) ? (
    <a className="underline" href={url} target="_blank" rel="noreferrer">
      {title}
    </a>
  ) : (
    title
  );
}

/** The document that a new one is about. The choice is free: not everything starts from another. */
function AboutField({
  documents,
  value,
  onChange,
}: {
  readonly documents: ReadonlyArray<Published>;
  readonly value: string;
  readonly onChange: (run: string) => void;
}) {
  if (documents.length === 0) return null;
  const related = documents.find(({ run }) => run === value)?.related ?? [];
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <label className="flex flex-col gap-1.5 font-medium">
        About
        <select
          className={FIELD_CLASS}
          value={value}
          onChange={(event) => onChange(event.currentTarget.value)}
        >
          <option value="">No document</option>
          {documents.map(({ run, title, publishedAt }) => (
            <option key={run} value={run}>
              {title} · {formatDate(publishedAt)}
            </option>
          ))}
        </select>
      </label>
      <p className="text-muted-foreground">
        The agent reads it first, and the published document links to it.
      </p>
      {related.length > 0 ? (
        <p className="text-muted-foreground">
          Already published about it:{" "}
          {related.map(({ run, title, url }, index) => (
            <span key={run}>
              {index > 0 ? ", " : ""}
              <DocumentTitle title={title} url={url} />
            </span>
          ))}
        </p>
      ) : null}
    </div>
  );
}

/** What a button that starts a workflow opens. */
export function StartWorkflow({
  role,
  button,
  workflowId,
  onBack,
  onOpenStep,
}: {
  readonly role: Role;
  readonly button: RoleButton;
  readonly workflowId: string;
  readonly onBack: () => void;
  readonly onOpenStep: OpenStep;
}) {
  const router = useRouter();
  const { data, error, reload } = usePolled<{
    readonly startable: ReadonlyArray<Startable>;
    readonly projects: ReadonlyArray<ProjectChoice>;
    /** Absent from an older server. */
    readonly changeable?: ReadonlyArray<Changeable>;
    readonly published?: ReadonlyArray<Published>;
  }>(role.id, "list");
  const [values, setValues] = useState<Values>({});
  const [project, setProject] = useState("");
  /** The run that published the document to change. Empty for a new one. */
  const [revises, setRevises] = useState("");
  const [request, setRequest] = useState("");
  /** Undefined until the person chooses: a change then keeps the link it has. */
  const [about, setAbout] = useState<string>();
  const [state, setState] = useState<"editing" | "sending" | "started">("editing");
  const [problem, setProblem] = useState<string>();
  const workflow = data?.startable.find(({ id }) => id === workflowId);
  const tasks = role.screens.find(({ content }) => content === "workflow-tasks");
  const changeable = data?.changeable?.filter((item) => item.workflow === workflowId) ?? [];
  const isChange = revises !== "";
  const fields = workflow?.fields ?? [];
  const projects = data?.projects ?? [];
  const chosen = projects.length === 1 ? projects[0] : projects.find(({ id }) => id === project);
  const changed = changeable.find(({ run }) => run === revises);
  const projectId = isChange ? changed?.projectId : chosen?.id;
  const documents =
    data?.published?.filter(
      ({ template, project: id }) => id === projectId && workflow?.about?.includes(template),
    ) ?? [];
  // A choice made for another project does not count.
  const isListed = (run: string | null | undefined) => documents.some((item) => item.run === run);
  const shownAbout = about ?? changed?.about ?? "";
  const aboutRun = isListed(shownAbout) ? shownAbout : "";
  const noProject = projects.length > 1 && !chosen;
  const asked = isChange ? [CHANGE_FIELD] : fields;
  const answers = isChange ? { [CHANGE_FIELD.id]: request } : values;
  const tooLong = asked.find(({ id }) => (answers[id]?.length ?? 0) > MAX_ANSWER_LENGTH);

  const start = async ({ id, version }: Startable) => {
    setState("sending");
    setProblem(undefined);
    const input = Object.fromEntries(fields.map((field) => [field.id, values[field.id] ?? ""]));
    const common = { role: role.id, workflow: id, version };
    const call: WorkflowCall = isChange
      ? {
          ...common,
          call: "revise",
          revises,
          request,
          about: about === undefined ? undefined : aboutRun || null,
        }
      : {
          ...common,
          call: "start",
          input,
          project: chosen?.id,
          about: aboutRun || undefined,
        };
    const answer = await callWorkflows(call);
    if (answer.status === 201) {
      const { id: run } = answer.body as { readonly id: string };
      const step = await findFirstStep(role.id, run);
      // Opening it leaves this page. Otherwise the step waits in its own screen.
      if (!step || !(await onOpenStep(step).catch(() => false))) setState("started");
      return;
    }
    setState("editing");
    const { error: refusal } = (answer.body ?? {}) as { readonly error?: unknown };
    if (refusal === "not_changeable") {
      setRevises("");
      setProblem(messageOf(answer));
      void reload();
    } else if (answer.status === 409) {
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
          {changeable.length > 0 || isChange ? (
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Document
              <select
                className={FIELD_CLASS}
                value={revises}
                onChange={(event) => {
                  setRevises(event.currentTarget.value);
                  setAbout(undefined);
                }}
              >
                <option value="">New document</option>
                {changeable.map(({ run, title, project: name, publishedAt }) => (
                  <option key={run} value={run}>
                    Change “{title}” · {name} · {formatDate(publishedAt)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {isChange ? null : (
            <ProjectField projects={projects} value={chosen?.id ?? ""} onChange={setProject} />
          )}
          <AboutField documents={documents} value={aboutRun} onChange={setAbout} />
          <Fields
            fields={asked}
            values={answers}
            onChange={(id, value) =>
              isChange ? setRequest(value) : setValues((current) => ({ ...current, [id]: value }))
            }
          />
          {tooLong ? <TooLong what={tooLong.label} text={answers[tooLong.id]!} /> : null}
          {problem ? <ErrorText>{problem}</ErrorText> : null}
          <button
            type="submit"
            disabled={
              state === "sending" ||
              (noProject && !isChange) ||
              isIncomplete(asked, answers) ||
              tooLong !== undefined
            }
            className={`${PRIMARY_CLASS} self-start`}
          >
            {state === "sending" ? "Starting…" : "Start"}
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

/** The steps waiting for the role, and what the person started. */
export function WorkflowTasks({
  role,
  title,
  onOpenStep,
}: {
  readonly role: Role;
  readonly title: string;
  readonly onOpenStep: OpenStep;
}) {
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
            onOpenStep={onOpenStep}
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
            {/* First those that wait for this person to do something. */}
            {[
              ...runs.data.runs.filter(({ status }) => status === "not_published"),
              ...runs.data.runs.filter(({ status }) => status !== "not_published"),
            ].map((run) => (
              <li key={run.id}>
                <RunRow role={role} run={run} onChanged={changed} />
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
  onOpenStep,
}: {
  readonly role: Role;
  readonly task: Task;
  readonly onAnswered: () => void;
  readonly onOpenStep: OpenStep;
}) {
  const { type, content } = task;
  return (
    <article
      aria-label={task.title}
      className="flex flex-col gap-4 rounded-lg border border-border p-4"
    >
      <header>
        <h3 className="font-medium">{task.title}</h3>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {[task.project, task.workflow, formatDate(task.openedAt)].filter(Boolean).join(" · ")}
        </p>
        {task.about ? (
          <p className="mt-0.5 text-sm text-muted-foreground">
            About: <DocumentTitle {...task.about} />
          </p>
        ) : null}
      </header>
      <p className="max-h-80 overflow-y-auto rounded-md bg-muted px-3 py-2 text-sm whitespace-pre-wrap">
        {content}
      </p>
      {task.previews.length > 0 ? <Previews previews={task.previews} /> : null}
      {task.ownWork ? (
        <p className="text-sm text-muted-foreground">
          Someone else must approve this: you started it or worked on it.
        </p>
      ) : type === "chat" ? (
        <WriteStep role={role} task={task} onAnswered={onAnswered} onOpenStep={onOpenStep} />
      ) : (
        <Approval role={role} task={task} onAnswered={onAnswered} />
      )}
    </article>
  );
}

function Previews({ previews }: Pick<Task, "previews">) {
  const heading = previews.every(({ task }) => task)
    ? "Tasks created after approval"
    : "Published after approval";
  return (
    <section aria-label={heading} className="flex flex-col gap-2 text-sm">
      <h4 className="font-medium">{heading}</h4>
      {previews.map(({ task, view, place, title, markdown }) => (
        <details
          key={`${place}/${view}/${title}`}
          className="rounded-md border border-border px-3 py-2"
        >
          <summary className="cursor-default rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {task ? title : viewName(view)} <span className="text-muted-foreground">· {place}</span>
          </summary>
          {task ? null : <p className="mt-3 font-medium">{title}</p>}
          <p className="mt-1 max-h-80 overflow-y-auto whitespace-pre-wrap">{markdown}</p>
        </details>
      ))}
    </section>
  );
}

function WriteStep({
  role,
  task,
  onAnswered,
  onOpenStep,
}: {
  readonly role: Role;
  readonly task: Task;
  readonly onAnswered: () => void;
  readonly onOpenStep: OpenStep;
}) {
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState(false);
  const [writing, setWriting] = useState(false);
  const { runId: run, stepId: step, title, openedAt } = task;
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={PRIMARY_CLASS}
          disabled={opening}
          onClick={() => {
            setOpening(true);
            setFailed(false);
            void onOpenStep({ run, step, title, openedAt })
              .catch(() => false)
              .then((opened) => {
                setOpening(false);
                setFailed(!opened);
              });
          }}
        >
          Write it with the agent
        </button>
        {writing ? null : (
          <button type="button" className={SECONDARY_CLASS} onClick={() => setWriting(true)}>
            Open the draft here
          </button>
        )}
      </div>
      {failed ? <ErrorText>The chat did not open. Try again.</ErrorText> : null}
      {writing ? <StepDraft role={role} run={run} step={step} onHandedIn={onAnswered} /> : null}
    </>
  );
}

function Approval({
  role,
  task,
  onAnswered,
}: {
  readonly role: Role;
  readonly task: Task;
  readonly onAnswered: () => void;
}) {
  const [comment, setComment] = useState("");
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();
  const { runId: run, position } = task;
  const tooLong = comment.length > MAX_ANSWER_LENGTH;

  const answer = async (outcome: "approved" | "rejected") => {
    setSending(true);
    setProblem(undefined);
    const sent = await callWorkflows({
      role: role.id,
      call: "answer",
      run,
      position,
      outcome,
      result: comment,
    });
    if (sent.status !== 204) {
      setSending(false);
      setProblem(messageOf(sent));
    }
    // Once answered it leaves the list: until then nobody can answer twice.
    onAnswered();
  };

  return (
    <>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Comment
        <textarea
          rows={3}
          className={FIELD_CLASS}
          value={comment}
          onChange={(event) => setComment(event.currentTarget.value)}
        />
      </label>
      {tooLong ? <TooLong what="Comment" text={comment} /> : null}
      {problem ? <ErrorText>{problem}</ErrorText> : null}
      <div className="flex flex-wrap gap-3">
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
      </div>
    </>
  );
}

const readRun = (role: string, { id }: Run) => callWorkflows({ role, call: "run", run: id });

function RunRow({
  role,
  run,
  onChanged,
}: {
  readonly role: Role;
  readonly run: Run;
  readonly onChanged: () => void;
}) {
  const [details, setDetails] = useState<RunDetails>();
  const [problem, setProblem] = useState<string>();
  const [confirming, setConfirming] = useState(false);
  const [toggled, setToggled] = useState<boolean>();
  const [retrying, setRetrying] = useState(false);
  // A document that was not published waits for this person: the reason must be in sight.
  const open = toggled ?? run.status === "not_published";
  const { id, status } = run;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Reads from the company server when the row opens and each time the list is read again.
  useEffect(() => {
    if (!open) return;
    let current = true;
    void readRun(role.id, run).then((answer) => {
      if (!current) return;
      setProblem(answer.status === 200 ? undefined : messageOf(answer));
      if (answer.status === 200) setDetails(answer.body as RunDetails);
    });
    return () => {
      current = false;
    };
  }, [open, role.id, run]);
  const publishAgain = async () => {
    setRetrying(true);
    const answer = await callWorkflows({ role: role.id, call: "publish", run: id });
    setRetrying(false);
    // When it is closed, someone else has just asked.
    setProblem([204, 409].includes(answer.status) ? undefined : messageOf(answer));
    onChanged();
  };
  const cancel = async () => {
    setConfirming(false);
    const answer = await callWorkflows({ role: role.id, call: "cancel", run: run.id });
    setProblem(answer.status === 204 ? undefined : messageOf(answer));
    onChanged();
  };
  return (
    <details
      className="px-2 py-3 text-sm"
      open={open}
      onToggle={(event) => setToggled(event.currentTarget.open)}
    >
      <summary className="cursor-default rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="font-medium">{run.name}</span>{" "}
        <span className="text-muted-foreground">
          · {STATUSES[status]} · {formatDate(run.startedAt)}
        </span>
      </summary>
      <div className="mt-3 flex flex-col gap-3">
        {problem ? <ErrorText>{problem}</ErrorText> : null}
        <ol className="flex flex-col gap-3">
          {entriesOf(details).map((entry) =>
            "step" in entry ? (
              <PublicationItem
                key={`${entry.position}/${entry.view}/${entry.document}`}
                publication={entry}
              />
            ) : (
              <li key={entry.position}>
                {entry.title}{" "}
                <span className="text-muted-foreground">
                  ·{" "}
                  {entry.outcome
                    ? OUTCOMES[entry.outcome]
                    : status === "running"
                      ? "Waiting"
                      : "Not done"}
                </span>
                {entry.result ? (
                  <p className="mt-1 max-h-60 overflow-y-auto rounded-md bg-muted px-3 py-2 whitespace-pre-wrap">
                    {entry.result}
                  </p>
                ) : null}
              </li>
            ),
          )}
        </ol>
        {status === "completed" || status === "cancelled" ? null : confirming ? (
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
          <div className="flex flex-wrap gap-3">
            {status === "not_published" ? (
              <button
                type="button"
                className={PRIMARY_CLASS}
                disabled={retrying}
                onClick={() => void publishAgain()}
              >
                Try again
              </button>
            ) : null}
            <button type="button" className={SECONDARY_CLASS} onClick={() => setConfirming(true)}>
              Cancel
            </button>
          </div>
        )}
      </div>
    </details>
  );
}

/** What people did and what the server published, in the order it happened. */
const entriesOf = (details: RunDetails | undefined): ReadonlyArray<RunStep | Publication> =>
  [...(details?.tasks ?? []), ...(details?.publications ?? [])].toSorted(
    (a, b) => a.position - b.position,
  );

function PublicationItem({ publication }: { readonly publication: Publication }) {
  const { step, task, view, place, problem, title, url, document } = publication;
  return (
    <li>
      {step}{" "}
      <span className="text-muted-foreground">
        · {problem !== null ? "Not published" : task ? "Created" : "Published"} ·{" "}
        {[task ? "" : viewName(view), place].filter(Boolean).join(" · ")}
      </span>
      {problem === null ? (
        <p className="mt-1">
          {url && /^https?:/.test(url) ? (
            <a className="underline" href={url} target="_blank" rel="noreferrer">
              {title}
            </a>
          ) : (
            <>
              {title} <span className="text-muted-foreground">({document})</span>
            </>
          )}
        </p>
      ) : (
        <ErrorText>
          {title ? `“${title}”: ` : ""}
          {publishingProblem(problem)}
        </ErrorText>
      )}
    </li>
  );
}
