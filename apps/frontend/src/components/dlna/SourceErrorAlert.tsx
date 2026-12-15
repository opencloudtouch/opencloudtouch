import { useTranslation } from "react-i18next";
import { Icon } from "../Icon";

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
const WARNING = new Set([0, 1604, 1615, 1649, 1652, 3102]);

interface SourceErrorAlertProps {
  code: number;
  /** `MEDIA_SERVER_LOST`: OCT's code 0 for a media server lost while a track played. */
  name?: string;
  onDismiss: () => void;
}

/** Dismissible alert for a failed speaker press; the speaker's raw text is never shown. */
export default function SourceErrorAlert({
  code,
  name,
  onDismiss,
}: Readonly<SourceErrorAlertProps>) {
  const { t } = useTranslation();
  const lost = name === "MEDIA_SERVER_LOST";
  const key = lost ? "serverLost" : (KEYS[code] ?? "generic");
  const warning = !lost && WARNING.has(code);
  return (
    <div
      className={`wz-status wz-status--${warning ? "warning" : "error"}`}
      role="alert"
      data-testid="source-error"
    >
      <span className="wz-icon" aria-hidden="true">
        {warning ? Icon.Alert(20) : Icon.CircleX(20)}
      </span>
      <div className="wz-status-body">
        <span className="wz-status-title">{t(`devices.sourceError.${key}.title`)}</span>
        <span className="wz-status-text">{t(`devices.sourceError.${key}.body`)}</span>
      </div>
      {/* The close button is the alert's only focusable element, so Escape is handled on it. */}
      <button
        className="ui-alert-close"
        onClick={onDismiss}
        onKeyDown={(e) => e.key === "Escape" && onDismiss()}
        aria-label={t("common.close")}
      >
        {Icon.X(18)}
      </button>
    </div>
  );
}
