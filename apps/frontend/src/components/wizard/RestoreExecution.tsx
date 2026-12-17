/**
 * RestoreExecution - Step-by-step restore progress view
 * The result is kept in the wizard memory: coming back from the check shows it and does not start the restore again.
 * The speaker's restart often happens before "Continue": what is seen here goes to the check step (plan W7).
 * New keys (English defaults inline): restore.execution.running_hint, restore.execution.error_hint,
 * restore.execution.failed_title.
 */
import { useTranslation } from "react-i18next";
import WizardStep from "./WizardStep";
import "./RestoreSteps.css";
import { translateStepLabel, translateStepMessage } from "../../utils/restoreMessages";
import { useExecuteRestore } from "../../hooks/useRestore";
import type {
  RestoreWizardRequest,
  RestoreWizardResponse,
  RestoreStepResponse,
  BackupSetResponse,
} from "../../api/restore";
import { useEffect, type ReactElement } from "react";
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
  /** Reports whether the restore request is running (the wizard locks the device reboot button). */
  readonly onRunningChange?: (running: boolean) => void;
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
  deviceIp,
  deviceId,
  restoreType,
  backupSet,
  onComplete,
  onPrevious,
  onRunningChange,
}: Readonly<RestoreExecutionProps>) {
  const { t, i18n } = useTranslation();
  const { mutate: restore, data: runData, isPending, error } = useExecuteRestore();
  const [savedData, setSavedData] = useWizardState<RestoreWizardResponse | null>(
    "restore:result",
    null
  );
  const data = runData ?? savedData;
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

  useEffect(() => {
    onRunningChange?.(isPending);
  }, [isPending, onRunningChange]);

  useEffect(() => () => onRunningChange?.(false), [onRunningChange]);

  // A finished restore shows its result; going back to it does not run anything again
  const finished = Boolean(data?.success) && !isPending;

  return (
    <WizardStep
      title={
        finished
          ? t("restore.execution.doneTitle")
          : t("restore.execution.title", "Restoring Device")
      }
      description={
        finished
          ? undefined
          : t("restore.execution.description", "Undoing all OCT modifications...")
      }
      onPrevious={isPending ? undefined : onPrevious}
      onNext={data?.success ? () => onComplete(data.steps) : undefined}
      isNextDisabled={!data?.success}
      isLoading={isPending}
      nextLabel={t("restore.execution.continue", "Continue")}
    >
      {isPending && (
        <div className="restore-execution__progress wz-status" role="status" aria-live="polite">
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
          <span className="wz-progress wz-progress--indeterminate" aria-hidden="true">
            <span className="wz-progress-bar" />
          </span>
        </div>
      )}

      {error && (
        <div className="restore-execution__error wz-status wz-status--error" role="alert">
          <span className="wz-icon" aria-hidden="true">
            {Icon.CircleX()}
          </span>
          <div className="wz-status-body">
            <p>
              {t("restore.execution.error", "Restore failed: {{message}}", {
                message: userErrorMessage(error),
              })}
            </p>
            <p className="restore-execution__hint">
              {t("restore.execution.error_hint", "Go back and try again.")}
            </p>
          </div>
        </div>
      )}

      {data && (
        <>
          {data.success ? (
            <output className="restore-execution__success wz-status wz-status--success">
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
          ) : (
            <div className="restore-execution__failed wz-status wz-status--error" role="alert">
              <span className="wz-icon" aria-hidden="true">
                {Icon.CircleX(24)}
              </span>
              <div className="wz-status-body">
                <strong className="wz-status-title">
                  {t("restore.execution.failed_title", "Restore incomplete")}
                </strong>
                <p>{t("restore.execution.error_hint", "Go back and try again.")}</p>
              </div>
            </div>
          )}
          {/* The log of the steps: open after a restore, its facts in the technical voice */}
          <details className="restore-execution__log" open>
            <summary>
              <span aria-hidden="true">{Icon.FileText(18)}</span>
              {t("restore.execution.logSummary", { count: data.steps.length })}
            </summary>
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
                  <span className="restore-execution__message">
                    {translateStepMessage(t, step)}
                  </span>
                  {step.duration_seconds > 0 && (
                    <span className="restore-execution__duration">
                      {step.duration_seconds.toFixed(1)}s
                    </span>
                  )}
                </div>
              ))}
            </div>
          </details>
        </>
      )}
    </WizardStep>
  );
}
