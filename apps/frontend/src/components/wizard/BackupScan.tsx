/**
 * BackupScan - Display scan results and backup set selection
 * Every failure is a translated, full sentence with a next step and a Retry in place.
 */
import { useTranslation } from "react-i18next";
import WizardStep from "./WizardStep";
import "./RestoreSteps.css";
import { translateValidationMessage } from "../../utils/restoreMessages";
import { useScanBackups } from "../../hooks/useRestore";
import type { ScanBackupsResponse, BackupSetResponse } from "../../api/restore";
import { useEffect } from "react";
import { Icon } from "./Icon";
import { userErrorMessage } from "../../utils/errorMessages";
import type { TFunction } from "i18next";

/**
 * The scan answers with English text only (no code yet), so the known cases are recognised by
 * their wording and every case gets a translated, full sentence with a next step. Unknown text is
 * kept only as technical detail.
 */
function scanProblemMessage(t: TFunction, raw: string): { message: string; technical?: string } {
  if (/no backup files/i.test(raw)) {
    return {
      message: t(
        "restore.backup_scan.no_backups",
        "No backup files were found on the USB stick. Check that the folder oct-backup is on the stick, then try again."
      ),
    };
  }
  if (/no matching backup/i.test(raw)) {
    return {
      message: t(
        "restore.backup_scan.no_match",
        "The USB stick holds no backup of this speaker. Plug in the stick with its backup and try again, or go back and choose the clean restore."
      ),
    };
  }
  return {
    message: t(
      "restore.backup_scan.problem",
      "Something went wrong while searching the USB stick. Plug the stick in again, then try again."
    ),
    technical: raw,
  };
}

interface BackupScanProps {
  readonly stepNumber: number;
  readonly deviceIp: string;
  readonly deviceId: string;
  readonly onBackupSelected: (backupSet: BackupSetResponse) => void;
  readonly onPrevious: () => void;
}

export default function BackupScan({
  stepNumber,
  deviceIp,
  deviceId,
  onBackupSelected,
  onPrevious,
}: Readonly<BackupScanProps>) {
  const { t } = useTranslation();
  const { mutate: scan, data, isPending, error } = useScanBackups();

  useEffect(() => {
    scan({ device_ip: deviceIp, device_id: deviceId });
  }, [deviceIp, deviceId, scan]);

  const scanResult = data as ScanBackupsResponse | undefined;
  const retryScan = () => scan({ device_ip: deviceIp, device_id: deviceId });
  const scanProblem =
    scanResult?.error && scanResult.usb_mounted ? scanProblemMessage(t, scanResult.error) : null;
  const errorCause = error ? userErrorMessage(error) : null;
  // A corrupt or empty archive must not be restored: the button stays disabled until another backup is chosen
  const hasInvalidFile =
    scanResult?.selected_set?.files.some((f) => f.validation_status === "invalid") ?? false;

  return (
    <WizardStep
      stepNumber={stepNumber}
      title={t("restore.backup_scan.title", "Scanning for Backups")}
      description={t("restore.backup_scan.description", "Searching USB stick for backup files...")}
      onPrevious={onPrevious}
      onNext={
        scanResult?.selected_set ? () => onBackupSelected(scanResult.selected_set!) : undefined
      }
      isNextDisabled={!scanResult?.selected_set || hasInvalidFile}
      isLoading={isPending}
      nextLabel={t("restore.backup_scan.use_backup", "Use This Backup")}
    >
      {isPending && (
        <div className="backup-scan__loading wz-status" role="status" aria-live="polite">
          <span className="wz-spinner" aria-hidden="true" />
          <p>{t("restore.backup_scan.scanning", "Scanning USB stick...")}</p>
        </div>
      )}

      {error && (
        <div className="backup-scan__error wz-status wz-status--error" role="alert">
          <span className="wz-icon" aria-hidden="true">
            {Icon.CircleX()}
          </span>
          <div className="wz-status-body">
            <p>
              {t(
                "restore.backup_scan.failed",
                "The USB stick could not be searched. Check that the speaker is switched on and reachable and that the stick is plugged in, then try again."
              )}
            </p>
            {errorCause && errorCause !== t("errors.unknown") && (
              <p className="ui-small">{errorCause}</p>
            )}
            <button type="button" className="btn btn-secondary" onClick={retryScan}>
              {Icon.Rotate(16)} {t("common.retry", "Retry")}
            </button>
          </div>
        </div>
      )}

      {scanResult && !scanResult.usb_mounted && (
        <div className="backup-scan__warning wz-status wz-status--warning" role="alert">
          <span className="wz-icon" aria-hidden="true">
            {Icon.Alert()}
          </span>
          <div className="wz-status-body">
            <p>
              {t(
                "restore.backup_scan.no_usb",
                "No USB stick detected. Please insert USB stick and retry."
              )}
            </p>
            <button type="button" className="btn btn-secondary" onClick={retryScan}>
              {Icon.Rotate(16)} {t("common.retry", "Retry")}
            </button>
          </div>
        </div>
      )}

      {scanProblem && (
        <div className="backup-scan__warning wz-status wz-status--warning">
          <span className="wz-icon" aria-hidden="true">
            {Icon.Alert()}
          </span>
          <div className="wz-status-body">
            {/* only the sentence is announced; the technical detail stays behind the disclosure */}
            <p role="alert">{scanProblem.message}</p>
            {scanProblem.technical && (
              <details>
                <summary>{t("errors.errorDetails", "Error details")}</summary>
                <code className="ui-mono ui-small">{scanProblem.technical}</code>
              </details>
            )}
            <button type="button" className="btn btn-secondary" onClick={retryScan}>
              {Icon.Rotate(16)} {t("common.retry", "Retry")}
            </button>
          </div>
        </div>
      )}

      {scanResult?.selected_set && (
        <div className="backup-scan__result">
          <h3>
            <span className="wz-icon" aria-hidden="true">
              {Icon.CircleCheck()}
            </span>
            {t("restore.backup_scan.found", "Backup found")}
            {scanResult.selected_set.is_legacy && ` (${t("restore.backup_scan.legacy", "legacy")})`}
          </h3>
          <ul>
            {scanResult.selected_set.files.map((f) => (
              <li key={f.filename}>
                <strong>{f.volume_type}</strong>{" "}
                <span className="backup-scan__filename">{f.filename}</span>
                {(f.validation_status === "warning" || f.validation_status === "invalid") && (
                  <span
                    className={`backup-scan__mismatch${f.validation_status === "invalid" ? " backup-scan__mismatch--invalid" : ""}`}
                  >
                    <span className="wz-icon" aria-hidden="true">
                      {Icon.Alert(18)}
                    </span>
                    <span>{translateValidationMessage(t, f)}</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </WizardStep>
  );
}
