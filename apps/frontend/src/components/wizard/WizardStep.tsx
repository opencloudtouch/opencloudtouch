/** WizardStep: props and behaviour unchanged, markup restyled. File: components/wizard/WizardStep.tsx */
import { ReactNode, useEffect, useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";
import { Icon } from "./Icon";
import "./wizard-base.css"; // replaces WizardStep.css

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
  /** Explanatory text for why 'Next' is disabled. Shown as tooltip + hint. */
  nextDisabledReason?: string;
  /**
   * Back is locked while an operation of the step runs (WIZ-02). The button stays focusable
   * (aria-disabled, no native disabled), does nothing, and names the reason next to it.
   */
  previousLockedReason?: string;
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
  previousLockedReason,
}: Readonly<WizardStepProps>) {
  const { t } = useTranslation();
  const previousReasonId = useId();
  const previousLocked = Boolean(previousLockedReason);
  const titleRef = useRef<HTMLHeadingElement>(null);

  // Each wizard step is a new "page": move focus to its title so screen reader and keyboard users start there.
  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
  }, []);
  const labelNext = nextLabel ?? t("setup.next");
  const labelPrev = previousLabel ?? t("setup.back");
  const labelSkip = skipLabel ?? t("setup.skip");

  return (
    <motion.div
      className="wizard-step"
      initial={{ opacity: 0, x: 50 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -50 }}
      transition={{ duration: 0.3 }}
    >
      <div className="wizard-step-header">
        <div className="wizard-step-number">{t("setup.stepLabel", { step: stepNumber })}</div>
        <h2 ref={titleRef} tabIndex={-1} className="wizard-step-title">
          {title}
        </h2>
        {description && <p className="wizard-step-description">{description}</p>}
      </div>

      {/* Static step warning: a plain callout, not an alert (it is not a new error, WIZ-09) */}
      {warning && (
        <div className="wizard-warning">
          <span className="wizard-warning-icon" aria-hidden="true">
            {Icon.Alert()}
          </span>
          <span className="wizard-warning-text">{warning}</span>
        </div>
      )}

      <div className="wizard-step-content">{children}</div>

      <div className="wizard-step-actions">
        {onPrevious && (
          <button
            className="btn btn-secondary wizard-btn-previous"
            onClick={() => {
              if (!previousLocked) onPrevious();
            }}
            disabled={!previousLocked && (isPreviousDisabled || isLoading)}
            aria-disabled={previousLocked || undefined}
            aria-describedby={previousLocked ? previousReasonId : undefined}
            aria-label={labelPrev}
          >
            {Icon.ArrowLeft()} {labelPrev}
          </button>
        )}
        {onPrevious && previousLocked && (
          <span id={previousReasonId} className="wizard-next-hint wizard-previous-hint">
            {Icon.Info()} <span>{previousLockedReason}</span>
          </span>
        )}

        <div className="wizard-actions-right">
          {onSkip && (
            <button
              className="btn btn-ghost wizard-btn-skip"
              onClick={onSkip}
              disabled={isLoading}
              aria-label={labelSkip}
            >
              {labelSkip}
            </button>
          )}

          {isNextDisabled && nextDisabledReason && !isLoading && (
            <span className="wizard-next-hint" role="status" aria-live="polite">
              {Icon.Info()} <span>{nextDisabledReason}</span>
            </span>
          )}

          {onNext && (
            <button
              className="btn btn-primary wizard-btn-next"
              onClick={onNext}
              disabled={isNextDisabled || isLoading}
              aria-label={labelNext}
              title={isNextDisabled && nextDisabledReason ? nextDisabledReason : undefined}
            >
              {isLoading ? (
                <>
                  <span className="spinner-small" />
                  {t("common.loading")}
                </>
              ) : (
                <>
                  {labelNext} {Icon.ArrowRight()}
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </motion.div>
  );
}
