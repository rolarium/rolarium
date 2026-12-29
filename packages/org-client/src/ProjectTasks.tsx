import { WORK_STEP } from "@rolarium/policy/step-thread";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";

import { callWorkflows } from "./account";
import { ErrorText, FIELD_CLASS, PRIMARY_CLASS, SECONDARY_CLASS } from "./form";
import { type Found, type Repository, TitleLink, useAsked } from "./ProjectCode";
import { repositoryHref, type Role } from "./roles";
import { type OpenStep, type ProjectChoice, ProjectField, usePolled } from "./workflows";
import { messageOf } from "./workflowText";

/** What `server/src/taskWork.ts` of the platform repository answers. */
interface TaskProject extends ProjectChoice {
  readonly repositories: ReadonlyArray<Repository>;
}

interface Work {
  readonly id: string;
  readonly project: ProjectChoice;
  /** The id of the task in the product that keeps it. */
  readonly task: string;
  readonly title: string;
  readonly url: string | null;
  /** Empty when the project had no code. */
  readonly repository: string;
}

interface Tasks {
  readonly tasks: ReadonlyArray<Found & { readonly status?: string }>;
  readonly more: boolean;
}

const SMALL = "text-sm text-muted-foreground";

/** The tasks of the person's projects, to carry out with the agent (company ADR 0024). */
export function ProjectTasks({
  role,
  title,
  onOpenStep,
}: {
  readonly role: Role;
  readonly title: string;
  readonly onOpenStep: OpenStep;
}) {
  const router = useRouter();
  const { data, error, reload } = usePolled<{
    readonly projects: ReadonlyArray<TaskProject>;
    readonly work: ReadonlyArray<Work>;
  }>(role.id, "work");
  const [projectId, setProjectId] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  /** One that a task needs and this computer does not have. */
  const [missing, setMissing] = useState<Repository>();
  const projects = data?.projects ?? [];
  const project = projects.length === 1 ? projects[0] : projects.find(({ id }) => id === projectId);

  const start = async (about: TaskProject, task: string, repository: Repository | undefined) => {
    setBusy(true);
    setProblem(undefined);
    setMissing(undefined);
    const answer = await callWorkflows({
      role: role.id,
      call: "start-work",
      project: about.id,
      task,
      repository: repository?.id,
    });
    if (answer.status === 201) {
      const { id: run, startedAt } = answer.body as { id: string; startedAt: string };
      const opened = await onOpenStep({
        run,
        step: WORK_STEP,
        title: task,
        openedAt: startedAt,
        repository: repository?.url,
      }).catch(() => false);
      if (opened === "no-repository") setMissing(repository);
      else if (!opened) setProblem("The chat did not open. Try again.");
      void reload();
    } else setProblem(messageOf(answer));
    setBusy(false);
  };
  const resume = (work: Work) => {
    const about = projects.find(({ id }) => id === work.project.id);
    const repository = about?.repositories.find(({ id }) => id === work.repository);
    if (about && (repository || !work.repository)) return start(about, work.task, repository);
    setProblem("The project no longer has this repository or its tasks. Ask a project admin.");
    return undefined;
  };
  const finish = async (work: Work) => {
    setBusy(true);
    setProblem(undefined);
    const answer = await callWorkflows({ role: role.id, call: "finish-work", run: work.id });
    if (answer.status !== 204) setProblem(messageOf(answer));
    await reload();
    setBusy(false);
  };

  return (
    <>
      <header>
        <p className={SMALL}>{role.label}</p>
        <h1 className="mt-1 text-2xl font-semibold">{title}</h1>
      </header>
      {error ? <ErrorText>{error}</ErrorText> : null}
      {problem ? <ErrorText>{problem}</ErrorText> : null}
      {missing ? (
        <div role="alert" className="flex flex-col gap-3 rounded-md border border-border p-3">
          <p className="text-sm">
            You do not have {missing.name} on this computer. Clone it, then come back here and
            continue the task.
          </p>
          <button
            type="button"
            className={`${PRIMARY_CLASS} self-start`}
            onClick={() => router.history.push(repositoryHref(missing.url))}
          >
            Clone {missing.name}
          </button>
        </div>
      ) : null}
      {data && data.work.length > 0 ? (
        <section aria-label="In progress" className="flex flex-col gap-3">
          <h2 className="font-medium">In progress</h2>
          <ul className="divide-y divide-border border-y border-border">
            {data.work.map((work) => (
              <li key={work.id} className="flex flex-wrap items-center gap-3 px-2 py-3 text-sm">
                <span className="min-w-0 flex-1 break-words">
                  <TitleLink {...work} />{" "}
                  <span className="text-muted-foreground">
                    · {[work.task, work.project.name, work.repository].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <button
                  type="button"
                  className={PRIMARY_CLASS}
                  aria-label={`Continue ${work.title}`}
                  disabled={busy}
                  onClick={() => void resume(work)}
                >
                  Continue
                </button>
                <button
                  type="button"
                  className={SECONDARY_CLASS}
                  aria-label={`Take ${work.title} off the list`}
                  disabled={busy}
                  onClick={() => void finish(work)}
                >
                  Take off the list
                </button>
              </li>
            ))}
          </ul>
          <p className={SMALL}>
            Taking a task off the list does not change it where your team tracks work.
          </p>
        </section>
      ) : null}
      {data && projects.length === 0 ? (
        <p className={SMALL}>
          None of your projects has a place for tasks. Ask a project admin to connect one.
        </p>
      ) : null}
      <ProjectField projects={projects} value={project?.id ?? ""} onChange={setProjectId} />
      {project ? (
        <TaskList
          key={project.id}
          role={role}
          project={project}
          busy={busy}
          onStart={(task, repository) => void start(project, task, repository)}
        />
      ) : null}
    </>
  );
}

function TaskList({
  role,
  project,
  busy,
  onStart,
}: {
  readonly role: Role;
  readonly project: TaskProject;
  readonly busy: boolean;
  readonly onStart: (task: string, repository: Repository | undefined) => void;
}) {
  const { repositories } = project;
  const [text, setText] = useState("");
  const [repositoryId, setRepositoryId] = useState("");
  const found = useAsked<Tasks>((ask) =>
    ask(callWorkflows({ role: role.id, call: "find-tasks", project: project.id, search: "" })),
  );
  const repository =
    repositories.length === 1
      ? repositories[0]
      : repositories.find(({ id }) => id === repositoryId);
  const mustChoose = repositories.length > 1 && !repository;
  return (
    <section aria-label={project.name} className="flex flex-col gap-3">
      <h2 className="font-medium">{project.name}</h2>
      {repositories.length > 1 ? (
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Repository to work in
          <select
            className={FIELD_CLASS}
            value={repository?.id ?? ""}
            onChange={(event) => setRepositoryId(event.currentTarget.value)}
          >
            <option value="" disabled>
              Choose a repository
            </option>
            {repositories.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className={SMALL}>
          {repository
            ? `You work in ${repository.name}.`
            : "This project has no repository, so the chat opens without code."}
        </p>
      )}
      <form
        className="flex gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const about = { role: role.id, project: project.id, search: text };
          void found.ask(callWorkflows({ ...about, call: "find-tasks" }));
        }}
      >
        <input
          type="search"
          aria-label="Search the project's tasks"
          placeholder="Search the project's tasks"
          maxLength={200}
          className={FIELD_CLASS}
          value={text}
          onChange={(event) => setText(event.currentTarget.value)}
        />
        <button type="submit" className={SECONDARY_CLASS}>
          Search
        </button>
      </form>
      {found.problem ? <ErrorText>{found.problem}</ErrorText> : null}
      {found.asking && !found.data ? <p className={SMALL}>Loading…</p> : null}
      {found.data?.tasks.length === 0 ? <p className={SMALL}>No tasks found.</p> : null}
      <ul className="divide-y divide-border">
        {found.data?.tasks.map((task) => (
          <li key={task.id} className="flex items-center gap-3 px-2 py-3 text-sm">
            <span className="min-w-0 flex-1 break-words">
              <TitleLink {...task} />{" "}
              <span className="text-muted-foreground">
                · {[task.id, task.status].filter(Boolean).join(" · ")}
              </span>
            </span>
            <button
              type="button"
              className={SECONDARY_CLASS}
              aria-label={`Start ${task.title}`}
              disabled={busy || mustChoose}
              onClick={() => onStart(task.id, repository)}
            >
              Start
            </button>
          </li>
        ))}
      </ul>
      {found.data?.more ? <p className={SMALL}>There are more: search to find them.</p> : null}
    </section>
  );
}
