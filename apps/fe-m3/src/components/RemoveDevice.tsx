import { useState } from "react";
import { useTranslation } from "react-i18next";
import { deleteDeviceById } from "../api/devices";
import { dissolveStereoPair } from "../api/stereoPairs";
import { useToast } from "../contexts/ToastContext";
import { Button, DescriptionList, Icon } from "../ui";
import ConfirmDialog from "./ConfirmDialog";

interface RemoveDeviceProps {
  deviceId: string;
  name: string;
  ip: string;
  /** Offline devices differ only by the remark in the dialog text (the button looks the same in every state). */
  offline: boolean;
  /** Called after the device was removed in the backend. */
  onRemoved: (deviceId: string) => void;
  /** A stereo pair card dissolves the pair instead of removing the device. */
  pair?: { id: number; left: string; right: string; onDissolved: () => void };
}

/**
 * Foot of a device card: the "Remove device" button and its confirmation dialog.
 * One place, one label and one look in every state; the dialog text carries the online or offline difference.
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

  const remove = async () => {
    if (pair) {
      try {
        await dissolveStereoPair(pair.id);
        show(t("stereo.dissolved", "Stereopaar „{{name}}“ aufgelöst", { name }), "success", 6000);
        pair.onDissolved();
      } catch (err) {
        console.error("Failed to dissolve stereo pair:", err);
        show(
          t("stereo.dissolveFailed", "Das Stereopaar konnte nicht aufgelöst werden"),
          "error",
          8000
        );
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

  const dissolveLabel = t("stereo.dissolve", "Auflösen");
  let title = t("presets.removeDeviceTitle");
  let message = t(offline ? "presets.removeDeviceOffline" : "presets.removeDeviceOnline", { name });
  let confirmLabel = t("presets.removeDeviceConfirm");
  if (pair) {
    title = t("stereo.confirmDissolveTitle", "Stereopaar auflösen?");
    message = t(
      "stereo.confirmDissolveMessage",
      "„{{name}}“ wird aufgelöst. {{left}} und {{right}} spielen danach wieder einzeln.",
      { name, left: pair.left, right: pair.right }
    );
    confirmLabel = dissolveLabel;
  }

  return (
    <>
      <div className="ui-dev-foot">
        <Button
          variant="danger-outline"
          icon={Icon.Trash(18)}
          onClick={() => setOpen(true)}
          data-test="device-remove"
        >
          {pair ? dissolveLabel : t("presets.removeDevice")}
        </Button>
      </div>
      <ConfirmDialog
        open={open}
        title={title}
        message={message}
        confirmLabel={confirmLabel}
        cancelLabel={t("common.cancel")}
        destructive
        onConfirm={() => {
          setOpen(false);
          void remove();
        }}
        onCancel={() => setOpen(false)}
      >
        <DescriptionList
          compact
          plain
          items={[
            { label: t("deviceRename.inputLabel"), value: name },
            { label: t("diagnostics.ip"), value: ip, mono: true },
          ]}
          emptyLabel={t("presets.unknownIp")}
        />
      </ConfirmDialog>
    </>
  );
}
