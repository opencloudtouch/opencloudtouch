/**
 * Device Info Header. File: components/wizard/DeviceInfoHeader.tsx
 * WIZ-16: the reboot is locked while a running operation must not be interrupted (restore, the setup
 * backup, step 7's own reboot). The lock uses aria-disabled plus a visible reason, so the button stays
 * focusable and says why it does nothing. The result of a reboot request stays visible as a word next
 * to the button (until the next request) and is announced: success in a polite live region that is
 * mounted empty, a failure as an alert.
 */
import { useId, useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Device, rebootDevice } from "../../api/devices";
import ConfirmDialog from "../ConfirmDialog";
import { Icon } from "./Icon";
import "./wizard-base.css"; // replaces DeviceInfoHeader.css
import "./DeviceInfoHeaderStatus.css";

interface DeviceInfoHeaderProps {
  readonly device: Device;
  /** Locks the reboot button (e.g. while a restore, the backup or the step's own reboot runs). */
  readonly rebootLocked?: boolean;
  /** Visible reason for the lock; defaults to the restore wording. */
  readonly rebootLockedReason?: string;
}

export default function DeviceInfoHeader({
  device,
  rebootLocked = false,
  rebootLockedReason,
}: Readonly<DeviceInfoHeaderProps>) {
  const { t } = useTranslation();
  const [rebootState, setRebootState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const reasonId = useId();
  const sending = rebootState === "sending";
  const inactive = rebootLocked || sending;
  const lockReason = rebootLockedReason ?? t("deviceHeader.rebootLocked");

  const handleOpen = () => {
    if (inactive) return;
    setConfirmOpen(true);
  };

  const handleReboot = async () => {
    setConfirmOpen(false);
    if (inactive) return;
    setRebootState("sending");
    try {
      await rebootDevice(device.device_id);
      setRebootState("sent");
    } catch {
      setRebootState("error");
    }
  };

  return (
    <div className="device-info-header">
      <div className="device-info-main">
        <Link
          className="device-icon"
          to={`/?device=${device.device_id}`}
          aria-label={t("deviceHeader.backToDevice", { name: device.name || device.device_id })}
          title={t("deviceHeader.backToDevice", { name: device.name || device.device_id })}
        >
          {Icon.Speaker()}
        </Link>
        <div className="device-details">
          <h2 className="device-name">{device.name || device.device_id}</h2>
          <div className="device-meta">
            <span className="device-model">{device.model || "SoundTouch"}</span>
            <span className="device-separator">•</span>
            <span className="device-ip">{device.ip}</span>
          </div>
        </div>
      </div>
      <div className="device-reboot">
        <button
          className="device-reboot-btn"
          onClick={handleOpen}
          aria-disabled={inactive || undefined}
          aria-busy={sending || undefined}
          aria-describedby={rebootLocked ? reasonId : undefined}
        >
          {sending ? <span className="spinner-small" /> : Icon.Rotate()}{" "}
          {sending ? t("deviceHeader.sending") : t("deviceHeader.reboot")}
        </button>
        {rebootLocked && (
          <span id={reasonId} className="device-reboot-note">
            {lockReason}
          </span>
        )}
        <span className="device-reboot-note device-reboot-note--success" role="status">
          {rebootState === "sent" && (
            <>
              <span aria-hidden="true">{Icon.Check(16)}</span> {t("deviceHeader.sent")}
            </>
          )}
        </span>
        {rebootState === "error" && (
          <span className="device-reboot-note device-reboot-note--error" role="alert">
            <span aria-hidden="true">{Icon.X(16)}</span> {t("deviceHeader.rebootFailed")}
          </span>
        )}
      </div>
      <ConfirmDialog
        open={confirmOpen}
        title={t("deviceHeader.reboot")}
        message={t("deviceHeader.confirmMessage", { name: device.name || device.device_id })}
        confirmLabel={t("deviceHeader.reboot")}
        onConfirm={handleReboot}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
