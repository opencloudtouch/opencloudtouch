import { useState } from "react";
import { useTranslation } from "react-i18next";
import { deleteDeviceById } from "../api/devices";
import { dissolveStereoPair } from "../api/stereoPairs";
import { useToast } from "../contexts/ToastContext";
import { Icon } from "./Icon";
import ConfirmDialog from "./ConfirmDialog";
import "./DeviceRemove.css";

interface RemoveDeviceProps {
  deviceId: string;
  name: string;
  ip: string;
  /** Offline devices get the emphasised button; the text differs only by the "reachable" remark. */
  offline: boolean;
  /** Called after the device was removed in the backend. */
  onRemoved: (deviceId: string) => void;
  /** A stereo pair card dissolves the pair instead of removing the device. */
  pair?: { id: number; left: string; right: string; onDissolved: () => void };
}

/**
 * Footer row of a device card: "Remove device" button and its confirmation dialog.
 * One place, one label in Presets and Local control, online and offline; only the emphasis follows the state.
 */
export default function RemoveDevice({
  deviceId,
  name,
  ip,
  offline,
  onRemoved,
  pair,
}: Readonly<RemoveDeviceProps>) {
  const { t } = useTranslation();
  const { show } = useToast();
  const [open, setOpen] = useState(false);

  const [busy, setBusy] = useState(false);

  /** The dialog stays open with a spinner until the answer is there. */
  const confirm = async () => {
    setBusy(true);
    await remove();
    setBusy(false);
    setOpen(false);
  };

  const remove = async () => {
    if (pair) {
      try {
        await dissolveStereoPair(pair.id);
        show(t("stereo.dissolved", { name }), "success", 6000);
        pair.onDissolved();
      } catch (err) {
        console.error("Failed to dissolve stereo pair:", err);
        show(t("stereo.dissolveFailed"), "error", 8000);
      }
      return;
    }
    try {
      await deleteDeviceById(deviceId);
      show(t("presets.deviceRemoved", { name }), "success", 6000);
      onRemoved(deviceId);
    } catch (err) {
      console.error("Failed to remove device:", err);
      show(t("presets.removeDeviceFailed", { name }), "error", 8000);
    }
  };

  const dissolveLabel = t("stereo.dissolve");
  let title = t("presets.removeDeviceTitle");
  let message = t(offline ? "presets.removeDeviceOffline" : "presets.removeDeviceOnline", { name });
  let confirmLabel = t("presets.removeDeviceConfirm");
  if (pair) {
    title = t("stereo.confirmDissolveTitle");
    message = t("stereo.confirmDissolveMessage", {
      name,
      left: pair.left,
      right: pair.right,
    });
    confirmLabel = dissolveLabel;
  }

  return (
    <>
      <div className="dm-foot">
        <button
          type="button"
          className={`btn dm-remove ${offline ? "btn-danger-outline" : "btn-ghost dm-quiet"}`}
          onClick={() => setOpen(true)}
          data-test="device-remove"
        >
          {Icon.Trash(18)} {pair ? dissolveLabel : t("presets.removeDevice")}
        </button>
      </div>
      <ConfirmDialog
        open={open}
        title={title}
        message={message}
        confirmLabel={confirmLabel}
        cancelLabel={t("common.cancel")}
        destructive
        busy={busy}
        busyLabel={t(pair ? "presets.dissolving" : "presets.removing")}
        onConfirm={() => void confirm()}
        onCancel={() => setOpen(false)}
      >
        <p className="dm-who">
          <span aria-hidden="true">{Icon.Speaker(20)}</span>
          <span className="dm-who-name">{name}</span>
          <span className="dm-who-ip ui-mono">{ip}</span>
        </p>
      </ConfirmDialog>
    </>
  );
}
