/**
 * Progress tracker: adapter between the wizard step list and the library Stepper (ordered list, aria-current, compact text on phones).
 * Status "skipped" is shown dashed with a dash (a clean restore skips the backup scan); the state is also hidden text.
 */
import { useTranslation } from "react-i18next";
import { Card, Stepper, type StepStatus, type StepperStep } from "../../ui";
import "./wizard-base.css";

export interface WizardStep {
  id: number;
  label: string;
  description?: string;
  status: "pending" | "in-progress" | "completed" | "error" | "skipped";
}

interface ProgressTrackerProps {
  readonly steps: WizardStep[];
  readonly currentStep: number;
  /** accessible name of the navigation landmark; defaults to the setup name */
  readonly ariaLabel?: string;
}

function toStatus(step: WizardStep, currentStep: number): StepStatus {
  if (step.status === "error") return "error";
  if (step.id === currentStep || step.status === "in-progress") return "current";
  return step.status;
}

export default function ProgressTracker({
  steps,
  currentStep,
  ariaLabel,
}: ProgressTrackerProps) {
  const { t } = useTranslation();
  const current = steps.find((s) => s.id === currentStep);

  const stepperSteps: StepperStep[] = steps.map((step) => ({
    id: String(step.id),
    label: step.label,
    status: toStatus(step, currentStep),
  }));

  return (
    <Card className="wizard-tracker progress-tracker">
      <Stepper
        aria-label={ariaLabel ?? t("setup.stepper.aria", "Setup progress")}
        steps={stepperSteps}
        statusText={{
          pending: t("setup.stepper.status.pending", ", open"),
          current: t("setup.stepper.status.current", ", current step"),
          completed: t("setup.stepper.status.completed", ", done"),
          skipped: t("setup.stepper.status.skipped", ", skipped"),
          error: t("setup.stepper.status.error", ", error"),
        }}
        compactText={t("setup.trackerCompact", {
          current: currentStep,
          total: steps.length,
          label: current?.label ?? "",
        })}
      />
    </Card>
  );
}
