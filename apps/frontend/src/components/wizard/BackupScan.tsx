/**
 * BackupScan - Display scan results and backup set selection
 * Props, hooks, effect, handlers and t() keys unchanged. Library components: StateBox (loading), Alert (error, warning),
 * ChecklistResults (one row per backup file with symbol and state word).
 */
import { useTranslation } from "react-i18next";
import WizardStep from "./WizardStep";
import "./RestoreSteps.css";
import { translateValidationMessage } from "../../utils/restoreMessages";
import { useScanBackups } from "../../hooks/useRestore";
import type { ScanBackupsResponse, BackupSetResponse } from "../../api/restore";
import { useEffect } from "react";
import { Icon } from "./Icon";
import { Alert, Button, Card, ChecklistResults, StateBox, type CheckResult } from "../../ui";
import { userErrorMessage } from "../../utils/errorMessages";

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
}: BackupScanProps) {
  const { t } = useTranslation();
  const { mutate: scan, data, isPending, error } = useScanBackups();

  useEffect(() => {
    scan({ device_ip: deviceIp, device_id: deviceId });
  }, [deviceIp, deviceId, scan]);

  const scanResult = data as ScanBackupsResponse | undefined;
  // A corrupt or empty archive must not be restored: the button stays disabled until another backup is chosen
  const hasInvalidFile =
    scanResult?.selected_set?.files.some((f) => f.validation_status === "invalid") ?? false;

  const retryButton = (
    <Button
      variant="secondary"
      icon={Icon.Rotate(16)}
      onClick={() => scan({ device_ip: deviceIp, device_id: deviceId })}
    >
      {t("common.retry", "Retry")}
    </Button>
  );

  const fileResults: CheckResult[] =
    scanResult?.selected_set?.files.map((f) => {
      const flagged = f.validation_status === "warning" || f.validation_status === "invalid";
      let status: CheckResult["status"] = "pass";
      if (f.validation_status === "invalid") status = "fail";
      else if (f.validation_status === "warning") status = "warn";
      return {
        id: f.filename,
        status,
        text: (
          <>
            <strong>{f.volume_type}</strong> <span className="backup-scan__filename">{f.filename}</span>
          </>
        ),
        detail: flagged ? (
          <span
            className={`backup-scan__mismatch${f.validation_status === "invalid" ? " backup-scan__mismatch--invalid" : ""}`}
          >
            {translateValidationMessage(t, f)}
          </span>
        ) : undefined,
      };
    }) ?? [];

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
      <div className="backup-scan wizard-stack">
        {isPending && (
          <StateBox
            className="backup-scan__loading"
            variant="loading"
            inline
            compact
            headingLevel={3}
            title={t("restore.backup_scan.scanning", "Scanning USB stick...")}
          />
        )}

        {error && (
          <Alert variant="error" emphasis="loud" className="backup-scan__error" actions={retryButton}>
            {t("restore.backup_scan.error", "Scan failed: {{message}}", {
              message: userErrorMessage(error),
            })}
          </Alert>
        )}

        {scanResult && !scanResult.usb_mounted && (
          <Alert variant="warning" className="backup-scan__warning" actions={retryButton}>
            {t(
              "restore.backup_scan.no_usb",
              "No USB stick detected. Please insert USB stick and retry."
            )}
          </Alert>
        )}

        {scanResult?.error && scanResult.usb_mounted && (
          <Alert variant="warning" className="backup-scan__warning">
            {scanResult.error}
          </Alert>
        )}

        {scanResult?.selected_set && (
          <Card as="section" className="backup-scan__result wizard-section">
            <h3 className="ui-h3 wizard-section-title">
              {t("restore.backup_scan.found", "Backup found")}
              {scanResult.selected_set.is_legacy &&
                ` (${t("restore.backup_scan.legacy", "legacy")})`}
            </h3>
            <ChecklistResults
              aria-label={t("restore.backup_scan.found", "Backup found")}
              results={fileResults}
              statusLabels={{
                pass: t("restore.backup_scan.status.valid", "Valid"),
                warn: t("restore.backup_scan.status.warning", "Warning"),
                fail: t("restore.backup_scan.status.invalid", "Invalid"),
                pending: t("setup.resultStatus.pending", "Open"),
              }}
            />
          </Card>
        )}
      </div>
    </WizardStep>
  );
}
