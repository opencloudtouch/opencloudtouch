import { type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { busyProps } from "../utils/busy";
import { userErrorMessage } from "../utils/errorMessages";
import { Icon } from "./Icon";
import Loading from "./Loading";
import LoadError from "./LoadError";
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
  /** Saves the station as a preset (the same action as the save button of its result row). */
  onSelect: (station: StationDetailData) => void;
  /** Accessible name of the save button, with its target ("„SWR3“ in Preset 2 speichern"). */
  saveLabel?: (name: string) => string;
  /** Play mode: plays the station at once; the save button becomes the secondary action. */
  onPlay?: (station: StationDetailData) => void;
  /** A play start runs: the play button is locked but keeps the focus. */
  busy?: boolean;
  /** A save runs: the save button is locked but keeps the focus. */
  saving?: boolean;
  /** Shown above the actions, e.g. why the save failed. */
  notice?: ReactNode;
}

/** The provider passes on what users typed: only a full http(s) address becomes a link. */
function homepageUrl(homepage: string | null): URL | null {
  try {
    const url = new URL(homepage ?? "");
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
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
  saveLabel,
  onPlay,
  busy = false,
  saving = false,
  notice,
}: Readonly<StationDetailProps>) {
  const { t } = useTranslation();
  const [station, setStation] = useState<StationDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLHeadingElement>(null);

  // The row that opened the detail is gone: the focus waits here, then goes to the station's name
  useEffect(() => rootRef.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    const active = document.activeElement;
    if (station && (active === rootRef.current || active === document.body)) {
      nameRef.current?.focus({ preventScroll: true });
    }
  }, [station]);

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
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void fetchDetail();
    return () => controller.abort();
  }, [stationUuid, provider, t, attempt]);

  const back = (
    <button className="btn btn-secondary" onClick={onBack}>
      {Icon.ArrowLeft(18)} {t("common.back")}
    </button>
  );

  if (loading || error || !station) {
    return (
      <div ref={rootRef} className="sd" tabIndex={-1}>
        <div className="sd-body">
          {loading ? (
            <div className="sd-loading">
              <Loading label={t("common.loading")} />
            </div>
          ) : (
            <div className="sd-error">
              <LoadError
                variant="inline"
                title={t("stationDetail.title")}
                message={error || t("common.stationNotFound")}
                onRetry={() => {
                  rootRef.current?.focus({ preventScroll: true });
                  setAttempt((n) => n + 1);
                }}
              />
            </div>
          )}
        </div>
        <div className="sd-actions">{back}</div>
      </div>
    );
  }

  const homepage = homepageUrl(station.homepage);
  return (
    <div ref={rootRef} className="sd" tabIndex={-1}>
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
            <h3 ref={nameRef} className="sd-name" tabIndex={-1}>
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
          {homepage && (
            <div className="sd-meta-item">
              <dt className="sd-label">{t("stationDetail.homepage")}</dt>
              <dd className="sd-value">
                <a
                  className="sd-link"
                  href={homepage.href}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {homepage.hostname}
                  {Icon.ExternalLink(14)}
                </a>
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

      {notice && <div className="sd-notice">{notice}</div>}
      <div className="sd-actions">
        {back}
        <span className="sd-acts">
          <button
            type="button"
            className={`btn ${onPlay ? "btn-secondary" : "btn-primary"}`}
            aria-label={saveLabel?.(station.name)}
            disabled={busy}
            {...busyProps(saving)}
            onClick={() => {
              if (!saving) onSelect(station);
            }}
          >
            {saving ? <span className="spinner-small" aria-hidden="true" /> : Icon.Save(18)}{" "}
            {t("browse.save")}
          </button>
          {onPlay && (
            <button
              type="button"
              className="btn btn-primary"
              {...busyProps(busy)}
              onClick={busy ? undefined : () => onPlay(station)}
            >
              {busy ? <span className="spinner-small" aria-hidden="true" /> : Icon.Play(18)}{" "}
              {t("browse.play")}
            </button>
          )}
        </span>
      </div>
    </div>
  );
}
