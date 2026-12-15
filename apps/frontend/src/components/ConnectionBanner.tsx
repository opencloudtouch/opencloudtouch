import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useDeviceEventContext } from "../contexts/DeviceEventContext";
import { probeNow, useReachability } from "../reachability/reachability";
import { Icon } from "./Icon";
import "./ConnectionBanner.css";

/**
 * Tells the user when OCT cannot be reached: the browser has no network, an API request found no
 * server, or the live event stream is gone. While the page recovers by itself it only informs; the
 * button appears when that has not worked for a while.
 *
 * SHELL-08: the labelled region and both live regions stay mounted (empty while all is well), so a
 * screen reader already knows them when the notice appears. The notice is placed into the polite
 * region while the page reconnects by itself and into the assertive one once it gave up; no element
 * changes its role in place.
 */
export default function ConnectionBanner() {
  const { t } = useTranslation();
  const { status, reconnect } = useDeviceEventContext();
  const reach = useReachability();

  const streamLost = status === "reconnecting" || status === "disconnected";
  const apiLost = reach.phase !== "ok" || reach.offline;
  const visible = streamLost || apiLost;

  const gaveUp = status === "disconnected" || reach.phase === "gaveup";
  let title = t("connection.reconnectingTitle");
  let hint = t("connection.reconnectingHint");
  if (reach.offline) {
    title = t("connection.offlineTitle");
    hint = t("connection.offlineHint");
  } else if (gaveUp) {
    title = t("connection.lostTitle");
    hint = t("connection.lostHint");
  }

  let notice: ReactNode = null;
  if (visible) {
    notice = (
      <div className="conn-banner" data-testid="connection-banner">
        <span className="conn-banner-icon" aria-hidden="true">
          {Icon.WifiOff(20)}
        </span>
        <div className="conn-banner-text">
          <strong>{title}</strong>
          <span>{hint}</span>
        </div>
        {gaveUp && (
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              reconnect();
              probeNow();
            }}
          >
            {t("connection.connectNow")}
          </button>
        )}
      </div>
    );
  }

  return (
    <section
      className="conn-banner-region"
      aria-label={t("shell.connectionRegion")}
      data-testid="connection-region"
    >
      <div aria-live="polite" data-testid="connection-live-polite">
        {gaveUp ? null : notice}
      </div>
      <div aria-live="assertive" data-testid="connection-live-assertive">
        {gaveUp ? notice : null}
      </div>
    </section>
  );
}
