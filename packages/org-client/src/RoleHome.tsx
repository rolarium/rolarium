import { useRouter, useRouterState } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import { useState } from "react";

import { useActiveRole } from "./activeRole";
import { BackButton, ErrorText, Fields, isIncomplete, PRIMARY_CLASS } from "./form";
import { NewTask } from "./NewTask";
import { ProjectCode } from "./ProjectCode";
import { ProjectTasks } from "./ProjectTasks";
import type { Block, PromptRun, RoleButton } from "./roleConfig";
import {
  buildPrompt,
  canRun,
  draftHref,
  findOwnScreen,
  MAX_PROMPT_LENGTH,
  type Role,
} from "./roles";
import { StartWorkflow, type OpenStep, WorkflowTasks } from "./workflows";

/** The screens a role describes with blocks, and the workflow steps waiting for it. */
export function RoleHome({
  onOpenStep,
}: {
  /** Opens the conversation about a workflow step, or answers false. It is T3 Code's part. */
  readonly onOpenStep: OpenStep;
}) {
  const role = useActiveRole();
  const screenId = useRouterState({
    select: (state) => (state.location.search as { readonly screen?: unknown }).screen,
  });
  const screen = role && findOwnScreen(role, screenId);
  if (!role) return null;
  return (
    // Covers T3 Code's thread list, which this role does not need here.
    <main className="visible fixed inset-0 z-60 overflow-y-auto scrollbar-gutter-both bg-background text-foreground">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 pt-20 pb-12">
        {screen?.content === "workflow-tasks" ? (
          <WorkflowTasks key={role.id} role={role} title={screen.label} onOpenStep={onOpenStep} />
        ) : screen?.content === "project-code" ? (
          <ProjectCode key={role.id} role={role} title={screen.label} />
        ) : screen?.content === "project-tasks" ? (
          <ProjectTasks key={role.id} role={role} title={screen.label} onOpenStep={onOpenStep} />
        ) : screen?.content ? (
          // Another role or screen starts from its own list.
          <BlocksScreen
            key={`${role.id}/${screen.id}`}
            role={role}
            onOpenStep={onOpenStep}
            {...screen.content}
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            This role has no pages here. Use the screens on the left.
          </p>
        )}
      </div>
    </main>
  );
}

function BlocksScreen({
  role,
  title,
  blocks,
  onOpenStep,
}: {
  readonly role: Role;
  readonly onOpenStep: OpenStep;
  readonly title: string;
  readonly blocks: ReadonlyArray<Block>;
}) {
  const router = useRouter();
  const [openId, setOpenId] = useState<string | null>(null);
  const open = blocks
    .flatMap((block) => (block.type === "buttons" ? block.buttons : []))
    .find((button) => button.id === openId);
  if (open) {
    const { run } = open;
    const onBack = () => setOpenId(null);
    switch (run.type) {
      case "workflow":
        return (
          <StartWorkflow
            role={role}
            button={open}
            workflowId={run.workflow}
            onBack={onBack}
            onOpenStep={onOpenStep}
          />
        );
      case "task":
        return (
          <NewTask
            role={role}
            button={open}
            templateId={run.template}
            onBack={onBack}
            onOpenStep={onOpenStep}
          />
        );
      default:
        return <ButtonForm key={open.id} button={open} run={run} onBack={onBack} />;
    }
  }
  const start = ({ id, fields, run }: RoleButton) => {
    const prompt =
      run.type === "workflow" || run.type === "task" || fields.length > 0
        ? null
        : buildPrompt(run, {});
    if (prompt !== null && prompt.length <= MAX_PROMPT_LENGTH) {
      router.history.push(draftHref(prompt));
    } else setOpenId(id);
  };
  return (
    <>
      <header>
        <p className="text-sm text-muted-foreground">{role.label}</p>
        <h1 className="mt-1 text-2xl font-semibold">{title}</h1>
      </header>
      {blocks.map((block, index) => {
        switch (block.type) {
          case "text":
            return (
              // oxlint-disable-next-line react/no-array-index-key -- Blocks have no id and hold no state.
              <p key={index} className="text-sm whitespace-pre-wrap">
                {block.text}
              </p>
            );
          case "buttons":
            return (
              // oxlint-disable-next-line react/no-array-index-key -- Blocks have no id and hold no state.
              <ul key={index} className="divide-y divide-border border-y border-border">
                {block.buttons.filter(canRun).map((button) => (
                  <li key={button.id}>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-4 px-2 py-4 text-start outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => start(button)}
                    >
                      <span>
                        <span className="block font-medium">{button.label}</span>
                        {button.description ? (
                          <span className="mt-0.5 block text-sm text-muted-foreground">
                            {button.description}
                          </span>
                        ) : null}
                      </span>
                      <ArrowRightIcon
                        aria-hidden
                        className="size-4 shrink-0 text-muted-foreground"
                      />
                    </button>
                  </li>
                ))}
              </ul>
            );
          default:
            return null;
        }
      })}
    </>
  );
}

function ButtonForm({
  button,
  run,
  onBack,
}: {
  readonly button: RoleButton;
  readonly run: PromptRun;
  readonly onBack: () => void;
}) {
  const router = useRouter();
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const prompt = buildPrompt(run, values);
  const incomplete = isIncomplete(button.fields, values);
  const excess = prompt.length - MAX_PROMPT_LENGTH;
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!incomplete && excess <= 0) router.history.push(draftHref(prompt));
      }}
    >
      <BackButton onBack={onBack} />
      <header>
        <h1 className="text-2xl font-semibold">{button.label}</h1>
        {button.description ? (
          <p className="mt-1 text-sm text-muted-foreground">{button.description}</p>
        ) : null}
      </header>
      <Fields
        fields={button.fields}
        values={values}
        onChange={(id, value) => setValues((current) => ({ ...current, [id]: value }))}
      />
      {excess > 0 ? (
        <ErrorText>The text is too long: remove at least {excess} characters.</ErrorText>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={incomplete || excess > 0} className={PRIMARY_CLASS}>
          Open the draft in the chat
        </button>
        <p className="text-sm text-muted-foreground">You can review it before sending it.</p>
      </div>
    </form>
  );
}
