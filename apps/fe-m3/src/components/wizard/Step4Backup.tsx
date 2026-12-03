/**
 * Step 4: Backup Creation (tracker step 3)
 * Creates the backup via the API (Next stays `isNextDisabled={creating}`). The action button stays visible until a
 * backup succeeded: after a failure it turns into a "Retry" button, so the attempt can be repeated without leaving the step.
 * While `error` is set a warning hint is shown above the action bar (key setup.wizard.step4.nextWarning).
 * Library components: Button (busy), ProgressBar (indeterminate with elapsed time), Alert, ResultCard, KeyValueList.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { createBackup, BackupResponse, BackupVolume } from "../../api/wizard";
import WizardStep from "./WizardStep";
import CopyableCommand from "./CopyableCommand";
import { Icon } from "./Icon";
import { Alert, Button, KeyValueList, ProgressBar, ResultCard } from "../../ui";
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
}

export default function Step4Backup({
  deviceId,
  deviceIp,
  deviceName,
  onNext,
  onPrevious,
  onBackupComplete,
}: Step4Props) {
  const { t } = useTranslation();
  const [creating, setCreating] = useState(false);
  const [backupData, setBackupData] = useState<BackupResponse | null>(null);
  const [error, setError] = useState("");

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

  const volumes = (backupData?.volumes as unknown as BackupVolume[] | undefined) ?? [];
  const fileItems = volumes.map((vol: BackupVolume) => ({
    id: vol.volume,
    term: vol.volume,
    description: (
      <>
        <span>
          {vol.size_mb.toFixed(2)} MB &middot; {formatDuration(vol.duration_seconds, t)}
        </span>
        <CopyableCommand compact command={vol.path} label={vol.volume} />
      </>
    ),
  }));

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
      <div className="backup wizard-stack">
        {/* Backup Action: shown until a backup succeeded, so a failed attempt can be repeated */}
        {!backupData?.success && (
          <section className="backup-selection wizard-section">
            <h3 className="ui-h3 wizard-section-title">{t("setup.wizard.step4.sectionTitle")}</h3>
            <p className="backup-info">{t("setup.wizard.step4.backupInfo")}</p>

            <Button
              className="backup-create-btn"
              busy={creating}
              icon={error ? Icon.Rotate(18) : Icon.Save(18)}
              onClick={handleCreateBackup}
            >
              {creating
                ? t("setup.wizard.step4.btnCreating")
                : error
                  ? t("common.retry")
                  : t("setup.wizard.step4.btnCreate")}
            </Button>
          </section>
        )}

        {/* Backup Progress/Error */}
        {creating && (
          <div className="backup-progress" role="status" aria-live="polite">
            <ProgressBar
              indeterminate
              showElapsed
              label={t("setup.wizard.step4.progressMessage", { device: deviceName })}
              hint={t("setup.wizard.step4.progressNote")}
            />
          </div>
        )}

        {error && (
          <Alert
            variant="error"
            emphasis="loud"
            className="backup-error"
            title={t("setup.wizard.step4.errorTitle")}
          >
            {error}
          </Alert>
        )}

        {/* Backup Success */}
        {backupData?.success && (
          <ResultCard
            className="backup-success"
            tone="success"
            title={t("setup.wizard.step4.successTitle")}
            message={t("setup.wizard.step4.successHint")}
          >
            <div className="backup-files">
              <h4 className="ui-label backup-files-title">{t("setup.wizard.step4.filesTitle")}</h4>
              <KeyValueList
                items={[
                  ...fileItems,
                  {
                    id: "total",
                    term: t("setup.wizard.step4.totalLabel"),
                    description: `${backupData.total_size_mb.toFixed(2)} MB \u00b7 ${formatDuration(backupData.total_duration_seconds, t)}`,
                  },
                ]}
              />
            </div>
          </ResultCard>
        )}

        {/* Failed backup, Next still enabled: make the risk explicit right above the action bar */}
        {error && !creating && (
          <Alert variant="warning" className="backup-next-warning">
            {t("setup.wizard.step4.nextWarning")}
          </Alert>
        )}
      </div>
    </WizardStep>
  );
}
