/**
 * RestoreExecution - Step-by-step restore progress view
 * Only shows the restore: the wizard page sends it when the user confirms, so nothing that happens to this step
 * (a new address, a remount, coming back from the check) can start another one.
 * The speaker's restart often happens before "Continue": what is seen here goes to the check step (plan W7).
 */
import { useTranslation } from "react-i18next";
import WizardStep from "./WizardStep";
import "./RestoreSteps.css";
import { translateStepLabel, translateStepMessage } from "../../utils/restoreMessages";
import { useFocusOnPhaseChange } from "../../hooks/useFocusOnPhaseChange";
import type {
  RestoreWizardResponse,
  RestoreStepResponse,
  BackupSetResponse,
} from "../../api/restore";
import { useEffect, useRef, type ReactElement } from "react";
import { Icon } from "./Icon";
import { isApiErrorInstance } from "../../api/types";
import { isUnanswered, userErrorMessage } from "../../utils/errorMessages";
import { useWizardState } from "../../hooks/useWizardState";
import { useDeviceEventContext } from "../../contexts/DeviceEventContext";
import { isOfflineConnection } from "../../hooks/useDeviceEvents";
import { formatBackupDate } from "../../utils/backupDate";

interface RestoreExecutionProps {
  readonly deviceId: string;
  /** The restore the user confirmed: its answer, or the error of the request. */
  readonly run: Readonly<{
    data?: RestoreWizardResponse;
    isPending: boolean;
    error: Error | null;
  }>;
  readonly restoreType: "backup" | "clean";
  readonly backupSet: BackupSetResponse | null;
  readonly onComplete: (steps: RestoreStepResponse[]) => void;
  readonly onPrevious: () => void;
  /** Starts the restore again (the wizard asks for confirmation first). */
  readonly onRetry?: () => void;
}

const STATUS_ICONS: Record<string, ReactElement> = {
  pending: Icon.Clock(20),
  in_progress: Icon.Loader(20),
  completed: Icon.CircleCheck(20),
  skipped: Icon.SkipForward(20),
  failed: Icon.CircleX(20),
};

export default function RestoreExecution({
  deviceId,
  run: { data, isPending, error },
  restoreType,
  backupSet,
  onComplete,
  onPrevious,
  onRetry,
}: Readonly<RestoreExecutionProps>) {
  const { t, i18n } = useTranslation();
  const boxRef = useRef<HTMLDivElement>(null);
  const { subscribe } = useDeviceEventContext();
  const [, setRestart] = useWizardState<"none" | "gone" | "back">("restore:restart", "none");

  useEffect(
    () =>
      subscribe("connection", deviceId, (event) => {
        if (isOfflineConnection(event.connection_state)) setRestart("gone");
        else if (event.connection_state === "connected")
          setRestart((seen) => (seen === "gone" ? "back" : seen));
      }),
    [deviceId, subscribe, setRestart]
  );

  // A finished restore shows its result; going back to it does not run anything again
  const finished = Boolean(data?.success) && !isPending;
  // No answer of OCT: it may still be restoring. Nothing is sent again by itself, and the restart stays locked.
  const lost = !data && !isPending && isUnanswered(error);
  // OCT refused a second restore: the first one still works on the speaker, so its restart stays locked as well
  const alreadyRunning =
    !data && !isPending && isApiErrorInstance(error) && error.code === "restore_already_running";
  let phase = "running";
  if (data) phase = data.success ? "done" : "failed";
  else if (lost) phase = "lost";
  else if (alreadyRunning) phase = "already";
  else if (error) phase = "refused";
  useFocusOnPhaseChange(
    boxRef,
    phase,
    // The box is an alert and reads itself: the focus goes to its button
    phase === "done" ? ".wizard-btn-next" : ".restore-execution__result .btn"
  );

  const retryButton = onRetry && (
    <button className="btn btn-outline" onClick={onRetry}>
      {/* without the icon the long German word fits on one line of a small phone */}
      {lost || alreadyRunning ? (
        t("restore.execution.again")
      ) : (
        <>
          {Icon.Rotate(16)} {t("common.retry")}
        </>
      )}
    </button>
  );
  const numbers = new Intl.NumberFormat(i18n.language, {
    style: "unit",
    unit: "second",
    unitDisplay: "narrow",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

  return (
    <WizardStep
      title={finished ? t("restore.execution.doneTitle") : t("restore.execution.title")}
      onPrevious={isPending ? undefined : onPrevious}
      onNext={data?.success ? () => onComplete(data.steps) : undefined}
      isNextDisabled={!data?.success}
      busy={isPending}
      speakerBusy={lost || alreadyRunning}
      nextLabel={t("restore.execution.continue")}
    >
      {isPending && (
        <output className="restore-execution__progress wz-status">
          <div className="wz-status-body">
            <strong className="wz-status-title">{t("restore.execution.running")}</strong>
            <p className="restore-execution__hint">{t("restore.execution.running_hint")}</p>
            <p className="restore-execution__hint">{t("restore.execution.running_warning")}</p>
            <span className="wz-progress wz-progress--indeterminate" aria-hidden="true">
              <span className="wz-progress-bar" />
            </span>
          </div>
        </output>
      )}

      <div ref={boxRef} hidden={isPending}>
        {(lost || alreadyRunning) && (
          <div
            className={`restore-execution__${phase} restore-execution__result wz-status wz-status--warning`}
            role="alert"
          >
            <span className="wz-icon" aria-hidden="true">
              {Icon.Alert()}
            </span>
            <div className="wz-status-body">
              <strong className="wz-status-title">
                {t(
                  lost ? "restore.execution.unknownTitle" : "restore.execution.alreadyRunningTitle"
                )}
              </strong>
              <p>{lost ? t("restore.execution.lost") : userErrorMessage(error)}</p>
              <p>
                {t("restore.execution.lostWait")} {t("restore.execution.running_warning")}
              </p>
              <p>{t("restore.execution.lostCheck")}</p>
              {retryButton}
            </div>
          </div>
        )}

        {error && !lost && !alreadyRunning && !data && (
          <div
            className="restore-execution__error restore-execution__result wz-status wz-status--error"
            role="alert"
          >
            <span className="wz-icon" aria-hidden="true">
              {Icon.CircleX()}
            </span>
            <div className="wz-status-body">
              <p>{t("restore.execution.error", { message: userErrorMessage(error) })}</p>
              {retryButton}
            </div>
          </div>
        )}

        {data && !data.success && (
          <div
            className="restore-execution__failed restore-execution__result wz-status wz-status--error"
            role="alert"
          >
            <span className="wz-icon" aria-hidden="true">
              {Icon.CircleX(24)}
            </span>
            <div className="wz-status-body">
              <strong className="wz-status-title">{t("restore.execution.failed_title")}</strong>
              <p>{t("restore.execution.failed_hint")}</p>
              {retryButton}
            </div>
          </div>
        )}
        {data?.success && (
          <output className="restore-execution__success restore-execution__result wz-status wz-status--success">
            <span className="wz-icon" aria-hidden="true">
              {Icon.CircleCheck(24)}
            </span>
            <div className="wz-status-body">
              <strong className="wz-status-title">{t("restore.completion.title")}</strong>
              <p>
                {restoreType === "backup" && backupSet?.backup_date
                  ? t("restore.execution.doneFromBackup", {
                      when: formatBackupDate(backupSet.backup_date, i18n.language),
                    })
                  : t("restore.execution.doneClean")}
              </p>
            </div>
          </output>
        )}
      </div>

      {data && (
        <>
          {/* The log of the steps: open after a restore, its facts in the technical voice */}
          <details className="restore-execution__log" open>
            <summary>
              <span aria-hidden="true">{Icon.FileText(18)}</span>
              {t("restore.execution.logSummary", { count: data.steps.length })}
            </summary>
            <ul className="restore-execution__steps">
              {data.steps.map((step) => (
                <li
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
                    {translateStepLabel(t, step.name)}
                  </span>
                  <span className="restore-execution__message">
                    {translateStepMessage(t, step)}
                  </span>
                  {step.duration_seconds > 0 && (
                    <span className="restore-execution__duration">
                      {numbers.format(step.duration_seconds)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </WizardStep>
  );
}
