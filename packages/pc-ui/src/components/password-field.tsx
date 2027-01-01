import { usePasswordReveal } from "@botsman/client-core/react";
import { ICONS } from "@botsman/tokens";
import { MarkIcon } from "./avatar.tsx";
import { Field, type FieldProps } from "./ui/field.tsx";

// The owner password's box, with an eye button that shows what is typed.
export function PasswordField(props: Omit<FieldProps, "type">) {
  const { shown, label, toggle } = usePasswordReveal();
  const eye = (
    <button type="button" aria-label={label} title={label} onClick={toggle} className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-md text-muted-foreground hover:text-foreground">
      <MarkIcon paths={shown ? ICONS.hide : ICONS.show} size={18} />
    </button>
  );
  return <Field {...props} type={shown ? "text" : "password"} button={eye} />;
}
