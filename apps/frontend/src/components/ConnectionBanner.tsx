import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useAnnounce } from "../contexts/AnnouncerContext";
import { useDeviceEventContext } from "../contexts/DeviceEventContext";
import { probeNow, useReachability } from "../reachability/reachability";
import { Icon } from "./Icon";
import "./ConnectionBanner.css";

/** "Connect now" disappears with the notice: a focus inside goes to the page. */
function NoticeBox({ children }: Readonly<{ children: ReactNode }>) {
  const boxRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const box = boxRef.current;
    return () => {
      if (box?.contains(document.activeElement)) document.getElementById("main-content")?.focus();
    };
  }, []);
  return (
    <section
      ref={boxRef}
      className="conn-banner"
      aria-labelledby="conn-banner-title"
      data-testid="connection-banner"
    >
      {children}
    </section>
  );
}

/**
 * Tells the user when OCT cannot be reached: the browser has no network, an API request found no
 * server, or the live event stream is gone. While the page recovers by itself it only informs; the
 * button appears when that has not worked for a while. Loss and return are read out through the
 * announcer, so the notice carries no live region of its own.
 */
export default function ConnectionBanner() {
  const { t } = useTranslation();
  const announce = useAnnounce();
  const { status, reconnect } = useDeviceEventContext();
  const reach = useReachability();

  const streamLost = status === "reconnecting" || status === "disconnected";
  const apiLost = reach.phase !== "ok" || reach.offline;
  const lost = streamLost || apiLost;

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

  const spoken = lost ? `${title}. ${hint}` : "";
  const tone = gaveUp ? "assertive" : "polite";
  useEffect(() => {
    if (spoken) announce(spoken, tone);
  }, [announce, spoken, tone]);

  const restored = t("connection.restored");
  const wasLostRef = useRef(false);
  useEffect(() => {
    if (wasLostRef.current && !lost) announce(restored);
    wasLostRef.current = lost;
  }, [announce, lost, restored]);

  if (!lost) return null;
  return (
    <NoticeBox>
      <span className="conn-banner-icon" aria-hidden="true">
        {Icon.WifiOff(20)}
      </span>
      <div className="conn-banner-text">
        <strong id="conn-banner-title">{title}</strong>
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
    </NoticeBox>
  );
}
