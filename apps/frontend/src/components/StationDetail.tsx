import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { userErrorMessage } from "../utils/errorMessages";
import { Icon } from "./Icon";
import "./StationDetail.css";

export interface StationDetailData {
  uuid: string;
  name: string;
  url: string;
  homepage: string | null;
  favicon: string | null;
  tags: string[] | null;
  country: string;
  codec: string | null;
  bitrate: number | null;
  provider: string;
}

interface StationDetailProps {
  stationUuid: string;
  provider?: string;
  onBack: () => void;
  onSelect: (station: StationDetailData) => void;
  /** Label of the primary action; the play mode plays instead of saving. */
  selectLabel?: string;
  /** A start of this action runs: the button is locked but keeps the focus. */
  busy?: boolean;
  /** Label of the busy action (the label becomes the progress, e.g. "Saving …"). */
  busyLabel?: string;
  /** The action failed: shown inline above the actions, with Retry. */
  selectError?: string | null;
  onRetrySelect?: () => void;
}

/** A failed action next to its button: what failed, and Retry. */
function ActionError({ message, onRetry }: Readonly<{ message: string; onRetry?: () => void }>) {
  const { t } = useTranslation();
  return (
    <div className="wz-status wz-status--error sd-action-error" role="alert">
      <span className="wz-icon" aria-hidden="true">
        {Icon.CircleX(20)}
      </span>
      <div className="wz-status-body">
        <span className="wz-status-text">{message}</span>
      </div>
      {onRetry && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>
          {Icon.Rotate(16)} {t("common.retry")}
        </button>
      )}
    </div>
  );
}

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "";

function getApiBaseUrl(): string {
  if (typeof window !== "undefined") {
    const cypress = (window as { Cypress?: { expose?: (key: string) => unknown } }).Cypress;
    const apiUrl = cypress?.expose?.("apiUrl");
    if (typeof apiUrl === "string" && apiUrl.length > 0) {
      return apiUrl.replace(/\/api\/?$/, "");
    }
  }
  return API_BASE_URL;
}

export default function StationDetail({
  stationUuid,
  provider,
  onBack,
  onSelect,
  selectLabel,
  busy = false,
  busyLabel,
  selectError,
  onRetrySelect,
}: Readonly<StationDetailProps>) {
  const { t } = useTranslation();
  const [station, setStation] = useState<StationDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // The row that opened this view is gone: the focus waits on the view's root while it loads,
  // then moves to the station's heading (or to Back when it failed).
  const rootRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const failed = !loading && (!!error || !station);

  useEffect(() => {
    rootRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (loading) return;
    (failed ? backRef.current : headingRef.current)?.focus({ preventScroll: true });
  }, [loading, failed]);

  useEffect(() => {
    const controller = new AbortController();

    async function fetchDetail() {
      setLoading(true);
      setError(null);
      try {
        const baseUrl = getApiBaseUrl();
        const providerParam = provider ? `?provider=${provider}` : "";
        const res = await fetch(
          `${baseUrl}/api/radio/station/${encodeURIComponent(stationUuid)}${providerParam}`,
          {
            signal: controller.signal,
          }
        );
        if (!res.ok) {
          setError(t("errors.loadFailed"));
          return;
        }
        const data: StationDetailData = await res.json();
        setStation(data);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(userErrorMessage(err));
      } finally {
        setLoading(false);
      }
    }

    void fetchDetail();
    return () => controller.abort();
  }, [stationUuid, provider, t]);

  if (loading) {
    return (
      <div className="sd" ref={rootRef} tabIndex={-1}>
        <output className="sd-loading">
          <span className="spinner" aria-hidden="true" />
          {t("common.loading")}
        </output>
      </div>
    );
  }

  if (error || !station) {
    return (
      <div className="sd" ref={rootRef} tabIndex={-1}>
        <div className="sd-body">
          <div className="wz-status wz-status--error" role="alert">
            <span className="wz-icon" aria-hidden="true">
              {Icon.CircleX(20)}
            </span>
            <div className="wz-status-body">
              <p className="sd-error">{error || t("common.stationNotFound")}</p>
            </div>
          </div>
        </div>
        <div className="sd-actions">
          <button ref={backRef} className="btn btn-secondary" onClick={onBack}>
            {Icon.ArrowLeft(18)} {t("common.back")}
          </button>
        </div>
      </div>
    );
  }

  const homepageUrl = station.homepage ? parseHomepage(station.homepage) : null;

  return (
    <div className="sd" ref={rootRef} tabIndex={-1}>
      <section
        className="sd-body"
        tabIndex={0} // NOSONAR(S6845): scrollable region must be keyboard-focusable (WCAG 2.1.1)
        aria-label={station.name}
      >
        <div className="sd-header">
          {station.favicon && (
            <img
              className="sd-favicon"
              src={station.favicon}
              alt=""
              onError={(e) => {
                (e.target as HTMLImageElement).style.display = "none";
              }}
            />
          )}
          <div className="sd-title">
            <h3 ref={headingRef} className="sd-name" tabIndex={-1}>
              {station.name}
            </h3>
            <span className="sd-country">{station.country}</span>
          </div>
        </div>

        <dl className="sd-meta">
          {station.codec && (
            <div className="sd-meta-item">
              <dt className="sd-label">{t("stationDetail.codec")}</dt>
              <dd className="sd-value">{station.codec}</dd>
            </div>
          )}
          {station.bitrate != null && station.bitrate > 0 && (
            <div className="sd-meta-item">
              <dt className="sd-label">{t("stationDetail.bitrate")}</dt>
              <dd className="sd-value">{station.bitrate} kbps</dd>
            </div>
          )}
          {station.homepage && (
            <div className="sd-meta-item">
              <dt className="sd-label">{t("stationDetail.homepage")}</dt>
              <dd className="sd-value">
                {homepageUrl ? (
                  <a
                    className="sd-link"
                    href={homepageUrl.href}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {homepageUrl.hostname}
                    {Icon.ExternalLink(14)}
                  </a>
                ) : (
                  station.homepage
                )}
              </dd>
            </div>
          )}
        </dl>

        {station.tags && station.tags.length > 0 && (
          <ul className="sd-tags">
            {station.tags.map((tag) => (
              <li key={tag} className="ui-badge sd-tag">
                {tag}
              </li>
            ))}
          </ul>
        )}
      </section>

      {selectError && <ActionError message={selectError} onRetry={onRetrySelect} />}
      <div className="sd-actions">
        <button className="btn btn-secondary" onClick={onBack}>
          {Icon.ArrowLeft(18)} {t("common.back")}
        </button>
        <button
          className="btn btn-primary"
          aria-busy={busy || undefined}
          aria-disabled={busy || undefined}
          onClick={busy ? undefined : () => onSelect(station)}
        >
          {busy && <span className="spinner-small" aria-hidden="true" />}
          {(busy && busyLabel) || selectLabel || t("common.saveAsPreset")}
        </button>
      </div>
    </div>
  );
}

/**
 * Parse a provider-supplied homepage. Returns null for malformed values and
 * for non-http(s) schemes, so the dialog never crashes on bad data and never
 * renders e.g. a javascript: link.
 */
function parseHomepage(value: string): URL | null {
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}
