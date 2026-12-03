import type { HTMLAttributes, ReactNode, Ref } from "react";
import { Icon } from "./Icon";
import { cx } from "./cx";

export type StepStatus = "pending" | "current" | "completed" | "skipped" | "error";

export interface StepperStep {
  /** stable key; defaults to the index */
  id?: string;
  label: string;
  status: StepStatus;
}

export interface StepperProps extends Omit<HTMLAttributes<HTMLElement>, "children"> {
  /** accessible name of the navigation landmark (aria-label is required, there is no default text) */
  "aria-label": string;
  steps: StepperStep[];
  /** hidden text appended to each label so the status is not only a symbol, for example ", done" */
  statusText: Record<StepStatus, string>;
  /** text that replaces the labels on phones, for example "Step 3 of 8 · Backup" (rendered as given) */
  compactText?: ReactNode;
  /** when set, completed steps become buttons (from 601 px up) and call this with the step index */
  onStepClick?: (index: number) => void;
  ref?: Ref<HTMLElement>;
}

function Marker({ status, index }: Readonly<{ status: StepStatus; index: number }>) {
  if (status === "completed") return Icon.Check(16);
  if (status === "skipped") return Icon.Minus(16);
  if (status === "error") return Icon.X(16);
  return String(index + 1);
}

/** Progress through a multi-step flow: an ordered list, not an image. Status is a symbol plus hidden text; not a live region. */
export function Stepper({
  steps,
  statusText,
  compactText,
  onStepClick,
  className,
  ...rest
}: Readonly<StepperProps>) {
  return (
    <nav {...rest} className={cx("ui-stepper-wrap", className)}>
      {compactText != null ? <p className="ui-stepper-compact">{compactText}</p> : null}
      <ol className="ui-stepper">
        {steps.map((step, i) => {
          const current = step.status === "current" || step.status === "error";
          const main = (
            <>
              <span className="ui-stepper-marker" aria-hidden="true">
                <Marker status={step.status} index={i} />
              </span>
              <span className="ui-stepper-label">
                {step.label}
                <span className="visually-hidden">{statusText[step.status]}</span>
              </span>
            </>
          );
          return (
            <li
              key={step.id ?? i}
              className={cx("ui-stepper-item", `ui-stepper-item--${step.status}`)}
              aria-current={current ? "step" : undefined}
            >
              {onStepClick && step.status === "completed" ? (
                <button type="button" className="ui-stepper-main" onClick={() => onStepClick(i)}>
                  {main}
                </button>
              ) : (
                <span className="ui-stepper-main">{main}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
