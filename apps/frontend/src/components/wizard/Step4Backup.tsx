/**
 * Step 4: Backup Creation (tracker step 3)
 * Creates the backup via the API (Back and Next are locked while it runs). The action button always stays visible:
 * after a failure it turns into "Retry", after a success into the secondary "Back up again".
 * A backup is recommended, not required: without one Next is the second choice and says what it does.
 * The result lives in the wizard memory, so going back shows it as it was left.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { createBackup, BackupResponse, BackupVolume } from "../../api/wizard";
import WizardStep from "./WizardStep";
import StepNotice from "./StepNotice";
import { Icon } from "./Icon";
import "./wizard-base.css";
import "./Step4Backup.css";
import { userErrorMessage } from "../../utils/errorMessages";
import { useWizardState } from "../../hooks/useWizardState";
import { busyProps } from "../../utils/busy";
import { formatBytes } from "../../utils/formatBytes";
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
  const { t, i18n } = useTranslation();
  const size = (megabytes: number) => formatBytes(megabytes * 1024 * 1024, i18n.language);
  const [creating, setCreating] = useState(false);
  const [backupData, setBackupData] = useWizardState<BackupResponse | null>("backup:data", null);
  const [error, setError] = useWizardState("backup:error", "");
  const done = Boolean(backupData?.success);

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
      busy={creating}
      nextLabel={done ? undefined : t("setup.wizard.step4.btnNextWithout")}
      actionPending={!done}
      status={done ? t("setup.wizard.step4.successTitle") : ""}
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
              {...busyProps(creating)}
            >
              {creating ? (
                <>
                  <span className="spinner-small" aria-hidden="true" />
                  {t("setup.wizard.step4.btnCreating")}
                </>
              ) : (
                <>
                  {error ? Icon.Rotate() : Icon.Save()} {backupButtonLabel}
                </>
              )}
            </button>
          </RepeatPanel>
        </div>

        {creating && (
          <output className="backup-progress wz-status">
            <div className="wz-status-body">
              <strong className="wz-status-title">
                {t("setup.wizard.step4.progressMessage", { device: deviceName })}
              </strong>
              <p>{t("setup.wizard.step4.progressNote")}</p>
            </div>
          </output>
        )}

        {error && (
          <StepNotice
            tone="error"
            className="backup-error"
            title={t("setup.wizard.step4.errorTitle")}
            text={error}
          />
        )}

        {backupData?.success && (
          <div className="backup-success wz-result">
            <span className="success-icon" aria-hidden="true">
              {Icon.CircleCheck(28)}
            </span>
            <h3 className="success-title">{t("setup.wizard.step4.successTitle")}</h3>
            <p className="success-message">{t("setup.wizard.step4.successHint")}</p>

            <h4 className="backup-files-title">{t("setup.wizard.step4.filesTitle")}</h4>
            <ul className="backup-files">
              {(backupData.volumes as unknown as BackupVolume[] | undefined)?.map(
                (vol: BackupVolume) => (
                  <li key={vol.volume} className="backup-file-item">
                    <span className="backup-file-icon" aria-hidden="true">
                      {Icon.Folder()}
                    </span>
                    <div className="backup-file-details">
                      <strong>{vol.volume}</strong>
                      <small>
                        {size(vol.size_mb)} &middot; {formatDuration(vol.duration_seconds, t)}
                      </small>
                    </div>
                    <code
                      className="backup-file-path"
                      tabIndex={0} // NOSONAR(S6845): keyboard-focusable so scrollable content can be scrolled
                    >
                      {vol.path}
                    </code>
                  </li>
                )
              )}
            </ul>

            <p className="success-message">
              {t("setup.wizard.step4.total", {
                size: size(backupData.total_size_mb),
                duration: formatDuration(backupData.total_duration_seconds, t),
              })}
            </p>
          </div>
        )}

        {/* What going on without a backup means, right above the button that does it */}
        {!done && !creating && (
          <p className="backup-next-warning">
            {Icon.Alert(20)}
            <span>{t("setup.wizard.step4.nextWarning")}</span>
          </p>
        )}
      </div>
    </WizardStep>
  );
}
