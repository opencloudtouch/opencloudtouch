import type { InputHTMLAttributes, ReactNode } from "react";
import { useId } from "react";
import { cx } from "./cx";

interface ChoiceProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "children"> {
  label: ReactNode;
  /** secondary line, read as the description */
  hint?: ReactNode;
}

function Choice({
  label,
  hint,
  className,
  id,
  type,
  ...rest
}: Readonly<ChoiceProps & { type: "checkbox" | "radio" }>) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = hint ? `${inputId}-hint` : undefined;
  return (
    <label className={cx("ui-check", className)} htmlFor={inputId}>
      <input {...rest} id={inputId} type={type} aria-describedby={hintId} />
      <span className="ui-check-text">
        <span>{label}</span>
        {hint ? (
          <span id={hintId} className="ui-check-hint">
            {hint}
          </span>
        ) : null}
      </span>
    </label>
  );
}

/** Native checkbox in a 44 px row. Controlled (`checked` + `onChange`) or uncontrolled (`defaultChecked`). */
export function Checkbox(props: Readonly<ChoiceProps>) {
  return <Choice {...props} type="checkbox" />;
}

export interface RadioOption {
  value: string;
  label: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
}

export interface RadioGroupProps {
  /** visible name of the group, read by screen readers */
  legend: string;
  name: string;
  value: string;
  options: RadioOption[];
  onChange: (value: string) => void;
  className?: string;
}

/** Group of native radios; arrow keys move the selection as the browser does. */
export function RadioGroup({
  legend,
  name,
  value,
  options,
  onChange,
  className,
}: Readonly<RadioGroupProps>) {
  return (
    <fieldset className={cx("ui-radiogroup", className)} role="radiogroup" aria-label={legend}>
      <legend>{legend}</legend>
      {options.map((o) => (
        <Choice
          key={o.value}
          type="radio"
          name={name}
          value={o.value}
          label={o.label}
          hint={o.hint}
          disabled={o.disabled}
          checked={value === o.value}
          onChange={() => onChange(o.value)}
        />
      ))}
    </fieldset>
  );
}

export interface SwitchProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "role" | "children"
> {
  label: ReactNode;
}

/** On/off setting that applies at once. A native checkbox with role switch, so it works without a script. */
export function Switch({ label, className, ...rest }: Readonly<SwitchProps>) {
  return (
    <label className={cx("ui-switch", className)}>
      <input {...rest} type="checkbox" role="switch" className="ui-switch-input" />
      <span className="ui-switch-track" aria-hidden="true" />
      <span>{label}</span>
    </label>
  );
}
