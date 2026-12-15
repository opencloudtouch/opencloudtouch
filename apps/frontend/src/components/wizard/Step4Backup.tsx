/**
 * Step 4: Backup Creation (tracker step 3)
 * Creates the backup via the API (Back and Next are locked while it runs). The action button always stays visible:
 * after a failure it turns into "Retry", after a success into the secondary "Create another backup".
 * The result lives in the wizard memory, so going back shows it as it was left.
 * While `error` is set a warning hint is shown above the action bar (key setup.wizard.step4.nextWarning).
 * The failed state also recolours Next via `.wizard-step:has(.backup-error)` in Step4Backup.css.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { createBackup, BackupResponse, BackupVolume } from "../../api/wizard";
import WizardStep from "./WizardStep";
import { Icon } from "./Icon";
import "./wizard-base.css";
import "./Step4Backup.css";
import { userErrorMessage } from "../../utils/errorMessages";
import { useWizardState } from "../../hooks/useWizardState";
import RepeatPanel from "./RepeatPanel";

/** Format seconds into human-readable "Xm Ys" / "Xs" using i18n */
function formatDuration(
  seconds: number,
  t: (key: string, opts?: Record<string, unknown>) => string
): string {
  const totalSeconds = Math.round(seconds);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  if (mins > 0) {
    return t("setup.wizard.step4.durationMinSec", { min: mins, sec: secs });
  }
  return t("setup.wizard.step4.durationSec", { sec: secs });
}

interface Step4Props {
  deviceId: string;
  deviceIp: string;
  deviceName: string;
  onNext: () => void;
  onPrevious: () => void;
  onBackupComplete: (backupData: BackupResponse) => void;
}

export default function Step4Backup({
  deviceId,
  deviceIp,
  deviceName,
  onNext,
  onPrevious,
  onBackupComplete,
}: Readonly<Step4Props>) {
  const { t } = useTranslation();
  const [creating, setCreating] = useState(false);
  const [backupData, setBackupData] = useWizardState<BackupResponse | null>("backup:data", null);
  const [error, setError] = useWizardState("backup:error", "");
  const done = Boolean(backupData?.success);

  const handleCreateBackup = async () => {
    setCreating(true);
    setError("");

    try {
      const result = await createBackup({
        device_ip: deviceIp,
        device_id: deviceId,
      });

      setBackupData(result);
      onBackupComplete(result);

      if (!result.success) {
        setError(t("errors.unknown"));
      }
    } catch (err) {
      const message = userErrorMessage(err);
      setError(message);
    } finally {
      setCreating(false);
    }
  };

  let backupButtonLabel = t("setup.wizard.step4.btnCreate");
  if (error) backupButtonLabel = t("common.retry");
  else if (done) backupButtonLabel = t("setup.wizard.step4.btnCreateAgain");

  return (
    <WizardStep
      title={t("setup.wizard.step4.title")}
      description={t("setup.wizard.step4.description")}
      warning={t("setup.wizard.step4.warning")}
      onNext={onNext}
      onPrevious={onPrevious}
      isPreviousDisabled={creating}
      isNextDisabled={creating}
    >
      <div className="backup">
        {/* Backup Action: always shown, so a failed attempt can be retried and a finished one repeated
            (a new backup never overwrites an earlier one) */}
        <div className="backup-selection">
          <h3 className="backup-title">{t("setup.wizard.step4.sectionTitle")}</h3>
          <p className="backup-info">{t("setup.wizard.step4.backupInfo")}</p>

          <RepeatPanel finished={done}>
            <button
              className={`btn ${done ? "btn-outline" : "btn-primary"} backup-create-btn`}
              onClick={handleCreateBackup}
              disabled={creating}
            >
              {creating ? (
                t("setup.wizard.step4.btnCreating")
              ) : (
                <>
                  {error ? Icon.Rotate() : Icon.Save()} {backupButtonLabel}
                </>
              )}
            </button>
          </RepeatPanel>
        </div>

        {/* Backup Progress/Error */}
        {creating && (
          <div className="backup-progress wz-status" role="status" aria-live="polite">
            <div className="progress-icon">
              <div className="spinner-large" />
            </div>
            <p className="progress-message">
              {t("setup.wizard.step4.progressMessage", { device: deviceName })}
            </p>
            <small className="progress-note">{t("setup.wizard.step4.progressNote")}</small>
          </div>
        )}

        {error && (
          <div className="backup-error wz-status wz-status--error" role="alert">
            <div className="error-icon" role="img" aria-label={t("setup.wizard.step4.errorTitle")}>
              {Icon.CircleX(28)}
            </div>
            <div className="error-content">
              <strong>{t("setup.wizard.step4.errorTitle")}</strong>
              <p>{error}</p>
            </div>
          </div>
        )}

        {/* Backup Success */}
        {backupData?.success && (
          <div className="backup-success wz-result">
            <div
              className="success-icon"
              role="img"
              aria-label={t("setup.wizard.step4.successTitle")}
            >
              {Icon.CircleCheck(28)}
            </div>
            <h3 className="success-title">{t("setup.wizard.step4.successTitle")}</h3>
            <div className="backup-location-hint">
              <span className="backup-location-icon">{Icon.Plug(20)}</span>
              <span>{t("setup.wizard.step4.successHint")}</span>
            </div>

            <div className="backup-files">
              <h4 className="backup-files-title">{t("setup.wizard.step4.filesTitle")}</h4>
              {(backupData.volumes as unknown as BackupVolume[] | undefined)?.map(
                (vol: BackupVolume) => (
                  <div key={vol.volume} className="backup-file-item">
                    <span className="backup-file-icon">{Icon.Folder()}</span>
                    <div className="backup-file-details">
                      <strong>{vol.volume}</strong>
                      <small>
                        {vol.size_mb.toFixed(2)} MB &middot;{" "}
                        {formatDuration(vol.duration_seconds, t)}
                      </small>
                    </div>
                    <code
                      className="backup-file-path"
                      tabIndex={0} // NOSONAR(S6845): keyboard-focusable so scrollable content can be scrolled
                    >
                      {vol.path}
                    </code>
                  </div>
                )
              )}
            </div>

            <div className="backup-summary">
              <strong>{t("setup.wizard.step4.totalLabel")}</strong>{" "}
              {backupData.total_size_mb.toFixed(2)} MB in{" "}
              {formatDuration(backupData.total_duration_seconds, t)}
            </div>
          </div>
        )}

        {/* Failed backup, Next still enabled: make the risk explicit right above the action bar */}
        {error && !creating && (
          <div className="backup-next-warning" role="alert">
            {Icon.Alert(20)}
            <span>{t("setup.wizard.step4.nextWarning")}</span>
          </div>
        )}
      </div>
    </WizardStep>
  );
}
