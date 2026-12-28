import { useState } from "react";

import { callWorkflows } from "./account";
import { BackButton, ErrorText, PRIMARY_CLASS, SECONDARY_CLASS } from "./form";
import type { RoleButton } from "./roleConfig";
import type { Role } from "./roles";
import { StepDraft } from "./StepDraft";
import { type ProjectChoice, ProjectField, type StepToOpen, usePolled } from "./workflows";
import { messageOf } from "./workflowText";

/** What the company server answers for a new task: its conversation is like that of a step. */
interface Started {
  readonly id: string;
  readonly step: string;
  readonly openedAt: string;
}

/** One that this person began before and did not create. */
interface Unfinished extends Started {
  readonly template: string;
  readonly project: string;
  /** Null until the text has one. */
  readonly title: string | null;
}

/** What a button that writes a task from a template opens. */
export function NewTask({
  role,
  button,
  templateId,
  onBack,
  onOpenStep,
}: {
  readonly role: Role;
  readonly button: RoleButton;
  readonly templateId: string;
  readonly onBack: () => void;
  readonly onOpenStep: (step: StepToOpen) => Promise<boolean>;
}) {
  const { data, error } = usePolled<{
    readonly templates: ReadonlyArray<{ readonly id: string; readonly name: string }>;
    readonly projects: ReadonlyArray<ProjectChoice>;
    readonly drafts: ReadonlyArray<Unfinished>;
  }>(role.id, "task-templates");
  const [projectId, setProjectId] = useState("");
  const [started, setStarted] = useState<Started>();
  const [writing, setWriting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const template = data?.templates.find(({ id }) => id === templateId);
  const projects = data?.projects ?? [];
  const drafts = data?.drafts.filter(({ template: of }) => of === templateId) ?? [];
  const project = projects.length === 1 ? projects[0] : projects.find(({ id }) => id === projectId);

  /** Only when the person begins to write. The same one if the chat did not open. */
  const start = async (): Promise<Started | undefined> => {
    if (started) return started;
    const answer = await callWorkflows({
      role: role.id,
      call: "new-task",
      template: templateId,
      project: project?.id,
    });
    if (answer.status !== 201) {
      setProblem(messageOf(answer));
      return undefined;
    }
    const next = answer.body as Started;
    setStarted(next);
    return next;
  };
  const begin = async (where: "chat" | "here", name: string) => {
    setBusy(true);
    setProblem(undefined);
    const task = await start();
    if (task && where === "here") setWriting(true);
    if (task && where === "chat") {
      const { id: run, step, openedAt } = task;
      const opened = await onOpenStep({ run, step, title: `New: ${name}`, openedAt }).catch(
        () => false,
      );
      if (!opened) setProblem("The chat did not open. Try again.");
    }
    setBusy(false);
  };

  return (
    <div className="flex flex-col gap-5">
      <BackButton onBack={onBack} />
      <header>
        <h1 className="text-2xl font-semibold">{button.label}</h1>
        {button.description ? (
          <p className="mt-1 text-sm text-muted-foreground">{button.description}</p>
        ) : null}
      </header>
      {writing && started ? (
        <StepDraft role={role} run={started.id} step={started.step} />
      ) : template && projects.length > 0 ? (
        <>
          {started ? null : (
            <ProjectField projects={projects} value={project?.id ?? ""} onChange={setProjectId} />
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className={PRIMARY_CLASS}
              disabled={busy || !project}
              onClick={() => void begin("chat", template.name)}
            >
              Write it with the agent
            </button>
            <button
              type="button"
              className={SECONDARY_CLASS}
              disabled={busy || !project}
              onClick={() => void begin("here", template.name)}
            >
              Write it here
            </button>
          </div>
        </>
      ) : error ? (
        <ErrorText>{error}</ErrorText>
      ) : data ? (
        <p className="text-sm text-muted-foreground">
          {template
            ? "None of your projects has a place for tasks. Ask a project admin to connect one."
            : "This template no longer exists. Ask your admin."}
        </p>
      ) : null}
      {problem ? <ErrorText>{problem}</ErrorText> : null}
      {!started && template && drafts.length > 0 ? (
        <section>
          <h2 className="text-sm font-medium">Not created yet</h2>
          <ul className="mt-2 divide-y divide-border border-y border-border">
            {drafts.map((draft) => (
              <li key={draft.id}>
                <button
                  type="button"
                  className="w-full px-2 py-3 text-start text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => {
                    setStarted(draft);
                    setWriting(true);
                  }}
                >
                  {draft.title ?? "Untitled"}{" "}
                  <span className="text-muted-foreground">· {draft.project}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
