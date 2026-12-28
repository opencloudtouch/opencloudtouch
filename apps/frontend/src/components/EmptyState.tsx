import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { useAnnounce } from "../contexts/AnnouncerContext";
import { useManualIPs } from "../hooks/useSettings";
import { useDiscoveryStream } from "../hooks/useDiscoveryStream";
import { busyProps } from "../utils/busy";
import LanguageSelector from "./LanguageSelector";
import ManualIPModal from "./ManualIPModal";
import { Icon } from "./Icon";
import UnreachableDevices from "./UnreachableDevices";
import "./EmptyState.css";

const OUTCOME_ICON = { info: Icon.Info, warning: Icon.Alert, error: Icon.CircleX };

/**
 * EmptyState Component
 *
 * Shown on first app start when no devices are discovered yet.
 * Guides user through initial setup with progressive device discovery.
 */
export default function EmptyState() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const announce = useAnnounce();
  const [helpOpen, setHelpOpen] = useState(false);
  const [showModal, setShowModal] = useState(false);

  // React Query hooks
  const { data: manualIPs = [] } = useManualIPs();

  // Progressive discovery via SSE
  const {
    isDiscovering,
    devicesFound,
    failedDevices = [],
    completed,
    error: discoveryError,
    errorKind: discoveryErrorKind,
    stats,
    startDiscovery,
  } = useDiscoveryStream();

  const hasManualIPs = manualIPs.length > 0;

  const handleOpenModal = () => {
    setShowModal(true);
  };

  const handleDiscovery = () => {
    if (!isDiscovering) startDiscovery();
  };

  // Navigate when devices found (must be in useEffect, not render phase)
  useEffect(() => {
    if (completed && devicesFound.length > 0) {
      void navigate("/");
    }
  }, [completed, devicesFound.length, navigate]);

  // The outcome of a search that brought no speaker stays under the button; the help opens with it
  let outcome: { tone: "info" | "warning" | "error"; text: string } | null = null;
  if (discoveryErrorKind === "alreadyRunning") {
    outcome = { tone: "info", text: t("discovery.alreadyRunning") };
  } else if (discoveryError) {
    outcome = { tone: "error", text: t("discovery.failed") };
  } else if (completed && devicesFound.length === 0) {
    outcome = { tone: "warning", text: t("discovery.noDevicesNetwork") };
  }
  const outcomeText = outcome?.text;
  const needsHelp = outcome !== null && outcome.tone !== "info";
  useEffect(() => {
    if (outcomeText) announce(outcomeText);
  }, [outcomeText, announce]);
  useEffect(() => {
    if (needsHelp) setHelpOpen(true);
  }, [needsHelp]);

  const searchLabel = t("discovery.searchNow");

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
              <p>{t("discovery.step2Desc", { button: searchLabel })}</p>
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
          <button
            type="button"
            className="btn btn-primary es-cta"
            onClick={handleDiscovery}
            {...busyProps(isDiscovering)}
            data-test="discover-button"
          >
            {isDiscovering ? (
              <span className="spinner-small" aria-hidden="true" />
            ) : (
              Icon.Search(20)
            )}
            {isDiscovering
              ? t("discovery.searchingWithCount", { count: stats.synced })
              : searchLabel}
          </button>

          {outcome && (
            <div
              className={`wz-status wz-status--${outcome.tone} es-outcome`}
              data-test="discovery-outcome"
            >
              <span className="wz-icon" aria-hidden="true">
                {OUTCOME_ICON[outcome.tone](22)}
              </span>
              <div className="wz-status-body">
                <p>{outcome.text}</p>
              </div>
            </div>
          )}

          {/* Progressive discovery results */}
          {isDiscovering && devicesFound.length > 0 && (
            <div className="es-progress" data-test="discovery-progress" aria-live="polite">
              <p className="es-progress-stats">
                {t("discovery.savedCount", { synced: stats.synced, discovered: stats.discovered })}
              </p>
              <ul className="es-found">
                {devicesFound.map((device) => (
                  <li key={device.device_id} className="es-found-item">
                    <span
                      className="es-found-icon"
                      role="img"
                      aria-label={t("discovery.deviceSaved")}
                    >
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
          )}

          {!isDiscovering && <UnreachableDevices devices={failedDevices} />}

          <button
            type="button"
            className="btn btn-outline es-cta"
            onClick={handleOpenModal}
            data-test="add-ip-button"
          >
            {Icon.Plus(20)}
            {t("discovery.addByIp")}
          </button>
        </div>

        {hasManualIPs && (
          <p className="es-note">
            {Icon.Info(16)}
            <span>{t("discovery.manualIpsConfigured")}</span>
          </p>
        )}

        <div className="es-help">
          <details open={helpOpen} onToggle={(e) => setHelpOpen(e.currentTarget.open)}>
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
                  type="button"
                  className="inline-link-button"
                  onClick={handleOpenModal}
                  data-test="manual-add-button"
                >
                  {t("discovery.helpManualAdd")}
                </button>
              </li>
              <li>
                <Link className="ui-link" to="/recovery/emergency">
                  {t("emergency.linkHint")}
                </Link>
              </li>
              <li>
                <Link className="ui-link" to="/diagnostics">
                  {t("discovery.helpDiagnostics")}
                </Link>
              </li>
            </ul>
          </details>
        </div>
      </div>

      {/* Manual IP Configuration Modal */}
      <ManualIPModal
        isOpen={showModal}
        onClose={() => setShowModal(false)}
        onSaved={handleDiscovery}
      />
    </div>
  );
}
