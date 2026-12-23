/** Progress strip: one segment per step, filled up to the current one. The step title is the heading below. */
import { useTranslation } from "react-i18next";
import "./wizard-base.css";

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

export default function ProgressTracker({ steps, currentStep }: Readonly<ProgressTrackerProps>) {
  const { t } = useTranslation();

  return (
    <div className="progress-tracker">
      <ol
        className="progress-segments"
        aria-label={t("setup.stepOf", { current: currentStep, total: steps.length })}
      >
        {steps.map((step) => (
          <li
            key={step.id}
            className={`progress-segment${step.id <= currentStep ? " done" : ""}`}
            aria-current={step.id === currentStep ? "step" : undefined}
          />
        ))}
      </ol>
    </div>
  );
}
