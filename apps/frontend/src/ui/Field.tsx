import { createContext, use, useId, type ReactNode } from "react";
import type { InputHTMLAttributes, Ref, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { Icon } from "../components/Icon";
import { cx } from "./cx";

interface FieldContextValue {
  id: string;
  describedBy?: string;
  invalid: boolean;
}

const FieldContext = createContext<FieldContextValue | null>(null);

export interface FieldProps {
  label: string;
  hint?: ReactNode;
  /** an error text marks the control invalid and is read together with the label */
  error?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** Label, hint and error around ONE control (TextInput, TextArea, Select); wires id, aria-describedby and aria-invalid. */
export function Field({ label, hint, error, children, className }: Readonly<FieldProps>) {
  const id = useId();
  const ids = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ");
  return (
    <FieldContext value={{ id, describedBy: ids || undefined, invalid: Boolean(error) }}>
      <div className={cx("ui-field", className)}>
        <label className="ui-label" htmlFor={id}>
          {label}
        </label>
        {children}
        {hint ? (
          <span id={`${id}-hint`} className="ui-field-hint">
            {hint}
          </span>
        ) : null}
        {error ? (
          <span id={`${id}-error`} className="ui-field-error">
            {Icon.Alert(14)}
            <span>{error}</span>
          </span>
        ) : null}
      </div>
    </FieldContext>
  );
}

function useControlProps() {
  const ctx = use(FieldContext);
  return {
    id: ctx?.id,
    "aria-describedby": ctx?.describedBy,
    "aria-invalid": ctx?.invalid ? (true as const) : undefined,
  };
}

export function TextInput({
  className,
  ref,
  ...rest
}: Readonly<InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }>) {
  return (
    <input
      {...useControlProps()}
      type="text"
      {...rest}
      ref={ref}
      className={cx("ui-input", className)}
    />
  );
}

export function TextArea({
  className,
  ref,
  ...rest
}: Readonly<TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement> }>) {
  return (
    <textarea {...useControlProps()} {...rest} ref={ref} className={cx("ui-textarea", className)} />
  );
}

export function Select({
  className,
  ref,
  ...rest
}: Readonly<SelectHTMLAttributes<HTMLSelectElement> & { ref?: Ref<HTMLSelectElement> }>) {
  return (
    <select {...useControlProps()} {...rest} ref={ref} className={cx("ui-select", className)} />
  );
}
