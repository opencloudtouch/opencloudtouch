/** Speaker the wizard works on: name, model, address, and its restart with the result below. */
import { useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Device, rebootDevice } from "../../api/devices";
import ConfirmDialog from "../ConfirmDialog";
import { Icon } from "./Icon";
import StepNotice from "./StepNotice";
import { speakerInUseMessage } from "../../utils/errorMessages";
import "./wizard-base.css";

interface DeviceInfoHeaderProps {
  readonly device: Device;
  /** Locks the restart, with the reason below it (while a step works on the speaker). */
  readonly rebootLocked?: boolean;
}

export default function DeviceInfoHeader({
  device,
  rebootLocked = false,
}: Readonly<DeviceInfoHeaderProps>) {
  const { t } = useTranslation();
  const [rebootState, setRebootState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  // Why OCT refused the restart, when it said so
  const [refusal, setRefusal] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const name = device.name || device.device_id;
  const sending = rebootState === "sending";

  // The result stands until the next action, and a step that starts is one
  if (rebootLocked && (rebootState === "sent" || rebootState === "error")) setRebootState("idle");

  const handleReboot = async () => {
    if (sending) return;
    setConfirmOpen(false);
    setRebootState("sending");
    try {
      await rebootDevice(device.device_id);
      setRebootState("sent");
    } catch (error) {
      console.error("reboot failed:", error);
      setRefusal(speakerInUseMessage(error));
      setRebootState("error");
    }
  };
  const ask = () => {
    if (!sending && !rebootLocked) setConfirmOpen(true);
  };

  return (
    <div className="device-info-header">
      <div className="device-info-main">
        <Link
          className="device-icon"
          to={`/?device=${device.device_id}`}
          aria-label={t("deviceHeader.backToDevice", { name })}
          title={t("deviceHeader.backToDevice", { name })}
        >
          {Icon.Speaker()}
        </Link>
        <div className="device-details">
          <h2 className="device-name">{name}</h2>
          <div className="device-meta">
            <span className="device-model">{device.model || "SoundTouch"}</span>
            <span className="device-separator">•</span>
            <span className="device-ip">{device.ip}</span>
          </div>
        </div>
      </div>
      <button
        className="btn btn-secondary btn-sm device-reboot"
        onClick={ask}
        // Locked by aria-disabled, not disabled: a step can lock it while it holds the focus
        aria-disabled={rebootLocked || sending || undefined}
        aria-busy={sending || undefined}
        aria-describedby={rebootLocked ? "device-reboot-locked" : undefined}
      >
        {sending ? <span className="spinner-small" aria-hidden="true" /> : Icon.Rotate()}
        {sending ? t("deviceHeader.sending") : t("deviceHeader.reboot")}
      </button>
      {rebootLocked && (
        <p id="device-reboot-locked" className="wizard-back-locked">
          {Icon.Lock(16)} <span>{t("deviceHeader.rebootLocked")}</span>
        </p>
      )}
      {rebootState === "sent" && <StepNotice tone="success" text={t("deviceHeader.sent")} />}
      {rebootState === "error" && (
        <StepNotice tone="error" text={refusal ?? t("deviceHeader.failed")}>
          <button className="btn btn-outline" onClick={ask}>
            {t("common.retry")}
          </button>
        </StepNotice>
      )}
      <ConfirmDialog
        open={confirmOpen}
        title={t("deviceHeader.reboot")}
        message={`${t("deviceHeader.confirmMessage", { name })} ${t("common.restartDuration")}`}
        confirmLabel={t("deviceHeader.reboot")}
        onConfirm={() => void handleReboot()}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
