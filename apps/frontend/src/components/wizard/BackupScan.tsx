/**
 * BackupScan - Display scan results and backup set selection
 * Several backups of the selected device are offered by date and time (newest first).
 */
import { useTranslation } from "react-i18next";
import WizardStep from "./WizardStep";
import "./RestoreSteps.css";
import { translateValidationMessage } from "../../utils/restoreMessages";
import { useScanBackups } from "../../hooks/useRestore";
import type { ScanBackupsResponse, BackupSetResponse } from "../../api/restore";
import { useEffect, useState } from "react";
import { Icon } from "./Icon";
import { userErrorMessage } from "../../utils/errorMessages";

/** "YYYYMMDD[-HHMMSS]" from the backup name (UTC) → "YYYY-MM-DD[ HH:MM:SS UTC]". */
function formatBackupDate(value: string | null): string {
  const m = /^(\d{4})(\d{2})(\d{2})(?:-(\d{2})(\d{2})(\d{2}))?$/.exec(value ?? "");
  if (!m) return value ?? "";
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  return m[4] ? `${date} ${m[4]}:${m[5]}:${m[6]} UTC` : date;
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

  const [chosenDate, setChosenDate] = useState<string | null>(null);

  const scanResult = data as ScanBackupsResponse | undefined;
  const selected = scanResult?.selected_set ?? null;
  // Every backup of the selected device can be chosen (the server validated them all), newest first
  const offered =
    selected && !selected.is_legacy
      ? (scanResult?.all_sets ?? [])
          .filter((s) => s.device_id === selected.device_id)
          .sort((a, b) => (b.backup_date ?? "").localeCompare(a.backup_date ?? ""))
      : [];
  const chosen = offered.find((s) => s.backup_date === chosenDate) ?? selected;
  // A corrupt or empty archive must not be restored: the button stays disabled until another backup is chosen
  const hasInvalidFile = chosen?.files.some((f) => f.validation_status === "invalid") ?? false;

  return (
    <WizardStep
      stepNumber={stepNumber}
      title={t("restore.backup_scan.title", "Scanning for Backups")}
      description={t("restore.backup_scan.description", "Searching USB stick for backup files...")}
      onPrevious={onPrevious}
      onNext={chosen ? () => onBackupSelected(chosen) : undefined}
      isNextDisabled={!chosen || hasInvalidFile}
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
              {t("restore.backup_scan.error", "Scan failed: {{message}}", {
                message: userErrorMessage(error),
              })}
            </p>
            <button
              className="btn btn-secondary"
              onClick={() => scan({ device_ip: deviceIp, device_id: deviceId })}
            >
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
            <button
              className="btn btn-secondary"
              onClick={() => scan({ device_ip: deviceIp, device_id: deviceId })}
            >
              {Icon.Rotate(16)} {t("common.retry", "Retry")}
            </button>
          </div>
        </div>
      )}

      {scanResult?.error && scanResult.usb_mounted && (
        <div className="backup-scan__warning wz-status wz-status--warning" role="alert">
          <span className="wz-icon" aria-hidden="true">
            {Icon.Alert()}
          </span>
          <div className="wz-status-body">
            <p>{scanResult.error}</p>
          </div>
        </div>
      )}

      {chosen && (
        <div className="backup-scan__result">
          <h3>
            <span className="wz-icon" aria-hidden="true">
              {Icon.CircleCheck()}
            </span>
            {t("restore.backup_scan.found", "Backup found")}
            {chosen.is_legacy && ` (${t("restore.backup_scan.legacy", "legacy")})`}
          </h3>
          {offered.length > 1 ? (
            <div className="backup-scan__choice">
              <label htmlFor="backup-scan-set">
                {t("restore.backup_scan.choose_set", "Backup from")}
              </label>
              <select
                id="backup-scan-set"
                className="ui-select"
                value={chosen.backup_date ?? ""}
                onChange={(e) => setChosenDate(e.target.value)}
              >
                {offered.map((s) => (
                  <option key={s.backup_date} value={s.backup_date ?? ""}>
                    {formatBackupDate(s.backup_date)}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            chosen.backup_date && <p>{formatBackupDate(chosen.backup_date)}</p>
          )}
          <ul>
            {chosen.files.map((f) => (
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
