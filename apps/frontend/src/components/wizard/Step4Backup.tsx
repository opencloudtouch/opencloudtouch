/**
 * Step 4: Backup Creation (tracker step 3)
 * Creates the backup via the API (Next stays `isNextDisabled={creating}`). The action button stays visible until a
 * backup succeeded: after a failure it turns into a "Retry" button, so the attempt can be repeated without leaving the step.
 * While `error` is set a warning hint is shown above the action bar (key setup.wizard.step4.nextWarning).
 * The failed state also recolours Next via `.wizard-step:has(.backup-error)` in Step4Backup.css.
 * Busy: the action button keeps focus (aria-disabled, no native disabled). When it is removed after a
 * success, focus moves to the success heading. Progress and success are announced in a persistent live region.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { createBackup, BackupResponse } from "../../api/wizard";
import { readBackupVolumes } from "./setupOutcome";
import WizardStep from "./WizardStep";
import { Icon } from "./Icon";
import WizardLiveStatus from "./WizardLiveStatus";
import "./wizard-base.css";
import "./Step4Backup.css";
import { userErrorMessage } from "../../utils/errorMessages";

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
  /** Called when a backup attempt fails (request error or success=false), so the wizard records it. */
  onBackupFailed?: () => void;
  /** Reports while the backup runs, so the wizard can lock the header reboot (WIZ-16). */
  onBusyChange?: (busy: boolean) => void;
}

export default function Step4Backup({
  deviceId,
  deviceIp,
  deviceName,
  onNext,
  onPrevious,
  onBackupComplete,
  onBackupFailed,
  onBusyChange,
}: Readonly<Step4Props>) {
  const { t } = useTranslation();
  const [creating, setCreating] = useState(false);
  const [backupData, setBackupData] = useState<BackupResponse | null>(null);
  const [error, setError] = useState("");
  const successHeadingRef = useRef<HTMLHeadingElement>(null);
  const succeeded = Boolean(backupData?.success);

  // The action button disappears on success: hand focus to the result instead of <body>
  useEffect(() => {
    if (succeeded) successHeadingRef.current?.focus();
  }, [succeeded]);

  // Lock the header reboot while the backup runs; release it if the step unmounts mid-backup
  useEffect(() => {
    onBusyChange?.(creating);
  }, [creating, onBusyChange]);
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);

  const handleCreateBackup = async () => {
    if (creating) return;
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
        onBackupFailed?.();
      }
    } catch (err) {
      const message = userErrorMessage(err);
      setError(message);
      onBackupFailed?.();
    } finally {
      setCreating(false);
    }
  };

  let liveMessage = "";
  if (creating) liveMessage = t("setup.wizard.step4.progressMessage", { device: deviceName });
  else if (succeeded) liveMessage = t("setup.wizard.step4.successTitle");

  return (
    <WizardStep
      stepNumber={3}
      title={t("setup.wizard.step4.title")}
      description={t("setup.wizard.step4.description")}
      warning={t("setup.wizard.step4.warning")}
      onNext={onNext}
      onPrevious={onPrevious}
      isNextDisabled={creating}
    >
      <div className="backup">
        <WizardLiveStatus message={liveMessage} />
        {/* Backup Action: shown until a backup succeeded, so a failed attempt can be repeated */}
        {!backupData?.success && (
          <div className="backup-selection">
            <h3 className="backup-title">{t("setup.wizard.step4.sectionTitle")}</h3>
            <p className="backup-info">{t("setup.wizard.step4.backupInfo")}</p>

            <button
              className="btn btn-primary backup-create-btn"
              onClick={handleCreateBackup}
              aria-disabled={creating || undefined}
              aria-busy={creating || undefined}
            >
              {creating ? (
                <>
                  <span className="spinner-small" />
                  {t("setup.wizard.step4.btnCreating")}
                </>
              ) : (
                <>
                  {error ? Icon.Rotate() : Icon.Save()}{" "}
                  {error ? t("common.retry") : t("setup.wizard.step4.btnCreate")}
                </>
              )}
            </button>
          </div>
        )}

        {/* Backup Progress/Error */}
        {creating && (
          <div className="backup-progress wz-status">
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
            <div className="error-icon" aria-hidden="true">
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
            <div className="success-icon" aria-hidden="true">
              {Icon.CircleCheck(28)}
            </div>
            <h3 ref={successHeadingRef} tabIndex={-1} className="success-title">
              {t("setup.wizard.step4.successTitle")}
            </h3>
            <div className="backup-location-hint">
              <span className="backup-location-icon">{Icon.Plug(20)}</span>
              <span>{t("setup.wizard.step4.successHint")}</span>
            </div>

            <div className="backup-files">
              <h4 className="backup-files-title">{t("setup.wizard.step4.filesTitle")}</h4>
              {readBackupVolumes(backupData).map((vol) => (
                <div key={vol.volume} className="backup-file-item">
                  <span className="backup-file-icon">{Icon.Folder()}</span>
                  <div className="backup-file-details">
                    <strong>{vol.volume}</strong>
                    <small>
                      {vol.size_mb.toFixed(2)} MB &middot; {formatDuration(vol.duration_seconds, t)}
                    </small>
                  </div>
                  <code
                    className="backup-file-path"
                    tabIndex={0} // NOSONAR(S6845): keyboard-focusable so scrollable content can be scrolled
                  >
                    {vol.path}
                  </code>
                </div>
              ))}
            </div>

            <div className="backup-summary">
              <strong>{t("setup.wizard.step4.totalLabel")}</strong>{" "}
              {backupData.total_size_mb.toFixed(2)} MB in{" "}
              {formatDuration(backupData.total_duration_seconds, t)}
            </div>
          </div>
        )}

        {/* Failed backup, Next still enabled: make the risk explicit right above the action bar.
            A plain callout: the failure itself is already announced once by the error alert (WIZ-09). */}
        {error && !creating && (
          <div className="backup-next-warning">
            {Icon.Alert(20)}
            <span>{t("setup.wizard.step4.nextWarning")}</span>
          </div>
        )}
      </div>
    </WizardStep>
  );
}
