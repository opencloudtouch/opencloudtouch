import { useRef, useState } from "react";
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
  // The dialog stays open while the request runs (busy confirm, no second request) and shows a failure in place
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pendingRef = useRef(false);
  const busy = (value: boolean) => {
    pendingRef.current = value;
    setPending(value);
  };

  const remove = async () => {
    if (pendingRef.current) return;
    busy(true);
    setError(null);
    if (pair) {
      try {
        await dissolveStereoPair(pair.id);
        busy(false);
        setOpen(false);
        show(t("stereo.dissolved", "Stereopaar „{{name}}“ aufgelöst", { name }), "success", 6000);
        pair.onDissolved();
      } catch (err) {
        console.error("Failed to dissolve stereo pair:", err);
        busy(false);
        setError(t("stereo.dissolveFailed", "Das Stereopaar konnte nicht aufgelöst werden"));
      }
      return;
    }
    try {
      await deleteDeviceById(deviceId);
      busy(false);
      setOpen(false);
      show(t("presets.deviceRemoved", { name }), "success", 6000);
      onRemoved(deviceId);
    } catch (err) {
      console.error("Failed to remove device:", err);
      busy(false);
      setError(t("presets.removeDeviceFailed", { name }));
    }
  };

  const openDialog = () => {
    setError(null);
    setOpen(true);
  };

  // A running request cannot be abandoned half way: Cancel and Escape wait for its outcome
  const cancel = () => {
    if (pendingRef.current) return;
    setOpen(false);
    setError(null);
  };

  const dissolveLabel = t("stereo.dissolve", "Auflösen");
  let title = t("presets.removeDeviceTitle");
  let message = t(offline ? "presets.removeDeviceOffline" : "presets.removeDeviceOnline", { name });
  let confirmLabel = t("presets.removeDeviceConfirm");
  let pendingLabel = t("presets.removeDeviceRemoving");
  if (pair) {
    title = t("stereo.confirmDissolveTitle", "Stereopaar auflösen?");
    message = t(
      "stereo.confirmDissolveMessage",
      "„{{name}}“ wird aufgelöst. {{left}} und {{right}} spielen danach wieder einzeln.",
      { name, left: pair.left, right: pair.right }
    );
    confirmLabel = dissolveLabel;
    pendingLabel = t("stereo.dissolving");
  }
  if (error) confirmLabel = t("common.retry");

  return (
    <>
      <div className="dm-foot">
        <button
          type="button"
          className={`btn dm-remove ${offline ? "btn-danger-outline" : "btn-ghost dm-quiet"}`}
          onClick={openDialog}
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
        pending={pending}
        pendingLabel={pendingLabel}
        onConfirm={() => void remove()}
        onCancel={cancel}
      >
        <p className="dm-who">
          <span aria-hidden="true">{Icon.Speaker(20)}</span>
          <span className="dm-who-name">{name}</span>
          <span className="dm-who-ip ui-mono">{ip}</span>
        </p>
        {error && (
          <p
            className="wz-status wz-status--error dm-error"
            role="alert"
            data-test="device-remove-error"
          >
            <span className="wz-icon" aria-hidden="true">
              {Icon.CircleX(20)}
            </span>
            <span className="wz-status-body">{error}</span>
          </p>
        )}
      </ConfirmDialog>
    </>
  );
}
