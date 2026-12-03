/** Device header of every wizard step: the library DeviceHeader plus the reboot confirmation dialog. */
import { useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Device, rebootDevice } from "../../api/devices";
import ConfirmDialog from "../ConfirmDialog";
import { DeviceHeader, type RebootState } from "../../ui";
import "./wizard-base.css";

interface DeviceInfoHeaderProps {
  readonly device: Device;
  /** Disables the reboot button (e.g. while a restore is running). */
  readonly rebootLocked?: boolean;
}

export default function DeviceInfoHeader({ device, rebootLocked = false }: DeviceInfoHeaderProps) {
  const { t } = useTranslation();
  const [rebootState, setRebootState] = useState<"idle" | "sent" | "error">("idle");
  const [confirmOpen, setConfirmOpen] = useState(false);

  const handleReboot = async () => {
    setConfirmOpen(false);
    try {
      await rebootDevice(device.device_id);
      setRebootState("sent");
      setTimeout(() => setRebootState("idle"), 5000);
    } catch {
      setRebootState("error");
      setTimeout(() => setRebootState("idle"), 5000);
    }
  };

  const displayName = device.name || device.device_id;
  const state: RebootState = rebootLocked ? "locked" : rebootState;
  let announcement = "";
  if (rebootState === "sent") announcement = t("deviceHeader.sent");
  else if (rebootState === "error") announcement = t("common.error");

  return (
    <>
      <DeviceHeader
        className="device-info-header"
        name={
          <Link
            className="wizard-device-link"
            to={`/?device=${device.device_id}`}
            aria-label={t("deviceHeader.backToDevice", { name: displayName })}
            title={t("deviceHeader.backToDevice", { name: displayName })}
          >
            {displayName}
          </Link>
        }
        model={device.model || "SoundTouch"}
        ip={device.ip}
        reboot={{
          state,
          labels: {
            idle: t("deviceHeader.reboot"),
            busy: t("deviceHeader.reboot"),
            sent: t("deviceHeader.sent"),
            error: t("common.error"),
          },
          reason: t("deviceHeader.rebootLocked"),
          onClick: () => setConfirmOpen(true),
        }}
        announcement={announcement}
      />
      <ConfirmDialog
        open={confirmOpen}
        title={t("deviceHeader.reboot")}
        message={t("deviceHeader.confirmMessage", { name: displayName })}
        confirmLabel={t("deviceHeader.reboot")}
        onConfirm={handleReboot}
        onCancel={() => setConfirmOpen(false)}
      />
    </>
  );
}
