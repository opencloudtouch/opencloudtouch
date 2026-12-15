/**
 * Step 4: Backup Creation (tracker step 3)
 * Creates the backup via the API (Next stays `isNextDisabled={creating}`). The action button stays visible until a
 * backup succeeded: after a failure it turns into a "Retry" button, so the attempt can be repeated without leaving the step.
 * While `error` is set a warning hint is shown above the action bar (key setup.wizard.step4.nextWarning).
 * The failed state also recolours Next via `.wizard-step:has(.backup-error)` in Step4Backup.css.
 * Busy: the action button keeps focus (aria-disabled, no native disabled). When it is removed after a
 * success, focus moves to the success heading. Progress and success are announced in a persistent live region.
 * State model (WIZ-01, WIZ-02): the result lives in the wizard store (`saved`), so "Back" and re-entry show it
 * instead of offering the backup again. While the backup runs it shows the elapsed and the expected time and
 * Back is locked. After a reload during a backup (`saved.status === "interrupted"`) the step says that the
 * backup may still be running and offers to check the USB stick for it.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { createBackup, BackupResponse } from "../../api/wizard";
import { scanBackups, type ScanBackupsResponse } from "../../api/restore";
import { readBackupVolumes } from "./setupOutcome";
import type { BackupSaved } from "./setupWizardStore";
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
  onBackupFailed?: (error?: string) => void;
  /** Called when a backup request is sent, with its start time (epoch ms), so a reload can tell. */
  onBackupStarted?: (startedAt: number) => void;
  /** The step's stored result from an earlier visit or before a reload. */
  saved?: BackupSaved;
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
  onBackupStarted,
  onBusyChange,
  saved,
}: Readonly<Step4Props>) {
  const { t, i18n } = useTranslation();
  const [creating, setCreating] = useState(false);
  const [backupData, setBackupData] = useState<BackupResponse | null>(
    saved?.status === "succeeded" ? saved.data : null
  );
  const [error, setError] = useState(() =>
    saved?.status === "failed" ? saved.error || t("errors.unknown") : ""
  );
  // Start time of the running backup (elapsed display) and the current time, ticking while it runs
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // A backup that was running when the page was left: its end is unknown (WIZ-02)
  const [interruptedAt, setInterruptedAt] = useState<number | null>(
    saved?.status === "interrupted" ? saved.startedAt : null
  );
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<ScanBackupsResponse | null>(null);
  const [scanError, setScanError] = useState("");
  const successHeadingRef = useRef<HTMLHeadingElement>(null);
  const succeeded = Boolean(backupData?.success);

  // The action button disappears on success: hand focus to the result instead of <body>
  // A result restored from the store (re-entry) keeps focus on the step title
  const succeededAtMountRef = useRef(succeeded);
  useEffect(() => {
    if (succeeded && !succeededAtMountRef.current) successHeadingRef.current?.focus();
  }, [succeeded]);

  // Lock the header reboot while the backup runs; release it if the step unmounts mid-backup
  useEffect(() => {
    onBusyChange?.(creating);
  }, [creating, onBusyChange]);
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);

  useEffect(() => {
    if (!creating) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [creating]);

  const handleCreateBackup = async () => {
    if (creating) return;
    const start = Date.now();
    setCreating(true);
    setStartedAt(start);
    setNow(start);
    setError("");
    setInterruptedAt(null);
    setScanResult(null);
    setScanError("");
    onBackupStarted?.(start);

    try {
      const result = await createBackup({
        device_ip: deviceIp,
        device_id: deviceId,
      });

      setBackupData(result);
      onBackupComplete(result);

      if (!result.success) {
        setError(t("errors.unknown"));
        onBackupFailed?.(t("errors.unknown"));
      }
    } catch (err) {
      const message = userErrorMessage(err);
      setError(message);
      onBackupFailed?.(message);
    } finally {
      setCreating(false);
    }
  };

  /** After a reload during a backup: look on the USB stick for a backup of this speaker. */
  const handleCheckUsb = async () => {
    if (scanning) return;
    setScanning(true);
    setScanError("");
    setScanResult(null);
    try {
      setScanResult(await scanBackups({ device_ip: deviceIp, device_id: deviceId }));
    } catch (err) {
      setScanError(userErrorMessage(err));
    } finally {
      setScanning(false);
    }
  };

  let scanMessage = "";
  if (scanResult) {
    const found = scanResult.selected_set;
    if (!scanResult.usb_mounted) scanMessage = t("setup.wizard.step4.checkNoUsb");
    else if (found)
      scanMessage = t("setup.wizard.step4.checkFound", {
        date: found.backup_date ?? "—",
        count: found.files.length,
      });
    else scanMessage = t("setup.wizard.step4.checkNotFound");
  }

  let liveMessage = "";
  if (creating) liveMessage = t("setup.wizard.step4.progressMessage", { device: deviceName });
  else if (succeeded) liveMessage = t("setup.wizard.step4.successTitle");
  else if (scanning) liveMessage = t("setup.wizard.step4.checking");
  else if (scanMessage) liveMessage = scanMessage;

  let startLabel = t("setup.wizard.step4.btnCreate");
  if (error) startLabel = t("common.retry");
  else if (interruptedAt !== null) startLabel = t("setup.wizard.step4.btnStartAgain");

  const elapsedSeconds = startedAt ? Math.max(0, (now - startedAt) / 1000) : 0;

  return (
    <WizardStep
      stepNumber={3}
      title={t("setup.wizard.step4.title")}
      description={t("setup.wizard.step4.description")}
      warning={t("setup.wizard.step4.warning")}
      onNext={onNext}
      onPrevious={onPrevious}
      isNextDisabled={creating}
      previousLockedReason={creating ? t("setup.wizard.step4.backLocked") : undefined}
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
                  {error ? Icon.Rotate() : Icon.Save()} {startLabel}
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
            {/* Elapsed and expected time instead of an open-ended spinner (WIZ-02) */}
            <p className="progress-elapsed">
              {t("setup.wizard.step4.elapsed", { elapsed: formatDuration(elapsedSeconds, t) })}
            </p>
            <small className="progress-note">{t("setup.wizard.step4.expectedDuration")}</small>
          </div>
        )}

        {/* Reload during a backup: honest "may still be running" state with a check (WIZ-02) */}
        {interruptedAt !== null && !creating && !succeeded && (
          <div className="backup-interrupted wz-status wz-status--warning">
            <span className="wz-icon" aria-hidden="true">
              {Icon.Alert()}
            </span>
            <div className="wz-status-body">
              <strong>{t("setup.wizard.step4.interruptedTitle")}</strong>
              <p>
                {t("setup.wizard.step4.interruptedText", {
                  time: new Date(interruptedAt).toLocaleTimeString(i18n.language, {
                    hour: "2-digit",
                    minute: "2-digit",
                  }),
                })}
              </p>
              {scanMessage && <p className="backup-check-result">{scanMessage}</p>}
              {scanError && (
                <p className="backup-check-result" role="alert">
                  {scanError}
                </p>
              )}
              <div className="wz-status-actions">
                <button
                  className="btn btn-secondary backup-check-btn"
                  onClick={handleCheckUsb}
                  aria-disabled={scanning || undefined}
                  aria-busy={scanning || undefined}
                >
                  {scanning ? (
                    <>
                      <span className="spinner-small" />
                      {t("setup.wizard.step4.checking")}
                    </>
                  ) : (
                    <>
                      {Icon.Rotate()} {t("setup.wizard.step4.checkUsb")}
                    </>
                  )}
                </button>
              </div>
            </div>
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
