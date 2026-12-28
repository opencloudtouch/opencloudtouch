/**
 * BackupScan - Display scan results and backup set selection
 * Several backups of the selected device are offered by date and time (newest first).
 */
import { useTranslation } from "react-i18next";
import WizardStep from "./WizardStep";
import RadioRows, { type RadioRow } from "./RadioRows";
import "./RestoreSteps.css";
import { translateValidationMessage } from "../../utils/restoreMessages";
import { useScanBackups } from "../../hooks/useRestore";
import type { ScanBackupsResponse, BackupSetResponse } from "../../api/restore";
import { useEffect, useState } from "react";
import { Icon } from "./Icon";
import { userErrorMessage } from "../../utils/errorMessages";

import { formatBackupDate, hasBackupTime } from "../../utils/backupDate";
import { formatBytes } from "../../utils/formatBytes";

/** The first corrupt or empty archive of a backup: such a backup cannot be restored. */
const invalidFile = (set: BackupSetResponse) =>
  set.files.find((f) => f.validation_status === "invalid");

interface BackupScanProps {
  readonly deviceIp: string;
  readonly deviceId: string;
  readonly onBackupSelected: (backupSet: BackupSetResponse) => void;
  readonly onPrevious: () => void;
}

export default function BackupScan({
  deviceIp,
  deviceId,
  onBackupSelected,
  onPrevious,
}: Readonly<BackupScanProps>) {
  const { t, i18n } = useTranslation();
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
  const fallback = selected ? [selected] : [];
  const sets = offered.length > 0 ? offered : fallback;
  const usable = sets.filter((s) => !invalidFile(s));
  // The server's choice if it can be restored, else the newest usable one
  const preselected = usable.find((s) => s.backup_date === selected?.backup_date) ?? usable[0];
  // A corrupt or empty archive cannot be chosen; with none left there is no way on but the clean restore
  const chosen = usable.find((s) => s.backup_date === chosenDate) ?? preselected;
  const newest = sets.length > 1 ? usable[0] : undefined;

  const rowOf = (set: BackupSetResponse): RadioRow => {
    const broken = invalidFile(set);
    const bytes = set.files.reduce((sum, f) => sum + (f.size_bytes ?? 0), 0);
    const warnings = set.files.filter((f) => f.validation_status === "warning");
    const facts = [
      bytes > 0 ? formatBytes(bytes, i18n.language) : "",
      hasBackupTime(set.backup_date) || !set.backup_date
        ? ""
        : t("restore.backup_scan.timeNotStored"),
      set.files.some((f) => f.is_pre_restore) ? t("restore.backup_scan.preRestore") : "",
      ...warnings.map((f) => translateValidationMessage(t, f)),
    ].filter(Boolean);
    let tag: RadioRow["tag"];
    if (broken) tag = { text: t("restore.backup_scan.unusable"), tone: "err" };
    else if (set === newest) tag = { text: t("restore.backup_scan.newest"), tone: "ok" };
    else if (set.is_legacy) tag = { text: t("restore.backup_scan.legacy"), tone: "mute" };
    else if (set.backup_date && !hasBackupTime(set.backup_date))
      tag = { text: t("restore.backup_scan.dateOnly"), tone: "mute" };
    return {
      id: set.backup_date ?? "",
      title: formatBackupDate(set.backup_date, i18n.language),
      tag,
      sub: facts.join(" · "),
      disabled: Boolean(broken),
      reason: broken && (
        <>
          <span aria-hidden="true">{Icon.CircleX(14)}</span>
          {translateValidationMessage(t, broken)}
        </>
      ),
    };
  };
  const onlyOne = sets.length === 1 && usable.length === 1;
  let title = t("restore.backup_scan.title", "Scanning for Backups");
  if (sets.length > 0) {
    title = t(onlyOne ? "restore.backup_scan.singleTitle" : "restore.backup_scan.pickTitle");
  }

  return (
    <WizardStep
      title={title}
      description={
        sets.length > 0
          ? undefined
          : t("restore.backup_scan.description", "Searching USB stick for backup files...")
      }
      onPrevious={onPrevious}
      onNext={() => chosen && onBackupSelected(chosen)}
      nextLabel={t("restore.confirm.action")}
      isNextDisabled={!chosen}
      isLoading={isPending}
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

      {sets.length > 0 && (
        <div className="backup-scan__result">
          {onlyOne ? (
            <div className="wz-radio wz-radio--static">
              <span className="wz-icon" aria-hidden="true">
                {Icon.ArchiveRestore(20)}
              </span>
              <span className="wz-radio-text">
                <span className="wz-radio-title">{rowOf(sets[0]!).title}</span>
                <span className="wz-radio-sub">
                  {[rowOf(sets[0]!).sub, t("restore.backup_scan.usedAsIs")]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
            </div>
          ) : (
            <RadioRows
              label={t("restore.backup_scan.groupLabel")}
              rows={sets.map(rowOf)}
              value={chosen?.backup_date ?? ""}
              onChange={setChosenDate}
            />
          )}
          {usable.length === 0 && (
            <output className="wz-status wz-status--warning">
              <span className="wz-icon" aria-hidden="true">
                {Icon.Alert()}
              </span>
              <div className="wz-status-body">
                <strong className="wz-status-title">
                  {t("restore.backup_scan.noneUsableTitle")}
                </strong>
                <p>{t("restore.backup_scan.noneUsable")}</p>
              </div>
            </output>
          )}
        </div>
      )}
    </WizardStep>
  );
}
