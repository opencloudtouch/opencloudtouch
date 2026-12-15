/**
 * RestoreExecution - Step-by-step restore progress view.
 *
 * Presentational only: the restore request is started by the wizard after an explicit, confirmed
 * user action and its state is kept there, so remounting this step (e.g. "Back" from the
 * verification) never starts a second restore.
 */
import { useTranslation } from "react-i18next";
import WizardStep from "./WizardStep";
import "./RestoreSteps.css";
import { translateStepLabel, translateStepMessage } from "../../utils/restoreMessages";
import type { RestoreStepResponse, RestoreWizardResponse } from "../../api/restore";
import { isApiErrorInstance } from "../../api/types";
import { useEffect, useRef, useState, type ReactElement } from "react";
import { useWarnBeforeUnload } from "../../hooks/useWarnBeforeUnload";
import { Icon } from "./Icon";
import { userErrorMessage } from "../../utils/errorMessages";

/** A restore usually takes 8 to 9 minutes; the time-based progress fills up to 9 minutes. */
const EXPECTED_SECONDS = 540;

/** Seconds as m:ss, e.g. 65 -> "1:05". */
function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** HTTP statuses from a gateway or proxy: the request may still be running on the server. */
const UNKNOWN_OUTCOME_STATUSES = new Set([408, 502, 503, 504]);

/**
 * True when the server never answered with a result (network loss, gateway timeout): the restore
 * may have run fully or in part, so the outcome is unknown instead of failed.
 */
export function isUnknownRestoreOutcome(error: unknown): boolean {
  if (!isApiErrorInstance(error)) return true;
  return UNKNOWN_OUTCOME_STATUSES.has(error.status);
}

interface RestoreExecutionProps {
  readonly stepNumber: number;
  /** Result of the restore request, kept by the wizard. */
  readonly data: RestoreWizardResponse | undefined;
  readonly isPending: boolean;
  readonly error: Error | null;
  readonly onComplete: (steps: RestoreStepResponse[]) => void;
  /** Go on to the verification although the outcome of the request is unknown. */
  readonly onCheckDevice: () => void;
  /** Ask for a new (confirmed) restore run. */
  readonly onRetry: () => void;
  readonly onPrevious: () => void;
  /**
   * When the restore request was sent (epoch ms, e.g. the mutation's submittedAt). Without it the
   * clock starts when the step shows the running restore.
   */
  readonly startedAt?: number;
}

// English fallback labels; the UI translates them via restore.step_labels.<name>
const STEP_LABELS: Record<string, string> = {
  pre_snapshot: "Pre-Restore Snapshot",
  config: "Config Files",
  presets: "Presets",
  hosts: "/etc/hosts",
  ntp: "/etc/ntpservers.txt",
  remote_services: "SSH Persistence",
  reboot: "Reboot",
};

const STATUS_ICONS: Record<string, ReactElement> = {
  pending: Icon.Clock(20),
  in_progress: Icon.Loader(20),
  completed: Icon.CircleCheck(20),
  skipped: Icon.SkipForward(20),
  failed: Icon.CircleX(20),
};

export default function RestoreExecution({
  stepNumber,
  data,
  isPending,
  error,
  onComplete,
  onCheckDevice,
  onRetry,
  onPrevious,
  startedAt,
}: Readonly<RestoreExecutionProps>) {
  const { t } = useTranslation();
  useWarnBeforeUnload(isPending);
  const elapsed = useElapsedSeconds(isPending, startedAt);
  const progressRef = useRef<HTMLDivElement>(null);
  const retryRequestedRef = useRef(false);

  // A retry removes the focused Retry button: move focus to the progress that replaces it.
  useEffect(() => {
    if (isPending && retryRequestedRef.current) {
      retryRequestedRef.current = false;
      progressRef.current?.focus();
    }
  }, [isPending]);

  const handleRetry = () => {
    retryRequestedRef.current = true;
    onRetry();
  };

  const unknownOutcome = !!error && isUnknownRestoreOutcome(error);
  let onNext: (() => void) | undefined;
  let nextLabel = t("restore.execution.continue", "Continue");
  if (data?.success) {
    onNext = () => onComplete(data.steps);
  } else if (unknownOutcome && !isPending) {
    onNext = onCheckDevice;
    nextLabel = t("restore.execution.check_device", "Check the speaker");
  }

  const retryButton = (
    <div className="wz-status-actions">
      <button className="btn btn-secondary" onClick={handleRetry}>
        {Icon.Rotate(16)} {t("common.retry", "Retry")}
      </button>
    </div>
  );

  return (
    <WizardStep
      stepNumber={stepNumber}
      title={t("restore.execution.title", "Restoring Device")}
      description={t("restore.execution.description", "Undoing all OCT modifications...")}
      onPrevious={isPending ? undefined : onPrevious}
      onNext={onNext}
      isNextDisabled={!onNext}
      isLoading={isPending}
      nextLabel={nextLabel}
    >
      <div role="status" aria-live="polite">
        {isPending && (
          <div ref={progressRef} tabIndex={-1} className="restore-execution__progress wz-status">
            <div className="restore-execution__progress-head">
              <span className="wz-spinner" aria-hidden="true" />
              <p>{t("restore.execution.running", "Restore in progress...")}</p>
            </div>
            <p className="restore-execution__hint">
              {t(
                "restore.execution.running_hint",
                "This can take several minutes (usually 8 to 9). Keep this page open and do not disconnect the device."
              )}
            </p>
            <p className="restore-execution__hint restore-execution__warning">
              {t(
                "restore.execution.running_warning",
                "Do not restart the device and do not remove its power while the restore is running."
              )}
            </p>
          </div>
        )}
      </div>
      {/* outside the live region: the clock changes every second */}
      {isPending && (
        <div className="restore-execution__clock">
          <progress
            className="restore-execution__time"
            max={EXPECTED_SECONDS}
            value={Math.min(elapsed, EXPECTED_SECONDS)}
            aria-labelledby="restore-execution-elapsed"
          />
          <p id="restore-execution-elapsed" className="ui-small">
            {t("restore.execution.elapsed", "{{elapsed}} elapsed, usually 8 to 9 minutes", {
              elapsed: formatClock(elapsed),
            })}
          </p>
          {elapsed > EXPECTED_SECONDS && (
            <p className="ui-small">
              {t(
                "restore.execution.overtime",
                "This takes longer than usual. Keep this page open, the speaker may still be working."
              )}
            </p>
          )}
        </div>
      )}

      {error && !isPending && unknownOutcome && (
        <div className="restore-execution__error wz-status wz-status--warning" role="alert">
          <span className="wz-icon" aria-hidden="true">
            {Icon.Alert()}
          </span>
          <div className="wz-status-body">
            <strong className="wz-status-title">
              {t("restore.execution.unknown_title", "Outcome unknown")}
            </strong>
            <p>
              {t(
                "restore.execution.unknown_text",
                "The connection to the OCT server was lost during the restore. The speaker may have been restored fully or in part and may be restarting now."
              )}
            </p>
            <p className="restore-execution__hint">
              {t(
                "restore.execution.unknown_hint",
                "Check the speaker first. Only start the restore again if the check gives no result."
              )}
            </p>
            {retryButton}
          </div>
        </div>
      )}

      {error && !isPending && !unknownOutcome && (
        <div className="restore-execution__error wz-status wz-status--error" role="alert">
          <span className="wz-icon" aria-hidden="true">
            {Icon.CircleX()}
          </span>
          <div className="wz-status-body">
            <strong className="wz-status-title">
              {t("restore.execution.failed_heading", "Restore failed")}
            </strong>
            <p>
              {t(
                "restore.execution.failed_text",
                "The server stopped the restore. Some steps may already have been applied."
              )}
            </p>
            <p>{userErrorMessage(error)}</p>
            <p className="restore-execution__hint">
              {t(
                "restore.execution.retry_hint",
                "A new attempt runs all steps once more. The speaker restarts afterwards."
              )}
            </p>
            {retryButton}
          </div>
        </div>
      )}

      {data && !isPending && (
        <div className="restore-execution__steps">
          {data.steps.map((step) => (
            <div
              key={step.name}
              className={`restore-execution__step restore-execution__step--${step.status}`}
            >
              <span
                className="restore-execution__icon"
                role="img"
                aria-label={t(`restore.status.${step.status}`, { defaultValue: step.status })}
              >
                {STATUS_ICONS[step.status] ?? Icon.Info(20)}
              </span>
              <span className="restore-execution__label">
                {translateStepLabel(t, step.name, STEP_LABELS[step.name])}
              </span>
              <span className="restore-execution__message">{translateStepMessage(t, step)}</span>
              {step.duration_seconds > 0 && (
                <span className="restore-execution__duration">
                  {step.duration_seconds.toFixed(1)}s
                </span>
              )}
            </div>
          ))}
          {data.success ? (
            <output className="restore-execution__success wz-status wz-status--success">
              <span className="wz-icon" aria-hidden="true">
                {Icon.CircleCheck(24)}
              </span>
              <p>
                {t(
                  "restore.execution.success",
                  "All steps completed successfully! Total: {{time}}s",
                  {
                    time: data.total_duration_seconds.toFixed(1),
                  }
                )}
              </p>
            </output>
          ) : (
            <div className="restore-execution__failed wz-status wz-status--error" role="alert">
              <span className="wz-icon" aria-hidden="true">
                {Icon.CircleX(24)}
              </span>
              <div className="wz-status-body">
                <strong className="wz-status-title">
                  {t("restore.execution.failed_title", "Restore incomplete")}
                </strong>
                <p>
                  {t(
                    "restore.execution.incomplete_text",
                    "Not all steps succeeded, see the list. The speaker may be only partly restored."
                  )}
                </p>
                <p className="restore-execution__hint">
                  {t(
                    "restore.execution.retry_hint",
                    "A new attempt runs all steps once more. The speaker restarts afterwards."
                  )}
                </p>
                {retryButton}
              </div>
            </div>
          )}
        </div>
      )}
    </WizardStep>
  );
}

/** Whole seconds since `startedAt` (or since `active` became true), ticking once a second. */
function useElapsedSeconds(active: boolean, startedAt: number | undefined): number {
  const [elapsed, setElapsed] = useState(() =>
    startedAt && startedAt > 0 ? secondsSince(startedAt) : 0
  );
  useEffect(() => {
    if (!active) return;
    const start = startedAt && startedAt > 0 ? startedAt : Date.now();
    const tick = () => setElapsed(secondsSince(start));
    const first = setTimeout(tick, 0); // a new run (retry) does not show the old time for a second
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [active, startedAt]);
  return elapsed;
}

function secondsSince(start: number): number {
  return Math.max(0, Math.floor((Date.now() - start) / 1000));
}
