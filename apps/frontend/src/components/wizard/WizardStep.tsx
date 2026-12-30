/** Frame of a wizard step: title, warning, content and the buttons Back, Skip and Next. */
import { ReactNode, use, useEffect, useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { WizardBusyContext } from "../../hooks/useWizardState";
import { busyProps } from "../../utils/busy";
import { Icon } from "./Icon";
import "./wizard-base.css";

export interface WizardStepProps {
  title: string;
  description?: string;
  children: ReactNode;
  warning?: string;
  onNext?: () => void;
  onPrevious?: () => void;
  onSkip?: () => void;
  nextLabel?: string;
  isNextDisabled?: boolean;
  /** An action of this step runs: Back, Skip and Next are locked but keep the keyboard focus. */
  busy?: boolean;
  /** The speaker may still be at work: locks its restart in the header, but not Back. */
  speakerBusy?: boolean;
  /** Next itself runs: it shows the spinner with this text. */
  nextBusyLabel?: string;
  /** The step's own action is the primary button as long as it is open; Next is the second choice. */
  actionPending?: boolean;
  /** Short result of the step's action ("Backup created"), read out when it changes. */
  status?: string;
  /** Explanatory text for why 'Next' is disabled. Shown as tooltip + hint. */
  nextDisabledReason?: string;
  /** Why Back is locked while an action runs (shown with a lock icon beside the buttons). */
  previousDisabledReason?: string;
}

export default function WizardStep({
  title,
  description,
  children,
  warning,
  onNext,
  onPrevious,
  onSkip,
  nextLabel,
  isNextDisabled = false,
  busy = false,
  speakerBusy = false,
  nextBusyLabel,
  actionPending = false,
  status = "",
  nextDisabledReason,
  previousDisabledReason,
}: Readonly<WizardStepProps>) {
  const { t } = useTranslation();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const reportBusy = use(WizardBusyContext);
  const locked = busy || nextBusyLabel !== undefined;

  // Each wizard step is a new "page": it starts at the top, and the focus moves to its title so screen reader
  // and keyboard users start there. <main> is the scroll container and survives the change of step.
  useEffect(() => {
    const main = document.getElementById("main-content");
    if (main) main.scrollTop = 0;
    titleRef.current?.focus({ preventScroll: true });
  }, []);

  // The wizard locks the restart of the speaker while a step works on it
  useEffect(() => {
    reportBusy(locked || speakerBusy);
    return () => reportBusy(false);
  }, [locked, speakerBusy, reportBusy]);

  /** A locked button is aria-disabled, not disabled: a disabled one would drop the focus. */
  const lockedProps = locked ? { "aria-disabled": true } : {};
  const unlessLocked = (action: () => void) => () => {
    if (!locked) action();
  };

  return (
    <div className="wizard-step">
      <div className="wizard-step-header">
        <h2
          ref={titleRef}
          tabIndex={-1}
          className="wizard-step-title"
          aria-describedby={warning ? `${id}-warning` : undefined}
        >
          {title}
        </h2>
        {description && <p className="wizard-step-description">{description}</p>}
      </div>

      {warning && (
        <div className="wizard-warning" id={`${id}-warning`}>
          <span className="wizard-warning-icon" aria-hidden="true">
            {Icon.Alert()}
          </span>
          <span className="wizard-warning-text">{warning}</span>
        </div>
      )}

      <div className="wizard-step-content">{children}</div>
      {/* always there, so its first text is read as well */}
      <div className="visually-hidden" aria-live="polite" data-testid="wizard-step-status">
        {status}
      </div>

      <div className="wizard-step-actions">
        {isNextDisabled && nextDisabledReason && !locked && (
          <span className="wizard-next-hint" role="status" aria-live="polite">
            {Icon.Info()} <span>{nextDisabledReason}</span>
          </span>
        )}
        {onPrevious && (
          <button
            className="btn btn-secondary wizard-btn-previous"
            onClick={unlessLocked(onPrevious)}
            {...lockedProps}
            aria-describedby={locked ? `${id}-locked` : undefined}
          >
            {Icon.ArrowLeft()} {t("setup.back")}
          </button>
        )}
        <div className="wizard-actions-right">
          {onSkip && (
            <button
              className="btn btn-ghost wizard-btn-skip"
              onClick={unlessLocked(onSkip)}
              {...lockedProps}
            >
              {t("setup.skip")}
            </button>
          )}
          {onNext && (
            <button
              className={`btn ${actionPending ? "btn-secondary" : "btn-primary"} wizard-btn-next`}
              onClick={unlessLocked(onNext)}
              disabled={isNextDisabled}
              {...lockedProps}
              {...busyProps(nextBusyLabel !== undefined)}
              title={isNextDisabled && nextDisabledReason ? nextDisabledReason : undefined}
            >
              {nextBusyLabel === undefined ? (
                <>
                  {nextLabel ?? t("setup.next")} {Icon.ArrowRight()}
                </>
              ) : (
                <>
                  <span className="spinner-small" aria-hidden="true" /> {nextBusyLabel}
                </>
              )}
            </button>
          )}
        </div>
      </div>
      {onPrevious && locked && (
        <p id={`${id}-locked`} className="wizard-back-locked">
          {Icon.Lock(16)} <span>{previousDisabledReason ?? t("setup.backLocked")}</span>
        </p>
      )}
    </div>
  );
}
