import { useState, useEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { getDiagnostics, DiagnosticsResponse } from "../api/diagnostics";
import { downloadDiagnostics } from "../api/bugReport";
import { getLogEntries } from "../utils/logBuffer";
import { useToast } from "../contexts/ToastContext";
import StatusBadge from "../components/StatusBadge";
import type { SetupStatus } from "../api/setup";
import { Icon } from "../components/Icon";
import BackToAbout from "../components/BackToAbout";
import { Badge, Button, Card, DescriptionList, Page, StateBox, type DescriptionItem } from "../ui";
import "./Diagnostics.css";
import { userErrorMessage } from "../utils/errorMessages";

type Presence = "green" | "yellow" | "red";

/** Colour is never the only cue: every state has an icon and a text. Offline is a warning, "not seen for a while" is neutral. */
const PRESENCE_CONFIG = {
  green: { variant: "success", icon: Icon.CircleCheck, labelKey: "diagnostics.statusOnline" },
  yellow: { variant: "neutral", icon: Icon.Clock, labelKey: "diagnostics.statusStale" },
  red: { variant: "warning", icon: Icon.WifiOff, labelKey: "diagnostics.statusOffline" },
} as const;

function PresenceBadge({ status }: Readonly<{ status: Presence }>) {
  const { t } = useTranslation();
  const config = PRESENCE_CONFIG[status];
  return (
    <Badge variant={config.variant} icon={config.icon(14)}>
      {t(config.labelKey)}
    </Badge>
  );
}

/** On / off with icon and text (replaces the emoji marks and the coloured dot). */
function OnOffBadge({ on, label }: Readonly<{ on: boolean; label: string }>) {
  return (
    <Badge variant={on ? "success" : "neutral"} icon={on ? Icon.Check(14) : Icon.Minus(14)}>
      {label}
    </Badge>
  );
}

function getDeviceStatus(lastSeen: string | null): Presence {
  if (!lastSeen) return "red";
  const diff = Date.now() - new Date(lastSeen).getTime();
  if (diff < 5 * 60 * 1000) return "green"; // < 5 min
  if (diff < 30 * 60 * 1000) return "yellow"; // < 30 min
  return "red";
}

const SETUP_STATUSES: ReadonlySet<string> = new Set([
  "unconfigured",
  "pending",
  "configured",
  "failed",
  "outdated",
  "offline",
  "unknown",
]);

/** The API sends a raw string; values outside the enum are shown as "unknown" instead of crashing StatusBadge. */
function toSetupStatus(value: string): SetupStatus {
  return (SETUP_STATUSES.has(value) ? value : "unknown") as SetupStatus;
}

export default function Diagnostics() {
  const { t } = useTranslation();
  const { show: showToast } = useToast();
  const [data, setData] = useState<DiagnosticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getDiagnostics()
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((err) => {
        if (!cancelled) setError(userErrorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setError(null);
    setLoading(true);
    setAttempt((n) => n + 1);
  }, []);

  const handleDownload = async () => {
    if (downloading) return; // busy: the button stays focusable, clicks are ignored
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

  const emptyLabel = t("diagnostics.unknownValue");

  if (loading) {
    return (
      <Page title={t("diagnostics.title")} backLink={<BackToAbout />}>
        <StateBox variant="loading" title={t("common.loading")} />
      </Page>
    );
  }

  if (error) {
    return (
      <Page title={t("diagnostics.title")} backLink={<BackToAbout />}>
        <StateBox
          variant="error"
          title={t("errors.loadFailed")}
          actions={<Button onClick={retry}>{t("common.retry")}</Button>}
        >
          {error}
        </StateBox>
      </Page>
    );
  }

  const server = data?.server;
  const serverItems: DescriptionItem[] = [
    { id: "version", label: t("diagnostics.version"), value: server?.version, mono: true },
    { id: "python", label: t("diagnostics.python"), value: server?.python_version, mono: true },
    { id: "platform", label: t("diagnostics.platform"), value: server?.platform, mono: true },
    {
      id: "discovery",
      label: t("diagnostics.discovery"),
      value: (
        <OnOffBadge
          on={!!server?.discovery_enabled}
          label={server?.discovery_enabled ? t("common.enabled") : t("common.disabled")}
        />
      ),
    },
    { id: "logLevel", label: t("diagnostics.logLevel"), value: server?.log_level, mono: true },
    { id: "manualIPs", label: t("diagnostics.manualIPs"), value: server?.manual_device_ips },
  ];
  const dbItems: DescriptionItem[] = [
    { id: "devices", label: t("diagnostics.devicesCount"), value: data?.db_stats.devices },
    { id: "presets", label: t("diagnostics.presetsCount"), value: data?.db_stats.presets },
  ];

  return (
    <Page
      title={t("diagnostics.title")}
      backLink={<BackToAbout />}
      actions={
        <Button
          data-test="diagnostics-download"
          className="dg-download-btn"
          icon={Icon.Download(18)}
          busy={downloading}
          aria-disabled={downloading || undefined}
          onClick={handleDownload}
        >
          {downloading ? t("bugReport.downloading") : t("diagnostics.downloadBundle")}
        </Button>
      }
    >
      <div className="dg-body" data-test="diagnostics-page">
        {/* Server Info */}
        <div className="dg-pair">
          <section
            className="dg-section"
            data-test="diagnostics-server"
            aria-labelledby="dg-server-title"
          >
            <h2 id="dg-server-title" className="ui-h2">
              {t("diagnostics.serverInfo")}
            </h2>
            <Card>
              <DescriptionList items={serverItems} emptyLabel={emptyLabel} compact />
            </Card>
          </section>

          {/* DB Stats */}
          <section className="dg-section" data-test="diagnostics-db" aria-labelledby="dg-db-title">
            <h2 id="dg-db-title" className="ui-h2">
              {t("diagnostics.database")}
            </h2>
            <Card>
              <DescriptionList items={dbItems} emptyLabel={emptyLabel} compact />
            </Card>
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
            <StateBox
              inline
              compact
              headingLevel={3}
              className="dg-empty"
              icon={Icon.Speaker(22)}
              title={t("diagnostics.noDevices")}
            />
          ) : (
            <div className="dg-devices">
              {data?.devices.map((device) => (
                <Card as="article" key={device.device_id} className="dg-device">
                  <div className="dg-device-head">
                    <div className="dg-device-title">
                      <h3 className="ui-h3">{device.name}</h3>
                      <span className="ui-small">{device.model}</span>
                    </div>
                    <PresenceBadge status={getDeviceStatus(device.last_seen)} />
                  </div>
                  <DescriptionList
                    compact
                    emptyLabel={emptyLabel}
                    items={[
                      { id: "ip", label: t("diagnostics.ip"), value: device.ip, mono: true },
                      {
                        id: "firmware",
                        label: t("diagnostics.firmware"),
                        value: device.firmware_version,
                        mono: true,
                      },
                      {
                        id: "setup",
                        label: t("diagnostics.setupStatus"),
                        value: (
                          <StatusBadge
                            status={toSetupStatus(device.setup_status)}
                            size="small"
                            showLabel
                          />
                        ),
                      },
                      {
                        id: "lastSeen",
                        label: t("diagnostics.lastSeen"),
                        value: device.last_seen
                          ? new Date(device.last_seen).toLocaleString()
                          : undefined,
                      },
                      {
                        id: "ssh",
                        label: t("diagnostics.ssh"),
                        value: (
                          <OnOffBadge
                            on={device.ssh_permanent}
                            label={
                              device.ssh_permanent
                                ? t("diagnostics.sshOn")
                                : t("diagnostics.sshOff")
                            }
                          />
                        ),
                      },
                    ]}
                  />
                </Card>
              ))}
            </div>
          )}
        </section>
      </div>
    </Page>
  );
}
