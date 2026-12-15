import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "./Icon";
import "./DevicesLoadState.css";

interface DevicesLoadStateProps {
  isLoading: boolean;
  error: Error | null;
  /** Seconds the device list has been loading (hint after 3 s, retry offer after 8 s). */
  loadingSeconds: number;
  onRetry: () => void;
}

/** From this many seconds of loading on, Retry is offered (and can be pressed) while still loading. */
const RETRY_OFFER_SECONDS = 8;

/**
 * Loading and load-error card of the device list (SHELL-09), shown in place of a device-bound page.
 *
 * One card for both states, so nothing a screen reader or the keyboard is on gets replaced:
 * - the polite live region (loading progress) and the assertive one (the error) stay mounted;
 *   no aria-label overrides the visible text;
 * - the error is announced only when it newly appears while this card is shown (after loading);
 *   a card that mounts with the error already present shows it as static content;
 * - Retry stays mounted while the new attempt runs (aria-disabled, focus stays on it).
 */
export default function DevicesLoadState({
  isLoading,
  error,
  loadingSeconds,
  onRetry,
}: Readonly<DevicesLoadStateProps>) {
  const { t } = useTranslation();
  const [hasBeenLoading, setHasBeenLoading] = useState(isLoading);
  const [retried, setRetried] = useState(false);
  // Remember that this card has shown the loading state: an error after that is new
  if (isLoading && !hasBeenLoading) setHasBeenLoading(true);

  const showError = !isLoading && error !== null;
  const offerRetry = loadingSeconds >= RETRY_OFFER_SECONDS;
  const busy = isLoading && !offerRetry;
  const showRetry = showError || offerRetry || retried;

  let loadingMessage = t("common.loadingTimeout");
  if (loadingSeconds < 4) loadingMessage = t("common.openCloudTouchLoading");
  else if (loadingSeconds < 10) loadingMessage = t("common.connectingToServer");

  const handleRetry = () => {
    if (busy) return;
    setRetried(true);
    onRetry();
  };

  return (
    <div className="app-state devices-load-state" data-testid="devices-load-state">
      {showError ? (
        <div className="app-state-icon" aria-hidden="true">
          {Icon.Alert(32)}
        </div>
      ) : (
        <div className="spinner" aria-hidden="true" />
      )}
      <div
        className="devices-load-state-live"
        aria-live="assertive"
        aria-atomic="true"
        data-testid="devices-load-alert"
      >
        {showError && hasBeenLoading && (
          <>
            <h1 className="app-state-title">{t("errors.devicesLoadTitle")}</h1>
            <p className="app-state-message">{t("errors.devicesLoadMessage")}</p>
          </>
        )}
      </div>
      {showError && !hasBeenLoading && (
        <>
          <h1 className="app-state-title">{t("errors.devicesLoadTitle")}</h1>
          <p className="app-state-message">{t("errors.devicesLoadMessage")}</p>
        </>
      )}
      <div className="devices-load-state-live" aria-live="polite" data-testid="devices-load-status">
        {isLoading && (
          <>
            <p className="app-state-message">{loadingMessage}</p>
            {loadingSeconds >= 3 && loadingSeconds < 10 && (
              <p className="app-state-hint">{t("common.loadingHint")}</p>
            )}
          </>
        )}
      </div>
      {showRetry && (
        <button
          type="button"
          className={`btn ${showError ? "btn-primary" : "btn-secondary"}`}
          aria-disabled={busy ? "true" : undefined}
          onClick={handleRetry}
        >
          {Icon.RefreshCw(18)} {t("common.retry")}
        </button>
      )}
      {isLoading && offerRetry && <p className="app-state-hint">{t("common.retryHint")}</p>}
    </div>
  );
}
