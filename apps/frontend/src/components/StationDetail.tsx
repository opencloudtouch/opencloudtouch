import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { userErrorMessage } from "../utils/errorMessages";
import {
  Alert,
  Avatar,
  Badge,
  Button,
  DescriptionList,
  DialogActions,
  ExternalLink,
  Icon,
  StateBox,
  type DescriptionItem,
} from "../ui";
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
}: StationDetailProps) {
  const { t } = useTranslation();
  const [station, setStation] = useState<StationDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

    fetchDetail();
    return () => controller.abort();
  }, [stationUuid, provider, t]);

  if (loading) {
    return (
      <div className="dlg-body sd">
        <StateBox variant="loading" inline compact title={t("common.loading")} headingLevel={3} />
      </div>
    );
  }

  if (error || !station) {
    return (
      <>
        <div className="dlg-body sd">
          <Alert variant="error">{error || t("common.stationNotFound")}</Alert>
        </div>
        <DialogActions
          divided
          cancel={
            <Button variant="secondary" icon={Icon.ArrowLeft(18)} onClick={onBack}>
              {t("common.back")}
            </Button>
          }
        />
      </>
    );
  }

  const items: DescriptionItem[] = [];
  if (station.codec)
    items.push({ id: "codec", label: t("stationDetail.codec"), value: station.codec });
  if (station.bitrate != null && station.bitrate > 0) {
    items.push({
      id: "bitrate",
      label: t("stationDetail.bitrate"),
      value: `${station.bitrate} kbps`,
    });
  }
  if (station.homepage) {
    items.push({
      id: "homepage",
      label: t("stationDetail.homepage"),
      value: (
        <ExternalLink
          href={station.homepage}
          externalLabel={t("stationDetail.opensInNewTab", "opens in a new tab")}
        >
          {safeHostname(station.homepage)}
        </ExternalLink>
      ),
    });
  }

  return (
    <>
      <section className="dlg-body sd" aria-label={station.name}>
        <div className="sd-head">
          <Avatar
            size={64}
            name={station.name}
            src={station.favicon ?? undefined}
            label={t("stationDetail.logo", "Station logo")}
          />
          <div className="sd-title">
            <h3 className="sd-name">{station.name}</h3>
            <span className="sd-country">{station.country}</span>
          </div>
        </div>

        {items.length > 0 && <DescriptionList items={items} />}

        {station.tags && station.tags.length > 0 && (
          <ul className="sd-tags" aria-label={t("stationDetail.tags", "Tags")}>
            {station.tags.map((tag) => (
              <li key={tag}>
                <Badge>{tag}</Badge>
              </li>
            ))}
          </ul>
        )}
      </section>

      <DialogActions
        divided
        cancel={
          <Button variant="secondary" icon={Icon.ArrowLeft(18)} onClick={onBack}>
            {t("common.back")}
          </Button>
        }
        primary={<Button onClick={() => onSelect(station)}>{t("common.saveAsPreset")}</Button>}
      />
    </>
  );
}

/** The homepage is data from the provider: a value that is not a URL shows as it is. */
function safeHostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}
