import { useTranslation } from "react-i18next";
import { focusSurroundings } from "../../utils/focus";
import { Icon } from "../Icon";
import "./SourceErrorAlert.css";

const KEYS: Record<number, string> = {
  0: "notSetUp",
  1608: "notFound",
  1602: "serviceUnreachable",
  1604: "badFormat",
  1615: "subFolders",
  // Decoder errors: the speaker cannot decode the file (e.g. hi-res FLAC).
  1652: "badFormat",
  3102: "badFormat",
  // Media server file gone (server answers 404), or the server sends no data for 20 s.
  1651: "fileMissing",
  3101: "fileMissing",
  1654: "serverNoAnswer",
  3103: "serverNoAnswer",
  1649: "brokenFile",
  1036: "busy",
  1653: "underrun",
  1655: "badPlaylist",
  3104: "badPlaylist",
};
// Warning: nothing broke or playback goes on, waiting or retrying helps (speaker busy, stutter,
// folder with only subfolders). Everything else is an error: nothing plays until the user acts.
const WARNING = new Set([1036, 1615, 1653]);

interface SourceErrorAlertProps {
  code: number;
  /** `MEDIA_SERVER_LOST`: OCT's code 0 for a media server lost while a track played. */
  name?: string;
  /** The speaker the message belongs to; named in its first line. */
  deviceName?: string;
  onDismiss: () => void;
}

/** Dismissible alert for a failed speaker press; the speaker's raw text is never shown. */
export default function SourceErrorAlert({
  code,
  name,
  deviceName,
  onDismiss,
}: Readonly<SourceErrorAlertProps>) {
  const { t } = useTranslation();
  const lost = name === "MEDIA_SERVER_LOST";
  const key = lost ? "serverLost" : (KEYS[code] ?? "generic");
  const warning = !lost && WARNING.has(code);
  // A warning is a polite <output> (implicit role=status); an error interrupts (role=alert)
  const Box = warning ? "output" : "div";
  /** The button goes away with the alert: the card takes its focus. */
  const close = (button: HTMLElement) => {
    const card = button.closest<HTMLElement>("section, .dv-main");
    if (card) {
      card.tabIndex = -1;
      card.focus({ preventScroll: true });
    } else focusSurroundings(button);
    onDismiss();
  };
  return (
    <Box
      className={`wz-status wz-status--${warning ? "warning" : "error"} pn-alert`}
      role={warning ? undefined : "alert"}
      data-testid="source-error"
    >
      <span className="wz-icon" aria-hidden="true">
        {warning ? Icon.Alert(20) : Icon.CircleX(20)}
      </span>
      <div className="wz-status-body">
        <span className="pn-head">
          <span className={`ui-badge ui-badge--${warning ? "warning" : "danger"}`}>
            {warning ? Icon.Alert(14) : Icon.CircleX(14)}
            {t(warning ? "devices.sourceError.warning" : "devices.sourceError.error")}
          </span>
          {deviceName && <span className="pn-device">{deviceName}</span>}
        </span>
        <span className="wz-status-title">{t(`devices.sourceError.${key}.title`)}</span>
        <span className="wz-status-text">{t(`devices.sourceError.${key}.body`)}</span>
      </div>
      {/* The close button is the alert's only focusable element, so Escape is handled on it. */}
      <button
        className="ui-alert-close"
        onClick={(e) => close(e.currentTarget)}
        onKeyDown={(e) => e.key === "Escape" && close(e.currentTarget)}
        aria-label={t("common.close")}
        title={t("common.close")}
      >
        {Icon.X(18)}
      </button>
    </Box>
  );
}
