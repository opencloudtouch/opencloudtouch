import { useState, useEffect, useRef, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { useManualIPs } from "../hooks/useSettings";
import { useDiscoveryStream } from "../hooks/useDiscoveryStream";
import LanguageSelector from "./LanguageSelector";
import ManualIPModal from "./ManualIPModal";
import { Icon } from "./Icon";
import "./EmptyState.css";

/**
 * EmptyState Component
 *
 * Shown on first app start when no devices are discovered yet.
 * Guides user through initial setup with progressive device discovery.
 */

export default function EmptyState() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [showModal, setShowModal] = useState(false);

  // React Query hooks
  const { data: manualIPs = [] } = useManualIPs();

  // Progressive discovery via SSE
  const {
    isDiscovering,
    devicesFound,
    completed,
    cancelled,
    failedIps,
    error: discoveryError,
    errorKind: discoveryErrorKind,
    stats,
    startDiscovery,
    cancelDiscovery,
  } = useDiscoveryStream();
  const discoverRef = useRef<HTMLButtonElement>(null);

  const hasManualIPs = manualIPs.length > 0;

  const handleOpenModal = () => {
    setShowModal(true);
  };

  // Busy pattern: the button keeps the focus while the search runs (aria-disabled, not disabled)
  const handleDiscovery = () => {
    if (isDiscovering) return;
    startDiscovery();
  };

  // The stop button disappears with the search: the focus goes back to the search button
  const handleCancel = () => {
    cancelDiscovery();
    discoverRef.current?.focus();
  };

  // Navigate when devices found (must be in useEffect, not render phase)
  useEffect(() => {
    if (completed && devicesFound.length > 0) {
      void navigate("/");
    }
  }, [completed, devicesFound.length, navigate]);

  // The outcome of a search stays on the page (not only in a toast) until the next search
  const searched = completed || cancelled || !!discoveryError;
  let discoverLabel = t("discovery.searchNow");
  if (isDiscovering) discoverLabel = t("discovery.searchingWithCount", { count: stats.synced });
  else if (searched) discoverLabel = t("discovery.searchAgain");
  else if (hasManualIPs) discoverLabel = t("discovery.searchingWithManualIPs");

  const saveFailures = Math.max(stats.failed, failedIps.length);
  let result: ReactNode = null;
  if (isDiscovering && devicesFound.length === 0) {
    result = (
      <p className="es-scan-hint" data-test="discovery-duration">
        {t("discovery.duration")}
      </p>
    );
  } else if (isDiscovering) {
    result = (
      <div className="es-progress" data-test="discovery-progress">
        <p className="es-scan-hint">{t("discovery.duration")}</p>
        <p className="es-progress-stats">
          {t("discovery.savedCount", { synced: stats.synced, discovered: stats.discovered })}
        </p>
        <ul className="es-found">
          {devicesFound.map((device) => (
            <li key={device.device_id} className="es-found-item">
              <span className="es-found-icon" role="img" aria-label={t("discovery.deviceSaved")}>
                {Icon.Check(18)}
              </span>
              <div className="es-found-info">
                <div className="es-found-name">{device.name}</div>
                <div className="es-found-meta">
                  {device.model} • <span className="ui-mono">{device.ip}</span>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    );
  } else if (!isDiscovering && discoveryError) {
    const alreadyRunning = discoveryErrorKind === "alreadyRunning";
    result = (
      <div
        className={alreadyRunning ? "wz-status" : "wz-status wz-status--error"}
        data-test="discovery-error"
      >
        <span className="wz-icon" aria-hidden="true">
          {alreadyRunning ? Icon.Info(20) : Icon.CircleX(20)}
        </span>
        <div className="wz-status-body">
          <p>{alreadyRunning ? t("discovery.alreadyRunning") : t("discovery.failed")}</p>
        </div>
      </div>
    );
  } else if (cancelled) {
    result = (
      <div className="wz-status" data-test="discovery-cancelled">
        <span className="wz-icon" aria-hidden="true">
          {Icon.Info(20)}
        </span>
        <div className="wz-status-body">
          <p>{t("discovery.cancelled")}</p>
        </div>
      </div>
    );
  } else if (completed && devicesFound.length === 0 && saveFailures > 0) {
    result = (
      <div className="wz-status wz-status--error" data-test="discovery-save-failed">
        <span className="wz-icon" aria-hidden="true">
          {Icon.CircleX(20)}
        </span>
        <div className="wz-status-body">
          <p className="wz-status-title">{t("discovery.saveFailedTitle", { n: saveFailures })}</p>
          {failedIps.length > 0 && (
            <ul className="es-failed">
              {failedIps.map((ip) => (
                <li key={ip} className="ui-mono">
                  {ip}
                </li>
              ))}
            </ul>
          )}
          <p className="wz-status-text">{t("discovery.saveFailedHint")}</p>
        </div>
      </div>
    );
  } else if (completed && devicesFound.length === 0) {
    result = (
      <div className="wz-status wz-status--warning" data-test="discovery-none-found">
        <span className="wz-icon" aria-hidden="true">
          {Icon.Info(20)}
        </span>
        <div className="wz-status-body">
          <p>{t("discovery.noDevicesNetwork")}</p>
          <button
            type="button"
            className="inline-link-button es-result-link"
            onClick={handleOpenModal}
            data-test="result-manual-add-button"
          >
            {t("discovery.helpManualAdd")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="es" data-test="empty-state">
      {/* No navigation bar on this page: the language must still be changeable */}
      <div className="es-lang">
        <LanguageSelector />
      </div>
      <div className="es-content">
        <img
          className="es-logo"
          src="/images/logo/oct-logo-dark_539x539.png"
          alt="OpenCloudTouch"
          width="160"
          height="160"
        />

        <h1 className="es-title" data-test="welcome-title">
          {t("discovery.welcomeTitle")}
        </h1>
        <p className="es-description">{t("discovery.welcomeDescription")}</p>

        <ol className="es-steps">
          <li className="es-step">
            <span className="es-step-num" aria-hidden="true">
              1
            </span>
            <div className="es-step-body">
              <h2>{t("discovery.step1Title")}</h2>
              <p>{t("discovery.step1Desc")}</p>
            </div>
          </li>

          <li className="es-step">
            <span className="es-step-num" aria-hidden="true">
              2
            </span>
            <div className="es-step-body">
              <h2>{t("discovery.step2Title")}</h2>
              <p>{t("discovery.step2Desc")}</p>
            </div>
          </li>

          <li className="es-step">
            <span className="es-step-num" aria-hidden="true">
              3
            </span>
            <div className="es-step-body">
              <h2>{t("discovery.step3Title")}</h2>
              <p>{t("discovery.step3Desc")}</p>
            </div>
          </li>
        </ol>

        <div className="es-actions">
          {/* One primary action: the search; the manual setup is secondary */}
          <button
            ref={discoverRef}
            className="btn btn-primary es-cta"
            onClick={handleDiscovery}
            aria-disabled={isDiscovering || undefined}
            aria-busy={isDiscovering}
            data-test="discover-button"
          >
            {isDiscovering ? (
              <span className="spinner-small" aria-hidden="true" />
            ) : (
              Icon.Search(20)
            )}
            {discoverLabel}
          </button>

          {/* Progress and outcome of the search: mounted empty, so every change is announced */}
          <div className="es-result" role="status" data-test="discovery-result">
            {result}
          </div>

          {isDiscovering && (
            <button
              type="button"
              className="btn btn-ghost es-cta"
              onClick={handleCancel}
              data-test="discovery-cancel"
            >
              {Icon.X(20)}
              {t("discovery.stopSearch")}
            </button>
          )}

          <button
            className="btn btn-secondary es-cta"
            onClick={() => navigate("/setup-wizard")}
            data-test="setup-wizard-button"
          >
            {Icon.Settings(20)}
            {t("discovery.setupManually")}
          </button>
        </div>

        {hasManualIPs && (
          <p className="es-note">
            {Icon.Info(16)}
            <span>{t("discovery.manualIpsConfigured")}</span>
          </p>
        )}

        <div className="es-help">
          <details>
            <summary>
              <span>{t("discovery.noDevicesFoundHelp")}</span>
              <span className="es-chevron" aria-hidden="true">
                {Icon.ChevronDown(18)}
              </span>
            </summary>
            <ul>
              <li>{t("discovery.helpSameNetwork")}</li>
              <li>{t("discovery.helpFirewall")}</li>
              <li>{t("discovery.helpRestart")}</li>
              <li>
                <button
                  className="inline-link-button"
                  onClick={handleOpenModal}
                  data-test="manual-add-button"
                >
                  {t("discovery.helpManualAdd")}
                </button>
              </li>
              {/* REFACT-140: Inline guide link */}
              <li>
                <button className="inline-link-button" onClick={() => navigate("/setup-wizard")}>
                  {t("discovery.helpSetupWizard")}
                </button>
              </li>
            </ul>
          </details>
        </div>
      </div>

      {/* Manual IP Configuration Modal */}
      <ManualIPModal isOpen={showModal} onClose={() => setShowModal(false)} />
    </div>
  );
}
