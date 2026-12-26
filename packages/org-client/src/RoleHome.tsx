import { useRouter } from "@tanstack/react-router";
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import { useState } from "react";

import { useActiveRole } from "./activeRole";
import { buildPrompt, draftHref, MAX_PROMPT_LENGTH, type RoleAction } from "./roles";

const FIELD_CLASS =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring";

export function RoleHome() {
  const role = useActiveRole();
  const [openAction, setOpenAction] = useState<RoleAction | null>(null);
  if (!role) return null;
  const action = role.actions.find((candidate) => candidate.id === openAction?.id);
  return (
    // Covers T3 Code's thread list, which this role does not need here.
    <main className="visible fixed inset-0 z-60 overflow-y-auto scrollbar-gutter-both bg-background text-foreground">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 pt-20 pb-12">
        {action ? (
          <ActionForm key={action.id} action={action} onBack={() => setOpenAction(null)} />
        ) : (
          <>
            <header>
              <p className="text-sm text-muted-foreground">{role.label}</p>
              <h1 className="mt-1 text-2xl font-semibold">Cosa vuoi preparare?</h1>
            </header>
            {role.actions.length > 0 ? (
              <ul className="divide-y divide-border border-y border-border">
                {role.actions.map((candidate) => (
                  <li key={candidate.id}>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-4 px-2 py-4 text-start outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => setOpenAction(candidate)}
                    >
                      <span>
                        <span className="block font-medium">{candidate.label}</span>
                        <span className="mt-0.5 block text-sm text-muted-foreground">
                          {candidate.description}
                        </span>
                      </span>
                      <ArrowRightIcon
                        aria-hidden
                        className="size-4 shrink-0 text-muted-foreground"
                      />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                Questo ruolo non ha ancora attività. Usa le schermate a sinistra.
              </p>
            )}
          </>
        )}
      </div>
    </main>
  );
}

function ActionForm({
  action,
  onBack,
}: {
  readonly action: RoleAction;
  readonly onBack: () => void;
}) {
  const router = useRouter();
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const prompt = buildPrompt(action, values);
  const incomplete = action.fields.some((field) => !values[field.id]?.trim());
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
        Tutte le attività
      </button>
      <header>
        <h1 className="text-2xl font-semibold">{action.label}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{action.description}</p>
      </header>
      {action.fields.map((field) => {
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
