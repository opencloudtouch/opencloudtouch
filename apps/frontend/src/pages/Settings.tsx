import { useState, useEffect, useRef, FormEvent } from "react";
import { useQueryClient, useQuery, useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useManualIPs, useProbeDevice } from "../hooks/useSettings";
import { useDiscoveryStream } from "../hooks/useDiscoveryStream";
import { useToast } from "../contexts/ToastContext";
import { toUserMessage } from "../utils/errorMessages";
import { getLogEntries, getLogBuffers } from "../utils/logBuffer";
import { syncDebugFromBackendLevel } from "../utils/debug";
import type { Device } from "../api/devices";
import { Icon } from "../components/Icon";
import { Alert, Button, Card, Field, Page, Select, StateBox, TextInput } from "../ui";
import "./Settings.css";

/** Why the log download failed; only the kind and a numeric status reach the UI, never the raw error text. */
type DownloadFailure = { kind: "network" } | { kind: "http"; status: number } | { kind: "unknown" };

class HttpStatusError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

function toDownloadFailure(err: unknown): DownloadFailure {
  if (err instanceof HttpStatusError) return { kind: "http", status: err.status };
  // fetch() rejects with a TypeError ("Failed to fetch") when the server cannot be reached
  if (err instanceof TypeError) return { kind: "network" };
  return { kind: "unknown" };
}

const MAX_TOAST_DEVICES = 4;

export default function Settings() {
  const { t } = useTranslation();
  const [newIP, setNewIP] = useState("");
  const [error, setError] = useState("");
  // state of the log download (a failed download used to be silent)
  const [downloadState, setDownloadState] = useState<"idle" | "busy" | "error">("idle");
  const [downloadError, setDownloadError] = useState<DownloadFailure | null>(null);

  // React Query hooks
  const { isLoading: loading, error: queryError, refetch } = useManualIPs();
  const probeDevice = useProbeDevice();

  // Log level query + mutation
  const { data: logLevelData } = useQuery<{ level: string }>({
    queryKey: ["log-level"],
    queryFn: async () => {
      const res = await fetch("/api/logs/level");
      if (!res.ok) throw new Error("Failed to fetch log level");
      return res.json() as Promise<{ level: string }>;
    },
    staleTime: 60_000,
  });

  const setLogLevel = useMutation<{ level: string }, Error, string>({
    mutationFn: async (level: string) => {
      const res = await fetch("/api/logs/level", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ level }),
      });
      if (!res.ok) throw new Error("Failed to set log level");
      return res.json() as Promise<{ level: string }>;
    },
    onSuccess: (data) => {
      queryClient.setQueryData(["log-level"], data);
      syncDebugFromBackendLevel(data.level);
      show(t("settings.logging.levelChanged", { level: data.level }), "success");
    },
    onError: () => {
      show(t("settings.logging.levelError"), "error");
    },
  });

  // Discovery
  const {
    isDiscovering,
    devicesFound,
    completed,
    error: discoveryError,
    errorKind: discoveryErrorKind,
    startDiscovery,
  } = useDiscoveryStream();
  const queryClient = useQueryClient();
  const { show } = useToast();

  // Device IDs that were known when the current scan started (initially: when this page was mounted, because a scan
  // can already be running after a reload). Used to determine how many NEW devices the scan found.
  const knownDeviceIdsRef = useRef<Set<string> | null>(null);
  knownDeviceIdsRef.current ??= new Set(
    (queryClient.getQueryData<Device[]>(["devices"]) ?? []).map((d) => d.device_id)
  );

  const completedRef = useRef(false);

  // A new scan resets the "toast shown" flag, otherwise only the first scan per page visit would show its result
  useEffect(() => {
    if (!completed) completedRef.current = false;
  }, [completed]);

  // Show toast when discovery completes: the count and the names of the new devices (like the manual search by IP)
  useEffect(() => {
    if (completed && !completedRef.current) {
      completedRef.current = true;
      const known = knownDeviceIdsRef.current ?? new Set<string>();
      const newDevices = devicesFound.filter(
        (d, index) =>
          !known.has(d.device_id) &&
          devicesFound.findIndex((o) => o.device_id === d.device_id) === index
      );
      const [single] = newDevices;
      if (newDevices.length === 1 && single) {
        // exactly the toast of the manual search by IP
        show(t("settings.manualIps.deviceAdded", { name: single.name, ip: single.ip }), "success");
        return;
      }
      const summary = t("settings.discovery.devicesFound", { count: newDevices.length });
      // one device per line so long names do not wrap into each other on small screens
      const shown = newDevices.slice(0, MAX_TOAST_DEVICES).map((d) => `${d.name} (${d.ip})`);
      const hidden = newDevices.length - shown.length;
      if (hidden > 0) shown.push(t("settings.discovery.moreDevices", { count: hidden }));
      show(newDevices.length > 0 ? `${summary}:\n${shown.join("\n")}` : summary, "success");
    }
  }, [completed, devicesFound, show, t]);

  // A failed scan is reported (it used to end silently); "already running" is only a hint
  useEffect(() => {
    if (!discoveryError) return;
    const alreadyRunning = discoveryErrorKind === "alreadyRunning";
    show(
      alreadyRunning ? t("discovery.alreadyRunning") : t("discovery.failed"),
      alreadyRunning ? "info" : "error"
    );
  }, [discoveryError, discoveryErrorKind, show, t]);

  const handleScan = () => {
    knownDeviceIdsRef.current = new Set(
      (queryClient.getQueryData<Device[]>(["devices"]) ?? []).map((d) => d.device_id)
    );
    completedRef.current = false;
    void startDiscovery();
  };

  const validateIP = (ip: string): boolean => {
    const parts = ip.split(".");
    if (parts.length !== 4) return false;
    return parts.every((part) => {
      const num = parseInt(part, 10);
      return num >= 0 && num <= 255 && part === num.toString();
    });
  };

  const handleAddIP = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmedIP = newIP.trim();

    if (!trimmedIP) {
      setError(t("settings.manualIps.enterIp"));
      return;
    }

    if (!validateIP(trimmedIP)) {
      setError(t("settings.manualIps.invalidFormat"));
      return;
    }

    try {
      const result = await probeDevice.mutateAsync(trimmedIP);
      setNewIP("");
      setError("");
      show(t("settings.manualIps.deviceAdded", { name: result.name, ip: result.ip }), "success");
    } catch (err) {
      console.error("[Settings] Probe failed:", err);
      setError(t("settings.manualIps.probeError", { ip: trimmedIP }));
    }
  };

  const handleDownloadLogs = async () => {
    setDownloadState("busy");
    setDownloadError(null);
    try {
      const resp = await fetch("/api/logs/backend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          frontend_logs: getLogEntries(),
          frontend_log_buffers: getLogBuffers(),
        }),
      });
      if (!resp.ok) throw new HttpStatusError(resp.status);
      const blob = await resp.blob();
      const disposition = resp.headers.get("Content-Disposition") || "";
      const execResult = /filename="(.+?)"/.exec(disposition);
      const filename = execResult?.[1] || "oct-backend.log";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setDownloadState("idle");
    } catch (err) {
      console.error("Log download failed:", err);
      setDownloadError(toDownloadFailure(err));
      setDownloadState("error");
    }
  };

  if (loading) {
    return (
      <Page title={t("settings.title")}>
        <StateBox variant="loading" title={t("settings.loading")} />
      </Page>
    );
  }

  if (queryError) {
    return (
      <Page title={t("settings.title")}>
        <StateBox
          variant="error"
          title={t("settings.errorTitle")}
          actions={
            <Button
              onClick={() => {
                refetch();
              }}
            >
              {t("common.retry")}
            </Button>
          }
        >
          {toUserMessage(queryError.message)}
        </StateBox>
      </Page>
    );
  }

  const downloading = downloadState === "busy";
  let downloadErrorText = "";
  if (downloadError?.kind === "http") {
    downloadErrorText = t("settings.logging.downloadFailedHttp", { status: downloadError.status });
  } else if (downloadError?.kind === "network") {
    downloadErrorText = t("settings.logging.downloadFailedNetwork");
  } else if (downloadError) {
    downloadErrorText = t("settings.logging.downloadFailedUnknown");
  }

  return (
    <Page title={t("settings.title")}>
      {/* Device Discovery Section */}
      <div className="st-grid">
        <Card as="section" className="st-card" aria-labelledby="st-discovery-title">
          <h2 id="st-discovery-title" className="ui-h2 st-h2">
            <span className="st-h2-icon" aria-hidden="true">
              {Icon.Search(22)}
            </span>
            {t("settings.deviceDiscovery.sectionTitle")}
          </h2>

          {/* Primary: Automatic Discovery */}
          <div className="st-method">
            <h3 className="ui-h3">{t("settings.deviceDiscovery.autoTitle")}</h3>
            <p className="st-text">{t("settings.deviceDiscovery.autoDescription")}</p>
            <Button
              className="st-scan"
              icon={Icon.Search(18)}
              busy={isDiscovering}
              onClick={handleScan}
            >
              {isDiscovering
                ? t("settings.deviceDiscovery.scanning")
                : t("settings.deviceDiscovery.scanButton")}
            </Button>
            <output className="visually-hidden">
              {isDiscovering ? t("settings.deviceDiscovery.scanningStatus") : ""}
            </output>
          </div>

          {/* Secondary: Manual IPs */}
          <div className="st-method">
            <h3 className="ui-h3">{t("settings.deviceDiscovery.manualTitle")}</h3>
            <p className="st-text">{t("settings.deviceDiscovery.manualDescription")}</p>

            {/* noValidate: our own messages appear instead of the browser bubble */}
            <form onSubmit={handleAddIP} className="st-ip" noValidate>
              <Field
                className="st-ip-field"
                label={t("settings.manualIps.label")}
                hint={error ? undefined : t("settings.manualIps.hint")}
                error={error || undefined}
              >
                <TextInput
                  value={newIP}
                  onChange={(e) => setNewIP(e.target.value)}
                  placeholder={t("settings.manualIps.placeholder")}
                  className="st-ip-input"
                  pattern="^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  disabled={probeDevice.isPending}
                />
              </Field>
              <Button type="submit" className="st-add" busy={probeDevice.isPending}>
                {probeDevice.isPending
                  ? t("settings.manualIps.probing")
                  : t("settings.manualIps.addButton")}
              </Button>
            </form>
          </div>
        </Card>

        {/* Logging Section */}
        <Card as="section" className="st-card" aria-labelledby="st-logging-title">
          <h2 id="st-logging-title" className="ui-h2 st-h2">
            <span className="st-h2-icon" aria-hidden="true">
              {Icon.FileText(22)}
            </span>
            {t("settings.logging.sectionTitle")}
          </h2>

          <p className="st-text">{t("settings.logging.description")}</p>

          {/* Log Level Dropdown */}
          <div className="st-level">
            <Field label={t("settings.logging.logLevel")}>
              <Select
                className="st-level-select"
                value={
                  logLevelData?.level === "CRITICAL" ? "CRITICAL" : (logLevelData?.level ?? "INFO")
                }
                onChange={(e) => setLogLevel.mutate(e.target.value)}
                disabled={setLogLevel.isPending}
                aria-busy={setLogLevel.isPending}
              >
                <option value="CRITICAL">{t("settings.logging.levelOff")}</option>
                <option value="INFO">{t("settings.logging.levelInfo")}</option>
                <option value="DEBUG">{t("settings.logging.levelDebug")}</option>
              </Select>
            </Field>
            <output className="visually-hidden">
              {setLogLevel.isPending ? t("settings.logging.levelSaving") : ""}
            </output>
          </div>

          {/* Download Logs */}
          <div className="st-download">
            <p className="st-text">{t("settings.logging.downloadDescription")}</p>
            <Button
              variant="secondary"
              className="st-download-btn"
              icon={Icon.Download(18)}
              busy={downloading}
              onClick={() => void handleDownloadLogs()}
            >
              {downloading ? t("settings.logging.downloading") : t("settings.logging.downloadLogs")}
            </Button>
            {downloadState === "error" && (
              <Alert
                variant="error"
                className="st-download-error"
                actions={
                  <Button variant="outline" size="sm" onClick={() => void handleDownloadLogs()}>
                    {t("common.retry")}
                  </Button>
                }
              >
                {downloadErrorText}
              </Alert>
            )}
          </div>
        </Card>
      </div>
    </Page>
  );
}
