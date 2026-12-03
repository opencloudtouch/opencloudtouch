/**
 * RestoreExecution - Step-by-step restore progress view
 * Props, hooks, effect, handlers, request mapping and t() keys unchanged. Library components: ProgressBar (indeterminate with
 * elapsed time), StatusList (one row per restore step with symbol, state word and duration) and Alert.
 */
import { useTranslation } from "react-i18next";
import WizardStep from "./WizardStep";
import "./RestoreSteps.css";
import { STEP_LABELS } from "./restoreStepLabels";
import { translateStepLabel, translateStepMessage } from "../../utils/restoreMessages";
import { useExecuteRestore } from "../../hooks/useRestore";
import type {
  RestoreWizardRequest,
  RestoreStepResponse,
  BackupSetResponse,
} from "../../api/restore";
import { useEffect } from "react";
import { Alert, ProgressBar, StatusList, type StatusItemState } from "../../ui";
import { userErrorMessage } from "../../utils/errorMessages";

interface RestoreExecutionProps {
  readonly stepNumber: number;
  readonly deviceIp: string;
  readonly deviceId: string;
  readonly restoreType: "backup" | "clean";
  readonly backupSet: BackupSetResponse | null;
  readonly onComplete: (steps: RestoreStepResponse[]) => void;
  readonly onPrevious: () => void;
  /** Reports whether the restore request is running (the wizard locks the device reboot button). */
  readonly onRunningChange?: (running: boolean) => void;
}

const STATUS_STATE: Record<string, StatusItemState> = {
  pending: "pending",
  in_progress: "running",
  completed: "done",
  skipped: "skipped",
  failed: "failed",
};

export default function RestoreExecution({
  stepNumber,
  deviceIp,
  deviceId,
  restoreType,
  backupSet,
  onComplete,
  onPrevious,
  onRunningChange,
}: RestoreExecutionProps) {
  const { t } = useTranslation();
  const { mutate: restore, data, isPending, error } = useExecuteRestore();

  useEffect(() => {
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
    restore(request);
  }, [deviceIp, deviceId, restoreType, backupSet, restore]);

  useEffect(() => {
    onRunningChange?.(isPending);
  }, [isPending, onRunningChange]);

  useEffect(() => () => onRunningChange?.(false), [onRunningChange]);

  return (
    <WizardStep
      stepNumber={stepNumber}
      title={t("restore.execution.title", "Restoring Device")}
      description={t("restore.execution.description", "Undoing all OCT modifications...")}
      onPrevious={isPending ? undefined : onPrevious}
      onNext={data?.success ? () => onComplete(data.steps) : undefined}
      isNextDisabled={!data?.success}
      isLoading={isPending}
      nextLabel={t("restore.execution.continue", "Continue")}
    >
      <div className="restore-execution wizard-stack">
        {isPending && (
          <>
            <div className="restore-execution__progress" role="status" aria-live="polite">
              <ProgressBar
                indeterminate
                showElapsed
                label={t("restore.execution.running", "Restore in progress...")}
                hint={
                  <span className="restore-execution__hint">
                    {t(
                      "restore.execution.running_hint",
                      "This can take several minutes (usually 8 to 9). Keep this page open and do not disconnect the device."
                    )}
                  </span>
                }
              />
            </div>
            <Alert variant="warning" className="restore-execution__warning">
              {t(
                "restore.execution.running_warning",
                "Do not restart the device and do not remove its power while the restore is running."
              )}
            </Alert>
          </>
        )}

        {error && (
          <Alert variant="error" emphasis="loud" className="restore-execution__error">
            <p>
              {t("restore.execution.error", "Restore failed: {{message}}", {
                message: userErrorMessage(error),
              })}
            </p>
            <p className="restore-execution__hint">
              {t("restore.execution.error_hint", "Go back and try again.")}
            </p>
          </Alert>
        )}

        {data && (
          <>
            <div className="restore-execution__steps">
              <StatusList
                aria-label={t("restore.execution.title", "Restoring Device")}
                stateLabels={{
                  pending: t("restore.status.pending", { defaultValue: "Pending" }),
                  running: t("restore.status.in_progress", { defaultValue: "In progress" }),
                  done: t("restore.status.completed", { defaultValue: "Completed" }),
                  skipped: t("restore.status.skipped", { defaultValue: "Skipped" }),
                  failed: t("restore.status.failed", { defaultValue: "Failed" }),
                }}
                items={data.steps.map((step) => ({
                  id: step.name,
                  label: translateStepLabel(t, step.name, STEP_LABELS[step.name]),
                  status: STATUS_STATE[step.status] ?? "pending",
                  message: (
                    <span className="restore-execution__message">
                      {translateStepMessage(t, step)}
                    </span>
                  ),
                  duration:
                    step.duration_seconds > 0 ? `${step.duration_seconds.toFixed(1)}s` : undefined,
                }))}
              />
            </div>
            {data.success ? (
              <Alert variant="success" className="restore-execution__success">
                {t(
                  "restore.execution.success",
                  "All steps completed successfully! Total: {{time}}s",
                  {
                    time: data.total_duration_seconds.toFixed(1),
                  }
                )}
              </Alert>
            ) : (
              <Alert
                variant="error"
                emphasis="loud"
                className="restore-execution__failed"
                title={t("restore.execution.failed_title", "Restore incomplete")}
              >
                {t("restore.execution.error_hint", "Go back and try again.")}
              </Alert>
            )}
          </>
        )}
      </div>
    </WizardStep>
  );
}
