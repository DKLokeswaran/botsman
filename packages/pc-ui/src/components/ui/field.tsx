import { type InputHTMLAttributes, type ReactNode, useId } from "react";

export type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string };

// A labelled text input. `button` sits inside the box, at its end.
export function Field({ label, hint, button, className = "", ...rest }: FieldProps & { button?: ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <div className="relative flex flex-col">
        <input
          id={id}
          className={`rounded-md border border-input bg-background py-2 pl-3 text-sm outline-none focus:border-ring ${button === undefined ? "pr-3" : "pr-11"} ${className}`}
          {...rest}
        />
        {button}
      </div>
      {hint === undefined ? null : <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
