import { useState } from "react";
import { useTranslation } from "react-i18next";
import ConfirmDialog from "../ConfirmDialog";
import { Icon } from "../Icon";
import { useDisableNativeServer } from "../../hooks/useDlna";
import { isApiErrorInstance } from "../../api/types";

interface Props {
  deviceId: string;
  serverId: string;
  serverName: string;
  /** `removed`: the server is gone; otherwise the user cancelled. */
  onClose: (removed: boolean) => void;
}

/** Confirm removal, busy until the speaker answered; when presets still use the server, list their slots and offer "remove anyway" (decision 29). */
export default function DlnaRemoveDialog({
  deviceId,
  serverId,
  serverName,
  onClose,
}: Readonly<Props>) {
  const { t } = useTranslation();
  const disable = useDisableNativeServer(deviceId);
  // Slot warning of the first attempt: shown next to the effect text, in a bordered notice.
  const [slotsNotice, setSlotsNotice] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [force, setForce] = useState(false);

  const remove = async () => {
    setFailed(false);
    try {
      await disable.mutateAsync({ serverId, force });
      onClose(true);
    } catch (e) {
      const slots =
        isApiErrorInstance(e) && e.code === "dlna_native_slots_affected" ? e.extra?.slots : null;
      if (Array.isArray(slots)) {
        setForce(true);
        setSlotsNotice(t("dlna.servers.removeSlots", { slots: slots.join(", ") }));
      } else {
        setFailed(true);
      }
    }
  };

  return (
    <ConfirmDialog
      // The stronger question is a new one: it starts on Cancel again
      key={String(force)}
      open
      destructive
      title={t("dlna.servers.removeTitle", { name: serverName })}
      message={t("dlna.servers.removeText")}
      busy={disable.isPending}
      busyLabel={t("dlna.servers.removing")}
      error={failed ? t("dlna.servers.removeFailed") : null}
      confirmLabel={force ? t("dlna.servers.removeAnyway") : t("dlna.servers.remove")}
      onConfirm={() => void remove()}
      onCancel={() => onClose(false)}
    >
      {slotsNotice && (
        <div className="wz-status wz-status--warning" role="alert">
          <span className="wz-icon" aria-hidden="true">
            {Icon.Alert(22)}
          </span>
          <div className="wz-status-body">
            <span className="wz-status-text">{slotsNotice}</span>
          </div>
        </div>
      )}
    </ConfirmDialog>
  );
}
