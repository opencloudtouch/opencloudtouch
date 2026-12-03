/**
 * WizardField: label, text input, hint and field error with a fixed element id (tests and the e2e specs select the inputs by id).
 * Same markup and classes as the library Field + TextInput, which generate their own ids and cannot take a fixed one.
 */
import type { InputHTMLAttributes, Ref } from "react";
import { Icon } from "./Icon";
import { TextInput } from "../../ui";

interface WizardFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "type"> {
  id: string;
  label: string;
  hint?: string;
  /** an error text marks the input invalid and is read together with the label */
  error?: string;
  ref?: Ref<HTMLInputElement>;
}

export default function WizardField({ id, label, hint, error, ...inputProps }: WizardFieldProps) {
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ");
  return (
    <div className="ui-field">
      <label className="ui-label" htmlFor={id}>
        {label}
      </label>
      <TextInput
        {...inputProps}
        id={id}
        aria-describedby={describedBy || undefined}
        aria-invalid={error ? true : undefined}
      />
      {hint ? (
        <span className="ui-field-hint" id={hintId}>
          {hint}
        </span>
      ) : null}
      {error ? (
        <span className="ui-field-error" id={errorId}>
          {Icon.Alert(14)}
          <span>{error}</span>
        </span>
      ) : null}
    </div>
  );
}
