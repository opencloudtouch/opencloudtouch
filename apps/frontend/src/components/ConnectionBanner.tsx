import { useTranslation } from "react-i18next";
import { useDeviceEventContext } from "../contexts/DeviceEventContext";
import { Icon } from "./Icon";
import "./ConnectionBanner.css";

/**
 * Tells the user when the live connection to OCT is gone. While the page retries by itself it
 * only informs; the button appears when the automatic attempts have failed.
 */
export default function ConnectionBanner() {
  const { t } = useTranslation();
  const { status, reconnect } = useDeviceEventContext();
  if (status === "connecting" || status === "connected") return null;

  const disconnected = status === "disconnected";
  return (
    <div
      className="conn-banner"
      role={disconnected ? "alert" : "status"}
      data-testid="connection-banner"
    >
      <span className="conn-banner-icon" aria-hidden="true">
        {Icon.WifiOff(20)}
      </span>
      <div className="conn-banner-text">
        <strong>
          {disconnected ? t("connection.lostTitle") : t("connection.reconnectingTitle")}
        </strong>
        <span>{disconnected ? t("connection.lostHint") : t("connection.reconnectingHint")}</span>
      </div>
      {disconnected && (
        <button type="button" className="btn btn-outline" onClick={reconnect}>
          {t("connection.connectNow")}
        </button>
      )}
    </div>
  );
}
