import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { useQueryClient, useQuery, useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useProbeDevice } from "../hooks/useSettings";
import { useDiscoveryStream } from "../hooks/useDiscoveryStream";
import { busyProps } from "../utils/busy";
import { getLogEntries, getLogBuffers } from "../utils/logBuffer";
import { isValidIp, probeErrorText } from "../utils/ipAddress";
import { syncDebugFromBackendLevel } from "../utils/debug";
import type { Device } from "../api/devices";
import { Icon } from "../components/Icon";
import Loading from "../components/Loading";
import MediaServerSearchSettings from "../components/MediaServerSearchSettings";
import SettingRow from "../components/SettingRow";
import UnreachableDevices from "../components/UnreachableDevices";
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

const SCAN_ICON = { success: Icon.CircleCheck, info: Icon.Info, error: Icon.CircleX };

const LOG_LEVEL_KEY = ["log-level"];
/** Arrow keys on a closed list choose every level on the way: only the last one is written. */
const LEVEL_SAVE_DELAY_MS = 500;

/** The log level of the server: shows the choice at once and writes the last one after a pause or on leaving. */
function LogLevelRow() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const labelId = useId();
  const selectRef = useRef<HTMLSelectElement>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const pendingRef = useRef<{ level: string; timer: ReturnType<typeof setTimeout> } | null>(null);

  const query = useQuery<{ level: string }>({
    queryKey: LOG_LEVEL_KEY,
    queryFn: async () => {
      const res = await fetch("/api/logs/level");
      if (!res.ok) throw new Error("Failed to fetch log level");
      return res.json() as Promise<{ level: string }>;
    },
    staleTime: 60_000,
  });
  const current = query.data?.level;

  const { mutate, isPending, isError, variables } = useMutation<{ level: string }, Error, string>({
    scope: { id: "log-level" }, // one after the other: the last choice wins on the server too
    mutationFn: async (level: string) => {
      const res = await fetch("/api/logs/level", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ level }),
      });
      if (!res.ok) throw new Error("Failed to set log level");
      return res.json() as Promise<{ level: string }>;
    },
    onSuccess: (data, level) => {
      queryClient.setQueryData(LOG_LEVEL_KEY, data);
      syncDebugFromBackendLevel(data.level);
      setSaved(pendingRef.current === null);
      setChosen((now) => (now === level ? null : now));
    },
    onError: (_error, level) => setChosen((now) => (now === level ? null : now)),
  });

  const flush = useCallback(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    clearTimeout(pending.timer);
    pendingRef.current = null;
    mutate(pending.level);
  }, [mutate]);
  useEffect(() => flush, [flush]);

  const choose = (level: string) => {
    setSaved(false);
    setChosen(level);
    if (pendingRef.current) clearTimeout(pendingRef.current.timer);
    pendingRef.current = { level, timer: setTimeout(flush, LEVEL_SAVE_DELAY_MS) };
  };

  const levels = [
    ["CRITICAL", t("settings.logging.levelOff")],
    ["INFO", t("settings.logging.levelInfo")],
    ["DEBUG", t("settings.logging.levelDebug")],
  ];
  // set by the configuration of the server, for example WARNING
  if (current && !levels.some(([level]) => level === current)) levels.unshift([current, current]);

  let error: string | null = null;
  if (current === undefined && query.isError) error = t("settings.logging.levelLoadError");
  else if (isError) error = t("settings.logging.levelError");

  return (
    <SettingRow
      label={t("settings.logging.logLevel")}
      labelId={labelId}
      hint={t("settings.logging.levelHint")}
      saved={saved}
      error={error}
      // Retry disappears with the error: the focus goes to what stays
      onRetry={() => {
        if (current === undefined) {
          document.getElementById("st-logging-title")?.focus();
          void query.refetch();
        } else if (variables) {
          selectRef.current?.focus();
          setChosen(variables);
          mutate(variables);
        }
      }}
    >
      {current === undefined ? (
        !query.isError && <Loading label={t("settings.logging.levelLoading")} />
      ) : (
        <>
          {isPending && <span className="spinner-small" aria-hidden="true" />}
          <select
            id="log-level-select"
            ref={selectRef}
            className="ui-select st-level"
            aria-labelledby={labelId}
            value={chosen ?? current}
            onChange={(e) => choose(e.target.value)}
            onBlur={flush}
            aria-busy={isPending || undefined}
          >
            {levels.map(([level, label]) => (
              <option key={level} value={level}>
                {label}
              </option>
            ))}
          </select>
          <output className="visually-hidden">
            {isPending ? t("settings.logging.levelSaving") : ""}
          </output>
        </>
      )}
    </SettingRow>
  );
}

export default function Settings() {
  const { t } = useTranslation();
  const [newIP, setNewIP] = useState("");
  const [error, setError] = useState("");
  const [added, setAdded] = useState("");
  const ipId = useId();
  const ipHintId = `${ipId}-hint`;
  const ipErrorId = `${ipId}-error`;
  // state of the log download (a failed download used to be silent)
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<DownloadFailure | null>(null);
  const downloadRef = useRef<HTMLButtonElement>(null);
  const probeDevice = useProbeDevice();
  const probing = probeDevice.isPending;

  // Discovery
  const {
    isDiscovering,
    devicesFound,
    failedDevices = [],
    completed,
    error: discoveryError,
    errorKind: discoveryErrorKind,
    startDiscovery,
  } = useDiscoveryStream();
  const queryClient = useQueryClient();

  // Device IDs that were known when the current scan started (initially: when this page was mounted, because a scan
  // can already be running after a reload). Used to determine how many NEW devices the scan found.
  const readKnownIds = () =>
    new Set((queryClient.getQueryData<Device[]>(["devices"]) ?? []).map((d) => d.device_id));
  const [knownIds, setKnownIds] = useState(readKnownIds);

  // The result stays under the button until the next scan: the new devices by name, or what went wrong
  const scanResult = useMemo((): { tone: "success" | "info" | "error"; text: string } | null => {
    if (discoveryErrorKind === "alreadyRunning")
      return { tone: "info", text: t("discovery.alreadyRunning") };
    if (discoveryError) return { tone: "error", text: t("discovery.failed") };
    if (!completed) return null;
    const found = new Map(devicesFound.map((d) => [d.device_id, d]));
    const newDevices = [...found.values()].filter((d) => !knownIds.has(d.device_id));
    const [first] = newDevices;
    if (newDevices.length === 1 && first) {
      // exactly the words of the manual search by IP
      const text = t("settings.manualIps.deviceAdded", { name: first.name, ip: first.ip });
      return { tone: "success", text };
    }
    const summary = t("settings.discovery.devicesFound", { count: newDevices.length });
    if (newDevices.length === 0) return { tone: "info", text: summary };
    // one device per line so long names do not run into each other
    const lines = newDevices.map((d) => `${d.name} (${d.ip})`);
    return { tone: "success", text: `${summary}:\n${lines.join("\n")}` };
  }, [completed, devicesFound, discoveryError, discoveryErrorKind, knownIds, t]);

  const handleScan = () => {
    if (isDiscovering) return;
    setKnownIds(readKnownIds());
    void startDiscovery();
  };

  const handleAddIP = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (probing) return;
    const trimmedIP = newIP.trim();
    setAdded("");

    if (!trimmedIP) {
      setError(t("settings.manualIps.enterIp"));
      return;
    }

    if (!isValidIp(trimmedIP)) {
      setError(t("settings.manualIps.invalidFormat"));
      return;
    }

    setError("");
    try {
      const result = await probeDevice.mutateAsync(trimmedIP);
      setNewIP("");
      setAdded(t("settings.manualIps.deviceAdded", { name: result.name, ip: result.ip }));
    } catch (err) {
      console.error("[Settings] Probe failed:", err);
      setError(probeErrorText(err, t("settings.manualIps.probeError", { ip: trimmedIP })));
    }
  };

  const handleDownloadLogs = async () => {
    if (downloading) return;
    setDownloading(true);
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
    } catch (err) {
      console.error("Log download failed:", err);
      setDownloadError(toDownloadFailure(err));
    } finally {
      setDownloading(false);
    }
  };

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

      <div className="st-grid">
        <section className="ui-card st-card" aria-labelledby="st-discovery-title">
          <h2 id="st-discovery-title" className="ui-h2 st-h2">
            <span className="st-h2-icon" aria-hidden="true">
              {Icon.Search(22)}
            </span>
            {t("settings.deviceDiscovery.sectionTitle")}
          </h2>
          <div className="st-rows">
            <SettingRow
              label={t("settings.deviceDiscovery.autoTitle")}
              hint={t("settings.deviceDiscovery.autoDescription")}
            >
              <button
                type="button"
                className="btn btn-primary st-scan"
                onClick={handleScan}
                {...busyProps(isDiscovering)}
              >
                {isDiscovering ? (
                  <span className="spinner-small" aria-hidden="true" />
                ) : (
                  Icon.Search(18)
                )}
                {isDiscovering
                  ? t("settings.deviceDiscovery.scanning")
                  : t("settings.deviceDiscovery.scanButton")}
              </button>
            </SettingRow>
            <div className="st-scan-result">
              {/* always there, so the result is read out */}
              <output className="st-scan-output">
                {isDiscovering && (
                  <span className="visually-hidden">
                    {t("settings.deviceDiscovery.scanningStatus")}
                  </span>
                )}
                {!isDiscovering && scanResult && (
                  <span className={`wz-status wz-status--${scanResult.tone}`}>
                    <span className="wz-icon" aria-hidden="true">
                      {SCAN_ICON[scanResult.tone](22)}
                    </span>
                    <span className="wz-status-body">
                      <span className="wz-status-text st-scan-text">{scanResult.text}</span>
                    </span>
                  </span>
                )}
              </output>
              {!isDiscovering && <UnreachableDevices devices={failedDevices} />}
            </div>

            {/* one address by hand: the field needs the full width, so it stands below its text */}
            <div className="ui-setting">
              <div className="ui-setting-text">
                <span className="ui-setting-label">
                  {t("settings.deviceDiscovery.manualTitle")}
                </span>
                <span className="ui-setting-hint">
                  {t("settings.deviceDiscovery.manualDescription")}
                </span>
              </div>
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
                      setError("");
                      setAdded("");
                    }}
                    placeholder={t("settings.manualIps.placeholder")}
                    className="ui-input"
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? ipErrorId : ipHintId}
                    readOnly={probing}
                  />
                  <button
                    type="submit"
                    className="btn btn-secondary st-add"
                    {...busyProps(probing)}
                  >
                    {probing && <span className="spinner-small" aria-hidden="true" />}
                    {probing ? t("settings.manualIps.probing") : t("settings.manualIps.addButton")}
                  </button>
                </div>
                {/* one reserved slot: hint, or the result in its place */}
                <div className="st-ip-msg">
                  <output className="ui-field-hint st-ip-added">
                    {added && (
                      <>
                        {Icon.Check(16)}
                        <span>{added}</span>
                      </>
                    )}
                  </output>
                  {error && (
                    <div id={ipErrorId} className="ui-field-error" role="alert">
                      {Icon.CircleX(16)}
                      <span>{error}</span>
                    </div>
                  )}
                  {!error && !added && (
                    <p id={ipHintId} className="ui-field-hint">
                      {t("settings.manualIps.hint")}
                    </p>
                  )}
                </div>
              </form>
            </div>
          </div>
        </section>

        <section className="ui-card st-card" aria-labelledby="st-logging-title">
          <h2 id="st-logging-title" tabIndex={-1} className="ui-h2 st-h2">
            <span className="st-h2-icon" aria-hidden="true">
              {Icon.FileText(22)}
            </span>
            {t("settings.logging.sectionTitle")}
          </h2>
          <div className="st-rows">
            <LogLevelRow />
            <SettingRow
              label={t("settings.logging.fileLabel")}
              hint={t("settings.logging.downloadDescription")}
              error={downloadErrorText || null}
              onRetry={() => {
                downloadRef.current?.focus();
                void handleDownloadLogs();
              }}
            >
              <button
                ref={downloadRef}
                type="button"
                className="btn btn-secondary st-download-btn"
                onClick={() => void handleDownloadLogs()}
                {...busyProps(downloading)}
              >
                {downloading ? (
                  <span className="spinner-small" aria-hidden="true" />
                ) : (
                  Icon.Download(18)
                )}
                {downloading
                  ? t("settings.logging.downloading")
                  : t("settings.logging.downloadLogs")}
              </button>
            </SettingRow>
          </div>
        </section>

        <MediaServerSearchSettings />
      </div>
    </div>
  );
}
