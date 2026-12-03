import { useState, useEffect } from "react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { useToast } from "../contexts/ToastContext";
import { useManualIPs } from "../hooks/useSettings";
import { useDiscoveryStream } from "../hooks/useDiscoveryStream";
import LanguageSelector from "./LanguageSelector";
import ManualIPModal from "./ManualIPModal";
import {
  Alert,
  Avatar,
  Button,
  Card,
  Disclosure,
  Icon,
  LinkButton,
  NumberedSteps,
  Page,
} from "../ui";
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
  const { show: showToast } = useToast();
  const [showModal, setShowModal] = useState(false);

  // React Query hooks
  const { data: manualIPs = [] } = useManualIPs();

  // Progressive discovery via SSE
  const {
    isDiscovering,
    devicesFound,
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
    startDiscovery();
  };

  // Navigate when devices found (must be in useEffect, not render phase)
  useEffect(() => {
    if (completed && devicesFound.length > 0) {
      navigate("/");
    }
  }, [completed, devicesFound.length, navigate]);

  // Show error toast (must be in useEffect, not render phase)
  useEffect(() => {
    if (discoveryError) {
      const isAlreadyRunning = discoveryErrorKind === "alreadyRunning";
      showToast(
        isAlreadyRunning ? t("discovery.alreadyRunning") : t("discovery.failed"),
        isAlreadyRunning ? "info" : "error"
      );
    }
  }, [discoveryError, discoveryErrorKind, showToast, t]);

  // Show completion toast if no devices found (must be in useEffect, not render phase)
  useEffect(() => {
    if (completed && devicesFound.length === 0 && !discoveryError) {
      showToast(t("discovery.noDevicesNetwork"), "warning");
    }
  }, [completed, devicesFound.length, discoveryError, showToast, t]);

  return (
    <div className="es" data-test="empty-state">
      {/* No navigation bar on this page: the language must still be changeable */}
      <div className="es-lang">
        <LanguageSelector />
      </div>
      <Page as="div" narrow id="welcome-page" className="es-page">
        <section className="es-hero" aria-labelledby="es-title">
          <Avatar
            size={64}
            src="/images/logo/oct-logo-dark_539x539.png"
            name="OpenCloudTouch"
            label="OpenCloudTouch"
          />
          <h1 className="ui-page-title" id="es-title" data-test="welcome-title">
            {t("discovery.welcomeTitle")}
          </h1>
          <p className="es-lead">{t("discovery.welcomeDescription")}</p>
        </section>

        <Card as="section" aria-labelledby="es-steps-title">
          <h2 className="es-steps-title" id="es-steps-title">
            {t("discovery.stepsTitle", "Getting started")}
          </h2>
          <NumberedSteps
            aria-label={t("discovery.stepsTitle", "Getting started")}
            steps={[
              { title: t("discovery.step1Title"), description: t("discovery.step1Desc") },
              { title: t("discovery.step2Title"), description: t("discovery.step2Desc") },
              { title: t("discovery.step3Title"), description: t("discovery.step3Desc") },
            ]}
          />
        </Card>

        <div className="es-actions">
          <Button
            size="lg"
            icon={Icon.Search(20)}
            busy={isDiscovering}
            onClick={handleDiscovery}
            data-test="discover-button"
          >
            {isDiscovering
              ? t("discovery.searchingWithCount", { count: stats.synced })
              : hasManualIPs
                ? t("discovery.searchingWithManualIPs")
                : t("discovery.searchNow")}
          </Button>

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

          <Button
            size="lg"
            variant="outline"
            icon={Icon.Settings(20)}
            onClick={() => navigate("/setup-wizard")}
            data-test="setup-wizard-button"
          >
            {t("discovery.setupManually")}
          </Button>
        </div>

        {hasManualIPs && (
          <Alert variant="info" size="sm" emphasis="calm">
            {t("discovery.manualIpsConfigured")}
          </Alert>
        )}

        <Disclosure summary={t("discovery.noDevicesFoundHelp")}>
          <ul className="es-help-list">
            <li>{t("discovery.helpSameNetwork")}</li>
            <li>{t("discovery.helpFirewall")}</li>
            <li>{t("discovery.helpRestart")}</li>
            <li>
              <LinkButton inline onClick={handleOpenModal} data-test="manual-add-button">
                {t("discovery.helpManualAdd")}
              </LinkButton>
            </li>
            {/* REFACT-140: Inline guide link */}
            <li>
              <LinkButton inline onClick={() => navigate("/setup-wizard")}>
                {t("discovery.helpSetupWizard")}
              </LinkButton>
            </li>
          </ul>
        </Disclosure>
      </Page>

      {/* Manual IP Configuration Modal */}
      <ManualIPModal isOpen={showModal} onClose={() => setShowModal(false)} />
    </div>
  );
}
