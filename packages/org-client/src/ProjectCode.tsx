import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { callWorkflows } from "./account";
import type { WorkflowAnswer } from "./accountContract";
import { ErrorText, FIELD_CLASS, PRIMARY_CLASS, SECONDARY_CLASS } from "./form";
import { repositoryHref, type Role } from "./roles";
import { type ProjectChoice, usePolled } from "./workflows";
import { messageOf } from "./workflowText";

/** What `server/src/projectCode.ts` of the platform repository answers. */
export interface Repository {
  readonly id: string;
  readonly name: string;
  readonly url: string;
}

interface CodeProject extends ProjectChoice {
  /** Whether the project has tasks to link. */
  readonly tasks: boolean;
  readonly repositories: ReadonlyArray<Repository>;
}

export interface Found {
  readonly id: string;
  readonly title: string;
  readonly url: string | null;
}

interface Pull extends Found {
  readonly author: string;
}

interface Pulls {
  readonly pulls: ReadonlyArray<Pull>;
  readonly more: boolean;
}

interface Tasks {
  readonly tasks: ReadonlyArray<Found>;
  readonly more: boolean;
}

const SMALL = "text-sm text-muted-foreground";

/** Keeps the latest answer to what the person asked for with a click, or to what a page needs first. */
export function useAsked<T>(
  first?: (ask: (question: Promise<WorkflowAnswer>) => Promise<void>) => void,
) {
  const [data, setData] = useState<T>();
  const [problem, setProblem] = useState<string>();
  const [asking, setAsking] = useState(false);
  const latest = useRef(0);
  const ask = async (question: Promise<WorkflowAnswer>) => {
    const number = ++latest.current;
    setAsking(true);
    setProblem(undefined);
    const answer = await question;
    if (number !== latest.current) return;
    setAsking(false);
    if (answer.status === 200) setData(answer.body as T);
    else setProblem(messageOf(answer));
  };
  const begin = useRef(() => void first?.(ask));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Asks the company server once, when the page that needs the answer appears.
  useEffect(() => {
    begin.current();
  }, []);
  return { data, problem, asking, ask };
}

/** The repositories of the person's projects, and their open pull requests. */
export function ProjectCode({ role, title }: { readonly role: Role; readonly title: string }) {
  const { data, error } = usePolled<{ readonly projects: ReadonlyArray<CodeProject> }>(
    role.id,
    "repositories",
  );
  return (
    <>
      <header>
        <p className={SMALL}>{role.label}</p>
        <h1 className="mt-1 text-2xl font-semibold">{title}</h1>
      </header>
      {error ? <ErrorText>{error}</ErrorText> : null}
      {data?.projects.length === 0 ? (
        <p className={SMALL}>
          None of your projects has a repository. Ask a project admin to connect one.
        </p>
      ) : null}
      {data?.projects.map((project) => (
        <section key={project.id} aria-label={project.name} className="flex flex-col gap-3">
          <h2 className="font-medium">{project.name}</h2>
          <ul className="divide-y divide-border border-y border-border">
            {project.repositories.map((repository) => (
              <li key={repository.id} className="px-2 py-4">
                <RepositoryRow role={role} project={project} repository={repository} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

function RepositoryRow({
  role,
  project,
  repository,
}: {
  readonly role: Role;
  readonly project: CodeProject;
  readonly repository: Repository;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { data, problem, asking, ask } = useAsked<Pulls>();
  const { name, url } = repository;
  const toggle = () => {
    setOpen(!open);
    if (open) return;
    const about = { project: project.id, repository: repository.id };
    void ask(callWorkflows({ role: role.id, call: "pulls", ...about }));
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className="min-w-0 flex-1 font-medium break-words">{name}</span>
        <button
          type="button"
          className={PRIMARY_CLASS}
          aria-label={`Open ${name}`}
          onClick={() => router.history.push(repositoryHref(url))}
        >
          Open
        </button>
        <button
          type="button"
          className={SECONDARY_CLASS}
          aria-label={`Pull requests of ${name}`}
          aria-expanded={open}
          onClick={toggle}
        >
          Pull requests
        </button>
      </div>
      {open ? (
        <>
          {problem ? <ErrorText>{problem}</ErrorText> : null}
          {asking && !data ? <p className={SMALL}>Loading…</p> : null}
          {data?.pulls.length === 0 ? <p className={SMALL}>No open pull requests.</p> : null}
          {data && data.pulls.length > 0 ? (
            <ul className="flex flex-col gap-3 ps-4">
              {data.pulls.map((pull) => (
                <li key={pull.id}>
                  <PullRow role={role} project={project} repository={repository} pull={pull} />
                </li>
              ))}
            </ul>
          ) : null}
          {data?.more ? <p className={SMALL}>Only the latest ones are shown.</p> : null}
        </>
      ) : null}
    </div>
  );
}

function PullRow({
  role,
  project,
  repository,
  pull,
}: {
  readonly role: Role;
  readonly project: CodeProject;
  readonly repository: Repository;
  readonly pull: Pull;
}) {
  const [open, setOpen] = useState(false);
  const linked = useAsked<{ readonly tasks: ReadonlyArray<string> }>();
  const found = useAsked<Tasks>();
  const [text, setText] = useState("");
  const [linking, setLinking] = useState(false);
  const [problem, setProblem] = useState<string>();
  const about = {
    role: role.id,
    project: project.id,
    repository: repository.id,
    pull: pull.id,
  };
  const readLinked = () => linked.ask(callWorkflows({ ...about, call: "linked-tasks" }));
  const search = () =>
    found.ask(
      callWorkflows({ role: role.id, call: "find-tasks", project: project.id, search: text }),
    );
  const toggle = () => {
    setOpen(!open);
    if (open) return;
    void readLinked();
    if (project.tasks) void search();
  };
  const link = async (task: string) => {
    setLinking(true);
    setProblem(undefined);
    const answer = await callWorkflows({ ...about, call: "link-task", task });
    if (answer.status === 204) await readLinked();
    else setProblem(messageOf(answer));
    setLinking(false);
  };
  const ids = linked.data?.tasks ?? [];
  return (
    <article aria-label={pull.title} className="flex flex-col gap-2 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="min-w-0 flex-1 break-words">
          <TitleLink {...pull} />{" "}
          <span className="text-muted-foreground">
            · {[`#${pull.id}`, pull.author].filter(Boolean).join(" · ")}
          </span>
        </span>
        <button
          type="button"
          className={SECONDARY_CLASS}
          aria-label={`Tasks of ${pull.title}`}
          aria-expanded={open}
          onClick={toggle}
        >
          Tasks
        </button>
      </div>
      {open ? (
        <div className="flex flex-col gap-3 rounded-md border border-border p-3">
          {linked.problem ? <ErrorText>{linked.problem}</ErrorText> : null}
          {linked.data ? (
            <p role="status">{ids.length > 0 ? `Linked: ${ids.join(", ")}` : "No linked task."}</p>
          ) : null}
          {project.tasks ? (
            <>
              <form
                className="flex gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void search();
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
              {found.data?.tasks.length === 0 ? <p className={SMALL}>No tasks found.</p> : null}
              <ul className="flex max-h-80 flex-col gap-2 overflow-y-auto">
                {found.data?.tasks.map((task) => (
                  <li key={task.id} className="flex items-center gap-3">
                    <span className="min-w-0 flex-1 break-words">
                      <TitleLink {...task} />{" "}
                      <span className="text-muted-foreground">· {task.id}</span>
                    </span>
                    {ids.includes(task.id) ? (
                      <span className="text-muted-foreground">Linked</span>
                    ) : (
                      <button
                        type="button"
                        className={SECONDARY_CLASS}
                        aria-label={`Link ${task.title}`}
                        // What is already linked must be known first.
                        disabled={linking || !linked.data}
                        onClick={() => void link(task.id)}
                      >
                        Link
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {found.data?.more ? (
                <p className={SMALL}>There are more: search to find them.</p>
              ) : null}
              <p className={SMALL}>
                Linking adds a comment with the task's address to the pull request.
              </p>
              {problem ? <ErrorText>{problem}</ErrorText> : null}
            </>
          ) : (
            <p className={SMALL}>
              This project has no place for tasks. Ask a project admin to connect one.
            </p>
          )}
        </div>
      ) : null}
    </article>
  );
}

export function TitleLink({ title, url }: Omit<Found, "id">) {
  return url && /^https?:/.test(url) ? (
    <a className="underline" href={url} target="_blank" rel="noreferrer">
      {title}
    </a>
  ) : (
    title
  );
}
