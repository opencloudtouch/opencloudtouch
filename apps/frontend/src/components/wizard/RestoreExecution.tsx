/**
 * RestoreExecution - Step-by-step restore progress view
 * The result is kept in the wizard memory: coming back from the check shows it and does not start the restore again.
 * The speaker's restart often happens before "Continue": what is seen here goes to the check step (plan W7).
 */
import { useTranslation } from "react-i18next";
import WizardStep from "./WizardStep";
import "./RestoreSteps.css";
import { translateStepLabel, translateStepMessage } from "../../utils/restoreMessages";
import { useFocusOnPhaseChange } from "../../hooks/useFocusOnPhaseChange";
import { useExecuteRestore } from "../../hooks/useRestore";
import {
  getRestoreRun,
  type RestoreWizardRequest,
  type RestoreStepResponse,
  type BackupSetResponse,
} from "../../api/restore";
import { useEffect, useRef, useState, type ReactElement } from "react";
import { isApiErrorInstance } from "../../api/types";
import { busyProps } from "../../utils/busy";
import { recordedResult } from "../../utils/restoreRun";
import { Icon } from "./Icon";
import { userErrorMessage } from "../../utils/errorMessages";
import { useWizardState } from "../../hooks/useWizardState";
import { useDeviceEventContext } from "../../contexts/DeviceEventContext";
import { isOfflineConnection } from "../../hooks/useDeviceEvents";
import { formatBackupDate } from "../../utils/backupDate";

interface RestoreExecutionProps {
  readonly deviceIp: string;
  readonly deviceId: string;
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

/** What this page keeps of a restore: its own answer, or what the log of the server says about it. */
type Result = { success: boolean; steps: RestoreStepResponse[] };

/** No answer of OCT itself: the request broke off, or a proxy in front gave up. OCT may still be restoring. */
const isLost = (error: Error | null) =>
  error !== null &&
  (!isApiErrorInstance(error) || (!error.code && [502, 504].includes(error.status)));

export default function RestoreExecution({
  deviceIp,
  deviceId,
  restoreType,
  backupSet,
  onComplete,
  onPrevious,
  onRetry,
}: Readonly<RestoreExecutionProps>) {
  const { t, i18n } = useTranslation();
  const { mutate: restore, data: runData, isPending, error } = useExecuteRestore();
  const [savedData, setSavedData] = useWizardState<Result | null>("restore:result", null);
  const [earlierRun] = useWizardState<string | null>("restoreLog:earlier", null);
  // Looking into the log of the server after a lost connection
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const data: Result | null = runData ?? savedData;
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

  useEffect(() => {
    if (savedData) return; // finished before: the user came back from the check
    const request: RestoreWizardRequest = {
      device_ip: deviceIp,
      device_id: deviceId,
      restore_type: restoreType,
      backup_set: backupSet
        ? {
            device_id: backupSet.device_id,
            backup_date: backupSet.backup_date,
            files: backupSet.files.map((f) => ({
              file_path: f.file_path,
              volume_type: f.volume_type,
            })),
          }
        : null,
      skip_snapshot: false,
    };
    restore(request, { onSuccess: setSavedData });
  }, [deviceIp, deviceId, restoreType, backupSet, restore, savedData, setSavedData]);

  // A finished restore shows its result; going back to it does not run anything again
  const finished = Boolean(data?.success) && !isPending;
  const lost = !data && !isPending && isLost(error);
  let phase = "running";
  if (data) phase = data.success ? "done" : "failed";
  else if (lost) phase = checked ? "noResult" : "lost";
  else if (error) phase = "refused";
  useFocusOnPhaseChange(
    boxRef,
    phase,
    phase === "done" ? ".wizard-btn-next" : ".restore-execution__result"
  );

  const checkState = async () => {
    if (checking) return;
    setChecking(true);
    try {
      setSavedData(recordedResult(await getRestoreRun(deviceId), earlierRun));
    } catch (err) {
      console.warn("[RestoreExecution] the log cannot be read:", err);
    }
    setChecked(true);
    setChecking(false);
  };

  const retryButton = onRetry && (
    <button className="btn btn-outline" onClick={onRetry}>
      {Icon.Rotate(16)} {t("common.retry")}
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
      previousDisabledReason={lost ? t("restore.execution.backLocked") : undefined}
      onNext={data?.success ? () => onComplete(data.steps) : undefined}
      isNextDisabled={!data?.success}
      busy={isPending || lost}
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
        {lost && (
          <div
            className="restore-execution__lost restore-execution__result wz-status wz-status--warning"
            role="alert"
            tabIndex={-1}
          >
            <span className="wz-icon" aria-hidden="true">
              {Icon.Alert()}
            </span>
            <div className="wz-status-body">
              <strong className="wz-status-title">{t("restore.verification.unknownTitle")}</strong>
              <p>{checked ? t("restore.execution.noResultYet") : t("restore.execution.lost")}</p>
              <button
                className="btn btn-outline"
                {...busyProps(checking)}
                onClick={() => void checkState()}
              >
                {checking && <span className="spinner-small" aria-hidden="true" />}
                {checking
                  ? t("setup.wizard.step8.btnCheckingAgain")
                  : t("restore.execution.checkState")}
              </button>
            </div>
          </div>
        )}

        {error && !lost && !data && (
          <div
            className="restore-execution__error restore-execution__result wz-status wz-status--error"
            role="alert"
            tabIndex={-1}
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
            tabIndex={-1}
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
