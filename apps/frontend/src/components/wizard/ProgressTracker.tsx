/** Progress Tracker. File: components/wizard/ProgressTracker.tsx
 *  An ordered list (WIZ-08): the current step carries aria-current="step" and is announced as
 *  "Step n of N: label – current"; the list label says "Step n of N" at every width.
 *  Status "skipped" (clean restore skips the backup scan): dash icon, dashed green ring, green connector after it. */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "./Icon";
import "./wizard-base.css"; // replaces ProgressTracker.css

export interface WizardStep {
  id: number;
  label: string;
  description?: string;
  status: "pending" | "in-progress" | "completed" | "error" | "skipped";
}

interface ProgressTrackerProps {
  steps: WizardStep[];
  currentStep: number;
}

const ARIA_KEY_BY_STATUS: Partial<Record<WizardStep["status"], string>> = {
  completed: "setup.stepAriaCompleted",
  skipped: "setup.stepAriaSkipped",
  error: "setup.stepAriaError",
  "in-progress": "setup.stepAriaInProgress",
};

/** State word added to the current step when it already has a result (re-entered after "Back"). */
const CURRENT_STATE_KEY_BY_STATUS: Partial<Record<WizardStep["status"], [string, string]>> = {
  completed: ["setup.stepStateCompleted", "completed"],
  skipped: ["setup.stepStateSkipped", "skipped"],
  error: ["setup.stepStateError", "error"],
};

const renderStepIndicator = (step: WizardStep) => {
  const iconByStatus: Partial<Record<WizardStep["status"], () => ReactNode>> = {
    completed: Icon.Check,
    skipped: Icon.Minus,
    error: Icon.X,
  };
  const renderIcon = iconByStatus[step.status];
  if (renderIcon) {
    return (
      <span className="step-icon" aria-hidden="true">
        {renderIcon()}
      </span>
    );
  }
  return (
    <span className="step-number" aria-hidden="true">
      {step.id}
    </span>
  );
};

export default function ProgressTracker({ steps, currentStep }: Readonly<ProgressTrackerProps>) {
  const { t } = useTranslation();
  const current = steps.find((s) => s.id === currentStep);
  const total = steps.length;

  /** Text for assistive technology: the current step says "n of N" and "current", never "pending" (WIZ-08). */
  const ariaTextFor = (step: WizardStep) => {
    const params = {
      id: step.id,
      total,
      label: step.label,
      description: step.description || "",
    };
    if (step.id === currentStep) {
      const state = CURRENT_STATE_KEY_BY_STATUS[step.status];
      return state
        ? t("setup.stepAriaCurrentWithState", {
            ...params,
            state: t(state[0], { defaultValue: state[1] }),
            defaultValue:
              "Step {{id}} of {{total}}: {{label}} — {{description}} – current, {{state}}",
          })
        : t("setup.stepAriaCurrent", {
            ...params,
            defaultValue: "Step {{id}} of {{total}}: {{label}} — {{description}} – current",
          });
    }
    const key = ARIA_KEY_BY_STATUS[step.status] ?? "setup.stepAriaPending";
    return t(key, params);
  };

  const compactText = t("setup.trackerCompact", {
    current: currentStep,
    total,
    label: current?.label ?? "",
  });

  return (
    <div className="progress-tracker">
      {/* Visible "Step n of N" pill; assistive technology gets the same from the list label below */}
      <div className="progress-tracker-compact" aria-hidden="true">
        {compactText}
      </div>
      <ol
        className="progress-steps"
        aria-label={t("setup.trackerAria", {
          current: currentStep,
          total,
          defaultValue: "Setup progress, step {{current}} of {{total}}",
        })}
      >
        {steps.map((step, index) => (
          <li
            key={step.id}
            className={`progress-step ${step.status} ${step.id === currentStep ? "active" : ""}`}
            aria-current={step.id === currentStep ? "step" : undefined}
          >
            <div className="step-indicator" aria-hidden="true">
              {index > 0 && <div className="step-connector" />}
              <div className="step-circle" title={step.description ?? step.label}>
                {renderStepIndicator(step)}
              </div>
            </div>
            <div className="step-label" aria-hidden="true">
              {step.label}
            </div>
            <span className="visually-hidden step-aria-text">{ariaTextFor(step)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
