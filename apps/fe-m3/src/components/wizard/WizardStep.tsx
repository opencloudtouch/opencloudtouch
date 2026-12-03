/**
 * WizardStep: adapter between the wizard steps and the library StepFrame (badge, focus heading, notice, action bar).
 * Props and behaviour are unchanged; the frame, the buttons and the "why is Next blocked" line come from ui/StepFrame.
 */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, StepFrame } from "../../ui";
import { Icon } from "./Icon";
import "./wizard-base.css";

export interface WizardStepProps {
  stepNumber: number;
  title: string;
  description?: string;
  children: ReactNode;
  warning?: string;
  onNext?: () => void;
  onPrevious?: () => void;
  onSkip?: () => void;
  nextLabel?: string;
  previousLabel?: string;
  skipLabel?: string;
  isNextDisabled?: boolean;
  isPreviousDisabled?: boolean;
  isLoading?: boolean;
  /** Explanatory text for why 'Next' is disabled. Shown as visible line above the buttons. */
  nextDisabledReason?: string;
  /** No arrow after the label (final step: "Done"). */
  hideNextIcon?: boolean;
}

export default function WizardStep({
  stepNumber,
  title,
  description,
  children,
  warning,
  onNext,
  onPrevious,
  onSkip,
  nextLabel,
  previousLabel,
  skipLabel,
  isNextDisabled = false,
  isPreviousDisabled = false,
  isLoading = false,
  nextDisabledReason,
  hideNextIcon = false,
}: Readonly<WizardStepProps>) {
  const { t } = useTranslation();
  const labelNext = nextLabel ?? t("setup.next");
  const labelPrev = previousLabel ?? t("setup.back");
  const labelSkip = skipLabel ?? t("setup.skip");
  const showReason = isNextDisabled && Boolean(nextDisabledReason) && !isLoading;

  return (
    <StepFrame
      className="wizard-step"
      badge={t("setup.stepLabel", { step: stepNumber })}
      title={title}
      description={description}
      notice={warning ? <Alert variant="warning">{warning}</Alert> : undefined}
      focusOnMount
      reason={showReason ? nextDisabledReason : undefined}
      back={
        onPrevious ? (
          <Button
            variant="secondary"
            className="wizard-btn-previous"
            icon={Icon.ArrowLeft(20)}
            onClick={onPrevious}
            disabled={isPreviousDisabled || isLoading}
          >
            {labelPrev}
          </Button>
        ) : undefined
      }
      skip={
        onSkip ? (
          <Button
            variant="ghost"
            className="wizard-btn-skip"
            onClick={onSkip}
            disabled={isLoading}
          >
            {labelSkip}
          </Button>
        ) : undefined
      }
      nextLabel={onNext ? labelNext : undefined}
      nextIcon={onNext && !hideNextIcon ? Icon.ArrowRight(20) : undefined}
      blocked={isNextDisabled}
      busy={isLoading}
      busyLabel={t("common.loading")}
      onNext={onNext}
    >
      {children}
    </StepFrame>
  );
}
