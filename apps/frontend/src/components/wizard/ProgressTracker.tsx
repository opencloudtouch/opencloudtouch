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
  /** Name of the wizard whose progress this is */
  name: string;
  steps: WizardStep[];
  currentStep: number;
}

export default function ProgressTracker({
  name,
  steps,
  currentStep,
}: Readonly<ProgressTrackerProps>) {
  const { t } = useTranslation();

  return (
    <div className="progress-tracker">
      {/* read out; the segments below are what the eye gets */}
      <progress
        className="visually-hidden"
        aria-label={name}
        max={steps.length}
        value={currentStep}
        aria-valuetext={t("setup.stepOf", {
          current: currentStep,
          total: steps.length,
          label: steps[currentStep - 1]?.label ?? "",
        })}
      />
      <div className="progress-segments" aria-hidden="true">
        {steps.map((step) => (
          <span
            key={step.id}
            className={`progress-segment${step.id <= currentStep ? " done" : ""}`}
          />
        ))}
      </div>
    </div>
  );
}
