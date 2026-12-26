import { useRouter, useRouterState } from "@tanstack/react-router";
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import { useState } from "react";

import { useActiveRole } from "./activeRole";
import type { Block, RoleButton } from "./roleConfig";
import {
  buildPrompt,
  canRun,
  draftHref,
  findBlocksScreen,
  MAX_PROMPT_LENGTH,
  type Role,
} from "./roles";

const FIELD_CLASS =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring";

/** The screens a role describes with blocks. */
export function RoleHome() {
  const role = useActiveRole();
  const screenId = useRouterState({
    select: (state) => (state.location.search as { readonly screen?: unknown }).screen,
  });
  const screen = role && findBlocksScreen(role, screenId);
  if (!role) return null;
  return (
    // Covers T3 Code's thread list, which this role does not need here.
    <main className="visible fixed inset-0 z-60 overflow-y-auto scrollbar-gutter-both bg-background text-foreground">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 pt-20 pb-12">
        {screen?.content ? (
          // Another role or screen starts from its own list.
          <BlocksScreen key={`${role.id}/${screen.id}`} role={role} {...screen.content} />
        ) : (
          <p className="text-sm text-muted-foreground">
            Questo ruolo non ha pagine qui. Usa le schermate a sinistra.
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
}: {
  readonly role: Role;
  readonly title: string;
  readonly blocks: ReadonlyArray<Block>;
}) {
  const router = useRouter();
  const [openId, setOpenId] = useState<string | null>(null);
  const open = blocks
    .flatMap((block) => (block.type === "buttons" ? block.buttons : []))
    .find((button) => button.id === openId);
  if (open) return <ButtonForm key={open.id} button={open} onBack={() => setOpenId(null)} />;
  const start = (button: RoleButton) => {
    const prompt = buildPrompt(button.run, {});
    if (button.fields.length === 0 && prompt.length <= MAX_PROMPT_LENGTH) {
      router.history.push(draftHref(prompt));
    } else setOpenId(button.id);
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
  onBack,
}: {
  readonly button: RoleButton;
  readonly onBack: () => void;
}) {
  const router = useRouter();
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const prompt = buildPrompt(button.run, values);
  const incomplete = button.fields.some((field) => !values[field.id]?.trim());
  const excess = prompt.length - MAX_PROMPT_LENGTH;
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!incomplete && excess <= 0) router.history.push(draftHref(prompt));
      }}
    >
      <button
        type="button"
        className="flex items-center gap-1.5 self-start rounded-md text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        onClick={onBack}
      >
        <ArrowLeftIcon aria-hidden className="size-4" />
        Indietro
      </button>
      <header>
        <h1 className="text-2xl font-semibold">{button.label}</h1>
        {button.description ? (
          <p className="mt-1 text-sm text-muted-foreground">{button.description}</p>
        ) : null}
      </header>
      {button.fields.map((field) => {
        const shared = {
          required: true,
          className: FIELD_CLASS,
          placeholder: field.placeholder,
          value: values[field.id] ?? "",
          onChange: (event: { readonly currentTarget: { readonly value: string } }) => {
            const { value } = event.currentTarget;
            setValues((current) => ({ ...current, [field.id]: value }));
          },
        };
        return (
          <label key={field.id} className="flex flex-col gap-1.5 text-sm font-medium">
            {field.label}
            {field.multiline ? <textarea rows={6} {...shared} /> : <input {...shared} />}
          </label>
        );
      })}
      {excess > 0 ? (
        <p role="alert" className="text-sm text-destructive-foreground">
          Il testo è troppo lungo: togli almeno {excess} caratteri.
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={incomplete || excess > 0}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          Apri la bozza in chat
        </button>
        <p className="text-sm text-muted-foreground">Potrai rivederla prima di inviarla.</p>
      </div>
    </form>
  );
}
