import { ArrowLeftIcon } from "lucide-react";

import type { ButtonField } from "./roleConfig";

export const FIELD_CLASS =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring";
export const PRIMARY_CLASS =
  "rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
export const SECONDARY_CLASS =
  "rounded-md border border-input px-4 py-2 text-sm font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

export function BackButton({ onBack }: { readonly onBack: () => void }) {
  return (
    <button
      type="button"
      className="flex items-center gap-1.5 self-start rounded-md text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      onClick={onBack}
    >
      <ArrowLeftIcon aria-hidden className="size-4" />
      Back
    </button>
  );
}

export type Values = Readonly<Record<string, string>>;

export const isIncomplete = (fields: ReadonlyArray<ButtonField>, values: Values) =>
  fields.some((field) => !values[field.id]?.trim());

export function Fields({
  fields,
  values,
  onChange,
}: {
  readonly fields: ReadonlyArray<ButtonField>;
  readonly values: Values;
  readonly onChange: (id: string, value: string) => void;
}) {
  return fields.map((field) => {
    const shared = {
      required: true,
      className: FIELD_CLASS,
      placeholder: field.placeholder,
      value: values[field.id] ?? "",
      onChange: (event: { readonly currentTarget: { readonly value: string } }) =>
        onChange(field.id, event.currentTarget.value),
    };
    return (
      <label key={field.id} className="flex flex-col gap-1.5 text-sm font-medium">
        {field.label}
        {field.multiline ? <textarea rows={6} {...shared} /> : <input {...shared} />}
      </label>
    );
  });
}

export function ErrorText({ children }: { readonly children: React.ReactNode }) {
  return (
    <p role="alert" className="text-sm text-destructive-foreground">
      {children}
    </p>
  );
}
