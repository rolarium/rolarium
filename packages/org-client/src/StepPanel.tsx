import type { WorkflowStep } from "@rolarium/policy/step-thread";
import { PanelRightCloseIcon, PanelRightOpenIcon } from "lucide-react";
import { useState } from "react";

import type { Role } from "./roles";
import { StepDraft } from "./StepDraft";

const TOGGLE_CLASS =
  "rounded-md p-1.5 text-muted-foreground outline-none [-webkit-app-region:no-drag] hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring";

/** What a conversation about a workflow step is writing, next to it. */
export function StepPanel({ role, run, step }: WorkflowStep & { readonly role: Role }) {
  // On a small window it covers the chat, so it starts closed.
  const [open, setOpen] = useState(() => window.matchMedia("(min-width: 1024px)").matches);
  return (
    <aside
      aria-label="Draft of this step"
      className={`flex h-full shrink-0 flex-col gap-3 border-s border-border bg-background pb-3 text-foreground ${
        open ? "w-[min(26rem,100%)] px-4 max-lg:absolute max-lg:end-0 max-lg:z-50" : "w-10 px-1"
      }`}
      // Below the window's own buttons, where they sit over the page.
      style={{ paddingTop: "calc(env(titlebar-area-height, 0px) + 0.5rem)" }}
    >
      <header className="flex items-center justify-between gap-2">
        {open ? <h2 className="font-medium">Draft</h2> : null}
        <button
          type="button"
          aria-label={open ? "Hide the draft" : "Show the draft"}
          aria-expanded={open}
          className={TOGGLE_CLASS}
          onClick={() => setOpen(!open)}
        >
          {open ? (
            <PanelRightCloseIcon aria-hidden className="size-4" />
          ) : (
            <PanelRightOpenIcon aria-hidden className="size-4" />
          )}
        </button>
      </header>
      {/* Stays mounted: hiding the panel must not lose what was just typed. */}
      <div className={open ? "flex min-h-0 flex-1 flex-col overflow-y-auto p-0.5" : "hidden"}>
        <StepDraft role={role} run={run} step={step} />
      </div>
    </aside>
  );
}
