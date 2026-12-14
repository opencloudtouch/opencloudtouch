import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import ConfirmDialog from "../ConfirmDialog";
import { Icon } from "../Icon";
import { useDisableNativeServer } from "../../hooks/useDlna";
import { isApiErrorInstance } from "../../api/types";

interface Props {
  deviceId: string;
  serverId: string;
  serverName: string;
  onClose: () => void;
}

type Notice = { kind: "slots"; text: string } | { kind: "error"; text: string };

/** Confirm removal; when presets still use the server, list their slots and offer "remove anyway" (decision 29). */
export default function DlnaRemoveDialog({
  deviceId,
  serverId,
  serverName,
  onClose,
}: Readonly<Props>) {
  const { t } = useTranslation();
  const disable = useDisableNativeServer(deviceId);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [force, setForce] = useState(false);
  // Guards a second click before the mutation's pending state has rendered.
  const runningRef = useRef(false);

  const remove = async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    try {
      await disable.mutateAsync({ serverId, force });
      onClose();
    } catch (e) {
      const slots =
        isApiErrorInstance(e) && e.code === "dlna_native_slots_affected" ? e.extra?.slots : null;
      if (Array.isArray(slots)) {
        setForce(true);
        setNotice({
          kind: "slots",
          text: t("dlna.servers.removeSlots", { slots: slots.join(", ") }),
        });
      } else {
        setNotice({ kind: "error", text: t("dlna.servers.removeFailed") });
      }
    } finally {
      runningRef.current = false;
    }
  };

  return (
    <ConfirmDialog
      open
      destructive
      title={t("dlna.servers.removeTitle", { name: serverName })}
      message={t("dlna.servers.removeText")}
      confirmLabel={force ? t("dlna.servers.removeAnyway") : t("dlna.servers.remove")}
      onConfirm={() => void remove()}
      onCancel={onClose}
      pending={disable.isPending}
      pendingLabel={t("dlna.servers.removing")}
      // The escalation to "remove anyway" moves focus to Cancel: a second Enter cannot force it.
      refocusKey={force ? 1 : 0}
    >
      {/* Mounted empty: the slot warning is announced when it arrives. */}
      <output className="dlg-status">
        {notice?.kind === "slots" && (
          <span className="wz-status wz-status--warning">
            <span className="wz-icon" aria-hidden="true">
              {Icon.Alert(22)}
            </span>
            <span className="wz-status-body">
              <span className="wz-status-text">{notice.text}</span>
            </span>
          </span>
        )}
      </output>
      {notice?.kind === "error" && (
        <div className="wz-status wz-status--error" role="alert">
          <span className="wz-icon" aria-hidden="true">
            {Icon.CircleX(22)}
          </span>
          <div className="wz-status-body">
            <span className="wz-status-text">{notice.text}</span>
          </div>
        </div>
      )}
    </ConfirmDialog>
  );
}
