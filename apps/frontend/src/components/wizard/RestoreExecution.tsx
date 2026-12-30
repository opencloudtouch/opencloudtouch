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
import { useEffect, useRef, type ReactElement, type ReactNode } from "react";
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

type Run = RestoreExecutionProps["run"];
type Phase = "running" | "done" | "failed" | "lost" | "already" | "busy" | "refused";

function phaseOf({ data, isPending, error }: Run): Phase {
  if (data) return data.success ? "done" : "failed";
  if (isPending || !error) return "running";
  // No answer of OCT: it may still be restoring
  if (isUnanswered(error)) return "lost";
  const code = isApiErrorInstance(error) ? error.code : null;
  if (code === "restore_already_running") return "already";
  if (code === "speaker_change_running") return "busy";
  return "refused";
}

/** The title of a restore that is no failure: it may run, another one runs, or it was not started. */
const NOT_FAILED_TITLES: Partial<Record<Phase, string>> = {
  lost: "restore.execution.unknownTitle",
  already: "restore.execution.alreadyRunningTitle",
  busy: "restore.execution.notStartedTitle",
};

/** What the error of the request means for the speaker, and the button that starts the restore again. */
function RequestError({
  phase,
  error,
  children,
}: Readonly<{ phase: Phase; error: Error | null; children?: ReactNode }>) {
  const { t } = useTranslation();
  const title = NOT_FAILED_TITLES[phase];
  if (!title) {
    return (
      <div
        className="restore-execution__error restore-execution__result wz-status wz-status--error"
        role="alert"
      >
        <span className="wz-icon" aria-hidden="true">
          {Icon.CircleX()}
        </span>
        <div className="wz-status-body">
          <p>{t("restore.execution.error", { message: userErrorMessage(error) })}</p>
          {children}
        </div>
      </div>
    );
  }
  return (
    <div
      className={`restore-execution__${phase} restore-execution__result wz-status wz-status--warning`}
      role="alert"
    >
      <span className="wz-icon" aria-hidden="true">
        {Icon.Alert()}
      </span>
      <div className="wz-status-body">
        <strong className="wz-status-title">{t(title)}</strong>
        <p>{phase === "lost" ? t("restore.execution.lost") : userErrorMessage(error)}</p>
        {phase !== "busy" && (
          <>
            <p>
              {phase === "lost" && `${t("restore.execution.lostWait")} `}
              {t("restore.execution.running_warning")}
            </p>
            <p>{t("restore.execution.lostCheck")}</p>
          </>
        )}
        {children}
      </div>
    </div>
  );
}

/** The log of the steps: open after a restore, its facts in the technical voice */
function RestoreLog({ steps }: Readonly<{ steps: RestoreStepResponse[] }>) {
  const { t, i18n } = useTranslation();
  const numbers = new Intl.NumberFormat(i18n.language, {
    style: "unit",
    unit: "second",
    unitDisplay: "narrow",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

  return (
    <details className="restore-execution__log" open>
      <summary>
        <span aria-hidden="true">{Icon.FileText(18)}</span>
        {t("restore.execution.logSummary", { count: steps.length })}
      </summary>
      <ul className="restore-execution__steps">
        {steps.map((step) => (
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
            <span className="restore-execution__label">{translateStepLabel(t, step.name)}</span>
            <span className="restore-execution__message">{translateStepMessage(t, step)}</span>
            {step.duration_seconds > 0 && (
              <span className="restore-execution__duration">
                {numbers.format(step.duration_seconds)}
              </span>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

export default function RestoreExecution({
  deviceId,
  run,
  restoreType,
  backupSet,
  onComplete,
  onPrevious,
  onRetry,
}: Readonly<RestoreExecutionProps>) {
  const { data, isPending, error } = run;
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

  const phase = phaseOf(run);
  // A finished restore shows its result, one that was not started says so: neither "is being restored"
  const over = (phase === "done" && !isPending) || phase === "busy";
  // A restore works on the speaker, or may do so: its restart stays locked, and nothing is sent again by itself
  const speakerBusy = phase === "lost" || phase === "already";
  useFocusOnPhaseChange(
    boxRef,
    phase,
    // The box is an alert and reads itself: the focus goes to its button
    phase === "done" ? ".wizard-btn-next" : ".restore-execution__result .btn"
  );

  const retryButton = onRetry && (
    <button className="btn btn-outline" onClick={onRetry}>
      {/* without the icon the long German word fits on one line of a small phone */}
      {speakerBusy ? (
        t("restore.execution.again")
      ) : (
        <>
          {Icon.Rotate(16)} {t("common.retry")}
        </>
      )}
    </button>
  );
  return (
    <WizardStep
      title={over ? t("restore.execution.doneTitle") : t("restore.execution.title")}
      onPrevious={isPending ? undefined : onPrevious}
      onNext={data?.success ? () => onComplete(data.steps) : undefined}
      isNextDisabled={!data?.success}
      busy={isPending}
      speakerBusy={speakerBusy}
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
        {error && !data && (
          <RequestError phase={phase} error={error}>
            {retryButton}
          </RequestError>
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

      {data && <RestoreLog steps={data.steps} />}
    </WizardStep>
  );
}
