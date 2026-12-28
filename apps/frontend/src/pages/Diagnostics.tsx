import { useState, useEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { getDiagnostics, DiagnosticsResponse } from "../api/diagnostics";
import { downloadDiagnostics } from "../api/bugReport";
import { busyProps } from "../utils/busy";
import { getLogEntries } from "../utils/logBuffer";
import { useToast } from "../contexts/ToastContext";
import StatusBadge from "../components/StatusBadge";
import { isDeviceOffline } from "../api/offlineDeviceStore";
import { Icon } from "../components/Icon";
import EmptyNotice from "../components/EmptyNotice";
import LoadError from "../components/LoadError";
import Loading from "../components/Loading";
import BackToAbout from "../components/BackToAbout";
import BackToDevice from "../components/BackToDevice";
import DeviceDiagnosis from "../components/DeviceDiagnosis";
import "./Diagnostics.css";
import { userErrorMessage } from "../utils/errorMessages";
import { displaySetupStatus } from "../utils/setupStatus";

type Presence = "green" | "yellow" | "red";

/** Colour is never the only cue: every state has an icon and a text. */
const PRESENCE_CONFIG = {
  green: { variant: "success", icon: Icon.CircleCheck, labelKey: "diagnostics.statusOnline" },
  yellow: { variant: "warning", icon: Icon.Clock, labelKey: "diagnostics.statusStale" },
  red: { variant: "danger", icon: Icon.WifiOff, labelKey: "diagnostics.statusOffline" },
} as const;

function PresenceBadge({ status }: Readonly<{ status: Presence }>) {
  const { t } = useTranslation();
  const config = PRESENCE_CONFIG[status];
  return (
    <span className={`ui-badge ui-badge--${config.variant}`}>
      <span className="ui-badge-icon" aria-hidden="true">
        {config.icon(14)}
      </span>
      <span>{t(config.labelKey)}</span>
    </span>
  );
}

/** On / off with icon and text (replaces the emoji marks and the coloured dot). */
function OnOffBadge({ on, label }: Readonly<{ on: boolean; label: string }>) {
  return (
    <span className={`ui-badge ${on ? "ui-badge--success" : ""}`}>
      <span className="ui-badge-icon" aria-hidden="true">
        {on ? Icon.Check(14) : Icon.Minus(14)}
      </span>
      <span>{label}</span>
    </span>
  );
}

/** Two rounds of the server's health check (every 5 minutes) plus one minute for the round itself. */
const SEEN_RECENTLY_MS = 11 * 60 * 1000;

/** "Offline" only when a live request or event said so; the time of the last check proves nothing. */
function presenceOf(deviceId: string, lastSeen: string | null): Presence {
  if (isDeviceOffline(deviceId)) return "red";
  const seen = lastSeen ? Date.now() - new Date(lastSeen).getTime() : Infinity;
  return seen < SEEN_RECENTLY_MS ? "green" : "yellow";
}

function Row({
  label,
  children,
  mono,
}: Readonly<{ label: string; children: React.ReactNode; mono?: boolean }>) {
  return (
    <div className="dg-row">
      <dt>{label}</dt>
      <dd className={mono ? "ui-mono" : undefined}>{children}</dd>
    </div>
  );
}

/** Anchor of a speaker's section (deep link from the gear menu). */
function deviceSectionId(deviceId: string) {
  return `dg-device-${deviceId}`;
}

export default function Diagnostics() {
  const { t, i18n } = useTranslation();
  const { show: showToast } = useToast();
  const [data, setData] = useState<DiagnosticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const load = useCallback(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    getDiagnostics()
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => load(), [load]);

  // /diagnostics?deviceId=… (gear menu of a device card): bring that speaker's section into view
  const [searchParams] = useSearchParams();
  const focusId = searchParams.get("deviceId");
  // Opened from the gear menu: the way back leads to that speaker, not to "About"
  const back = focusId ? (
    <BackToDevice
      deviceId={focusId}
      name={data?.devices.find((d) => d.device_id === focusId)?.name}
    />
  ) : (
    <BackToAbout />
  );
  useEffect(() => {
    if (!focusId || !data) return;
    const section = document.getElementById(deviceSectionId(focusId));
    if (!section) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    section.scrollIntoView?.({ block: "start", behavior: reduce ? "auto" : "smooth" });
    section.focus({ preventScroll: true });
  }, [focusId, data]);

  const handleDownload = async () => {
    if (downloading) return; // aria-disabled instead of disabled, so the button keeps focus and <main> keeps a focusable element
    setDownloading(true);
    try {
      await downloadDiagnostics({
        frontend_logs: getLogEntries(),
        description: "Diagnostics page export",
        browser_info: `${navigator.userAgent} | ${window.innerWidth}x${window.innerHeight}`,
        current_route: "/diagnostics",
        click_timestamp: Date.now() / 1000,
      });
      showToast(t("bugReport.diagnosticsSuccess"), "success", 8000);
    } catch (err) {
      const msg = userErrorMessage(err);
      showToast(t("bugReport.diagnosticsFailed", { error: msg }), "error", 8000);
    } finally {
      setDownloading(false);
    }
  };

  if (loading) {
    return (
      <div className="dg">
        {back}
        <h1 className="ui-h1">{t("diagnostics.title")}</h1>
        <Loading variant="page" label={t("common.loading")} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="dg">
        {back}
        <h1 className="ui-h1">{t("diagnostics.title")}</h1>
        <LoadError message={t("diagnostics.loadError")} onRetry={() => void load()} />
      </div>
    );
  }

  const server = data?.server;

  return (
    <div className="dg" data-test="diagnostics-page">
      {back}
      {/* the download sits next to the title (first focusable element, reachable without scrolling a long list) */}
      <div className="dg-head">
        <h1 className="ui-h1">{t("diagnostics.title")}</h1>
        <div data-test="diagnostics-download">
          <button
            type="button"
            className="btn btn-primary dg-download-btn"
            onClick={handleDownload}
            {...busyProps(downloading)}
          >
            {downloading ? (
              <>
                <span className="spinner-small" aria-hidden="true" />
                {t("bugReport.downloading")}
              </>
            ) : (
              <>
                {Icon.Download(18)}
                {t("settings.logging.downloadLogs")}
              </>
            )}
          </button>
        </div>
      </div>
      <div className="dg-links">
        <Link className="ui-link" to="/recovery/emergency">
          {t("emergency.linkHint")}
        </Link>
        <Link className="ui-link" to="/recovery/backups">
          {t("backups.linkHint")}
        </Link>
      </div>

      {/* Server Info */}
      <div className="dg-pair">
        <section
          className="ui-card dg-section"
          data-test="diagnostics-server"
          aria-labelledby="dg-server-title"
        >
          <h2 id="dg-server-title" className="ui-h2">
            {t("diagnostics.serverInfo")}
          </h2>
          <dl className="dg-kv">
            <Row label={t("diagnostics.version")} mono>
              {server?.version}
            </Row>
            <Row label={t("diagnostics.python")} mono>
              {server?.python_version}
            </Row>
            <Row label={t("diagnostics.platform")} mono>
              {server?.platform}
            </Row>
            <Row label={t("diagnostics.discovery")}>
              <OnOffBadge
                on={!!server?.discovery_enabled}
                label={server?.discovery_enabled ? t("common.enabled") : t("common.disabled")}
              />
            </Row>
            <Row label={t("diagnostics.logLevel")} mono>
              {server?.log_level}
            </Row>
            <Row label={t("diagnostics.manualIPs")}>{server?.manual_device_ips}</Row>
          </dl>
        </section>

        {/* DB Stats */}
        <section
          className="ui-card dg-section"
          data-test="diagnostics-db"
          aria-labelledby="dg-db-title"
        >
          <h2 id="dg-db-title" className="ui-h2">
            {t("diagnostics.database")}
          </h2>
          <dl className="dg-kv">
            <Row label={t("diagnostics.devicesCount")}>{data?.db_stats.devices}</Row>
            <Row label={t("diagnostics.presetsCount")}>{data?.db_stats.presets}</Row>
          </dl>
        </section>
      </div>

      {/* Devices */}
      <section
        className="dg-section"
        data-test="diagnostics-devices"
        aria-labelledby="dg-devices-title"
      >
        <h2 id="dg-devices-title" className="ui-h2">
          {t("diagnostics.devices")}
        </h2>
        {data?.devices.length === 0 ? (
          <div className="dg-empty">
            <EmptyNotice
              icon={Icon.Speaker(32)}
              text={t("diagnostics.noDevices")}
              action={
                <Link className="btn btn-outline" to="/settings">
                  {t("discovery.searchNow")}
                </Link>
              }
            />
          </div>
        ) : (
          <div className="dg-devices">
            {data?.devices.map((device) => (
              <article
                key={device.device_id}
                id={deviceSectionId(device.device_id)}
                tabIndex={-1}
                aria-current={device.device_id === focusId ? "true" : undefined}
                className="ui-card dg-device"
              >
                <div className="dg-device-head">
                  <div className="dg-device-title">
                    <h3 className="ui-h3" id={`${deviceSectionId(device.device_id)}-name`}>
                      {device.name}
                    </h3>
                    <span className="ui-small">{device.model}</span>
                  </div>
                  <PresenceBadge status={presenceOf(device.device_id, device.last_seen)} />
                </div>
                <dl className="dg-kv dg-kv--compact">
                  <Row label={t("diagnostics.ip")} mono>
                    {device.ip}
                  </Row>
                  <Row label={t("diagnostics.firmware")} mono>
                    {device.firmware_version}
                  </Row>
                  <Row label={t("diagnostics.setupStatus")}>
                    <StatusBadge
                      status={displaySetupStatus(device.setup_status)}
                      size="small"
                      showLabel
                    />
                  </Row>
                  <Row label={t("diagnostics.lastSeen")}>
                    {device.last_seen ? (
                      new Date(device.last_seen).toLocaleString(i18n.language)
                    ) : (
                      <>
                        <span aria-hidden="true">—</span>
                        <span className="visually-hidden">{t("diagnostics.unknownValue")}</span>
                      </>
                    )}
                  </Row>
                  <Row label={t("diagnostics.ssh")}>
                    <OnOffBadge
                      on={device.ssh_permanent}
                      label={
                        device.ssh_permanent ? t("diagnostics.sshOn") : t("diagnostics.sshOff")
                      }
                    />
                  </Row>
                </dl>
                <DeviceDiagnosis
                  deviceId={device.device_id}
                  nameId={`${deviceSectionId(device.device_id)}-name`}
                />
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
