import { useState, useEffect, useRef, useId, FormEvent } from "react";
import { useQueryClient, useQuery, useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useProbeDevice } from "../hooks/useSettings";
import { useDiscoveryStream } from "../hooks/useDiscoveryStream";
import { useToast } from "../contexts/ToastContext";
import { getLogEntries, getLogBuffers } from "../utils/logBuffer";
import { syncDebugFromBackendLevel } from "../utils/debug";
import type { Device } from "../api/devices";
import { isApiErrorInstance } from "../api/types";
import { Icon } from "../components/Icon";
import MediaServerSearchSettings from "../components/MediaServerSearchSettings";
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

/** Backend log levels offered in the UI; "CRITICAL" is shown as "critical errors only". */
const LOG_LEVELS = [
  { value: "CRITICAL", labelKey: "settings.logging.levelOff" },
  { value: "INFO", labelKey: "settings.logging.levelInfo" },
  { value: "DEBUG", labelKey: "settings.logging.levelDebug" },
] as const;

/** Translated name of a backend log level; a level the UI does not offer is "unknown", never the raw enum. */
function logLevelLabelKey(level: string | undefined): string {
  return LOG_LEVELS.find((l) => l.value === level)?.labelKey ?? "settings.logging.levelUnknown";
}

/**
 * SET-29: what went wrong when probing an IP. The backend answers 404 when no speaker answered at
 * that address; everything else (OCT server unreachable, timeout, server error) is a different
 * problem with a different next step.
 */
function probeErrorKey(err: unknown): string {
  if (isApiErrorInstance(err)) {
    if (err.status === 404) return "settings.manualIps.probeError";
    if (err.status === 422) return "settings.manualIps.invalidFormat";
    if (err.status === 408 || err.status === 504) return "settings.manualIps.probeErrorTimeout";
    return "settings.manualIps.probeErrorOther";
  }
  if (err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError"))
    return "settings.manualIps.probeErrorTimeout";
  // fetch() rejects with a TypeError ("Failed to fetch") when the OCT server cannot be reached
  if (err instanceof TypeError) return "settings.manualIps.probeErrorNetwork";
  return "settings.manualIps.probeErrorOther";
}

/** Devices of a scan that were not known when it started, each once. */
function newDevicesOf(found: Device[], known: Set<string>): Device[] {
  return found.filter(
    (d, index) =>
      !known.has(d.device_id) && found.findIndex((o) => o.device_id === d.device_id) === index
  );
}

export default function Settings() {
  const { t } = useTranslation();
  const [newIP, setNewIP] = useState("");
  const [error, setError] = useState("");
  const ipId = useId();
  const ipHintId = `${ipId}-hint`;
  const ipErrorId = `${ipId}-error`;
  // state of the log download (a failed download used to be silent)
  const [downloadState, setDownloadState] = useState<"idle" | "busy" | "error">("idle");
  const [downloadError, setDownloadError] = useState<DownloadFailure | null>(null);

  // SET-11: the page does not wait for any query; each section shows its own loading and error state
  const probeDevice = useProbeDevice();
  const levelHintId = useId();

  // Log level query + mutation
  const {
    data: logLevelData,
    isPending: logLevelLoading,
    isError: logLevelFailed,
    refetch: refetchLogLevel,
  } = useQuery<{ level: string }>({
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
      show(
        t("settings.logging.levelChanged", { level: t(logLevelLabelKey(data.level)) }),
        "success"
      );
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
      const newDevices = newDevicesOf(devicesFound, knownDeviceIdsRef.current ?? new Set());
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
      show(
        newDevices.length > 0 ? `${summary}:\n${shown.join("\n")}` : summary,
        "success",
        5000 + 1500 * shown.length
      );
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
    if (isDiscovering) return; // aria-disabled instead of disabled: the button keeps the focus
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
      const num = Number.parseInt(part, 10);
      return num >= 0 && num <= 255 && part === num.toString();
    });
  };

  const handleAddIP = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (probeDevice.isPending) return; // Enter in the field or a second click while probing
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
      setError(t(probeErrorKey(err), { ip: trimmedIP }));
    }
  };

  const handleDownloadLogs = async () => {
    if (downloadState === "busy") return; // aria-disabled instead of disabled: the button keeps the focus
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

  const downloading = downloadState === "busy";

  // The scan result stays on the page (the toast disappears after a few seconds)
  let scanResult: { summary: string; devices: string[]; error?: boolean } | null = null;
  if (!isDiscovering && discoveryError) {
    scanResult = {
      summary:
        discoveryErrorKind === "alreadyRunning"
          ? t("discovery.alreadyRunning")
          : t("discovery.failed"),
      devices: [],
      error: discoveryErrorKind !== "alreadyRunning",
    };
  } else if (!isDiscovering && completed) {
    const newDevices = newDevicesOf(devicesFound, knownDeviceIdsRef.current ?? new Set());
    const [single] = newDevices;
    scanResult =
      newDevices.length === 1 && single
        ? {
            summary: t("settings.manualIps.deviceAdded", { name: single.name, ip: single.ip }),
            devices: [],
          }
        : {
            summary: t("settings.discovery.devicesFound", { count: newDevices.length }),
            devices: newDevices.map((d) => `${d.name} (${d.ip})`),
          };
  }
  let downloadErrorText = "";
  if (downloadError?.kind === "http") {
    downloadErrorText = t("settings.logging.downloadFailedHttp", { status: downloadError.status });
  } else if (downloadError?.kind === "network") {
    downloadErrorText = t("settings.logging.downloadFailedNetwork");
  } else if (downloadError) {
    downloadErrorText = t("settings.logging.downloadFailedUnknown");
  }

  return (
    <div className="st">
      <h1 className="ui-h1">{t("settings.title")}</h1>

      {/* Device Discovery Section */}
      <div className="st-grid">
        <section className="st-section" aria-labelledby="st-discovery-title">
          <h2 id="st-discovery-title" className="ui-h2 st-h2">
            <span className="st-h2-icon" aria-hidden="true">
              {Icon.Search(22)}
            </span>
            {t("settings.deviceDiscovery.sectionTitle")}
          </h2>

          <div className="ui-card st-card">
            {/* Primary: Automatic Discovery */}
            <div className="st-method">
              <h3 className="ui-h3">{t("settings.deviceDiscovery.autoTitle")}</h3>
              <p className="st-text">{t("settings.deviceDiscovery.autoDescription")}</p>
              <button
                type="button"
                className="btn btn-primary st-scan"
                onClick={handleScan}
                aria-disabled={isDiscovering || undefined}
                aria-busy={isDiscovering}
              >
                {isDiscovering ? (
                  <>
                    <span className="spinner-small" aria-hidden="true" />
                    {t("settings.deviceDiscovery.scanning")}
                  </>
                ) : (
                  <>
                    {Icon.Search(18)}
                    {t("settings.deviceDiscovery.scanButton")}
                  </>
                )}
              </button>
              <output className="visually-hidden">
                {isDiscovering ? t("settings.deviceDiscovery.scanningStatus") : ""}
              </output>
              {/* mounted empty, so the result is announced when it appears */}
              <output className="st-scan-result" data-testid="scan-result">
                {scanResult && (
                  <>
                    <p className={scanResult.error ? "ui-field-error" : "st-text"}>
                      {scanResult.error && Icon.CircleX(16)}
                      <span>{scanResult.summary}</span>
                    </p>
                    {scanResult.devices.length > 0 && (
                      <ul className="st-scan-list">
                        {scanResult.devices.map((device) => (
                          <li key={device}>{device}</li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </output>
            </div>

            {/* Secondary: Manual IPs */}
            <div className="st-method">
              <h3 className="ui-h3">{t("settings.deviceDiscovery.manualTitle")}</h3>
              <p className="st-text">{t("settings.deviceDiscovery.manualDescription")}</p>

              {/* noValidate: our own messages appear instead of the browser bubble */}
              <form onSubmit={handleAddIP} className="ui-field st-ip" noValidate>
                <label htmlFor={ipId} className="ui-label">
                  {t("settings.manualIps.label")}
                </label>
                <div className="st-ip-row">
                  <input
                    id={ipId}
                    type="text"
                    value={newIP}
                    onChange={(e) => {
                      setNewIP(e.target.value);
                      // the message was about the previous input; the hint returns while typing
                      if (error) setError("");
                    }}
                    placeholder={t("settings.manualIps.placeholder")}
                    className="ui-input"
                    pattern="^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$"
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? ipErrorId : ipHintId}
                    readOnly={probeDevice.isPending}
                  />
                  <button
                    type="submit"
                    className="btn btn-secondary st-add"
                    aria-disabled={probeDevice.isPending || undefined}
                    aria-busy={probeDevice.isPending}
                  >
                    {probeDevice.isPending ? (
                      <>
                        <span className="spinner-small" aria-hidden="true" />
                        {t("settings.manualIps.probing")}
                      </>
                    ) : (
                      t("settings.manualIps.addButton")
                    )}
                  </button>
                </div>
                {/* one reserved slot: hint, or the error in its place */}
                <div className="st-ip-msg">
                  {error ? (
                    <div id={ipErrorId} className="ui-field-error" role="alert">
                      {Icon.CircleX(16)}
                      <span>{error}</span>
                    </div>
                  ) : (
                    <p id={ipHintId} className="ui-field-hint">
                      {t("settings.manualIps.hint")}
                    </p>
                  )}
                </div>
              </form>
            </div>
          </div>
        </section>

        {/* Logging Section */}
        <section className="st-section" aria-labelledby="st-logging-title">
          <h2 id="st-logging-title" className="ui-h2 st-h2">
            <span className="st-h2-icon" aria-hidden="true">
              {Icon.FileText(22)}
            </span>
            {t("settings.logging.sectionTitle")}
          </h2>

          <div className="ui-card st-card">
            <p className="st-text">{t("settings.logging.description")}</p>

            {/* SET-14: three options, so a radio group (label, consequence, control) instead of a select */}
            <fieldset
              className="st-level"
              aria-describedby={levelHintId}
              aria-busy={setLogLevel.isPending}
            >
              <legend className="ui-label">{t("settings.logging.logLevel")}</legend>
              <p id={levelHintId} className="ui-field-hint">
                {t("settings.logging.levelHint")}
              </p>
              {logLevelLoading && (
                <p className="st-text st-level-state">
                  <span className="spinner-small" aria-hidden="true" />
                  {t("settings.logging.levelLoading")}
                </p>
              )}
              {logLevelFailed && (
                <div className="st-level-state">
                  {/* SET-30: the current level is unknown, no option is shown as if it were active */}
                  <p className="st-text st-level-current" data-testid="log-level-unknown">
                    {t("settings.logging.levelCurrent", {
                      level: t("settings.logging.levelUnknown"),
                    })}
                  </p>
                  <p className="ui-field-error" role="alert">
                    {Icon.CircleX(16)}
                    <span>{t("settings.logging.levelLoadError")}</span>
                  </p>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => void refetchLogLevel()}
                  >
                    {t("common.retry")}
                  </button>
                </div>
              )}
              {logLevelData && (
                <div className="st-levels">
                  {LOG_LEVELS.map(({ value, labelKey }) => (
                    <label key={value} className="st-level-option">
                      <input
                        type="radio"
                        name="log-level"
                        value={value}
                        checked={logLevelData.level === value}
                        onChange={() => {
                          if (!setLogLevel.isPending) setLogLevel.mutate(value);
                        }}
                        aria-disabled={setLogLevel.isPending || undefined}
                      />
                      <span>{t(labelKey)}</span>
                      {setLogLevel.isPending && setLogLevel.variables === value && (
                        <span className="ui-spin st-level-spin" aria-hidden="true">
                          {Icon.Loader(16)}
                        </span>
                      )}
                    </label>
                  ))}
                </div>
              )}
              <output className="visually-hidden">
                {setLogLevel.isPending ? t("settings.logging.levelSaving") : ""}
              </output>
            </fieldset>

            {/* Download Logs */}
            <div className="st-download">
              <p className="st-text">{t("settings.logging.downloadDescription")}</p>
              <button
                type="button"
                className="btn btn-secondary st-download-btn"
                onClick={() => void handleDownloadLogs()}
                aria-disabled={downloading || undefined}
                aria-busy={downloading}
              >
                {downloading ? (
                  <>
                    <span className="spinner-small" aria-hidden="true" />
                    {t("settings.logging.downloading")}
                  </>
                ) : (
                  <>
                    {Icon.Download(18)}
                    {t("settings.logging.downloadLogs")}
                  </>
                )}
              </button>
              {downloadState === "error" && (
                <div className="wz-status wz-status--error st-download-error" role="alert">
                  <span className="wz-icon" aria-hidden="true">
                    {Icon.CircleX(20)}
                  </span>
                  <div className="wz-status-body">
                    <p>{downloadErrorText}</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        <MediaServerSearchSettings />
      </div>
    </div>
  );
}
