import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { HAS_TUNEIN_SUPPORT } from "../config/capabilities";
import { Icon } from "./Icon";
import "./NowPlaying.css";

const DEFAULT_ARTWORKS = [
  "/images/default-artwork-1.jpg",
  "/images/default-artwork-2.jpg",
  "/images/default-artwork-3.jpg",
];

export interface NowPlayingData {
  art_url?: string;
  station?: string;
  track?: string;
  artist?: string;
  play_status?: string;
  source?: string;
  preset_number?: number | null;
  /** Name of the matched saved preset (folder or title the user picked). */
  preset_name?: string;
}

interface NowPlayingProps {
  readonly nowPlaying?: NowPlayingData | null;
  /** Replaces the header text (e.g. "Switching to AUX..."). */
  readonly headerLabel?: string;
  /** Right side of the header row: the source switch. */
  readonly headerAction?: ReactNode;
}

interface SourceBadgeConfig {
  className: string;
  titleKey: string;
  icon: () => ReactElement;
}

const SOURCE_BADGE_MAP: Record<string, SourceBadgeConfig> = {
  BLUETOOTH: {
    className: "bluetooth",
    titleKey: "player.source.bluetooth",
    icon: () => Icon.Bluetooth(20),
  },
  INTERNET_RADIO: {
    className: "radio",
    titleKey: "player.source.radio",
    icon: () => Icon.Radio(20),
  },
  LOCAL_INTERNET_RADIO: {
    className: "radio",
    titleKey: "player.source.radio",
    icon: () => Icon.Radio(20),
  },
  AUX: { className: "aux", titleKey: "player.source.aux", icon: () => Icon.Headphones(20) },
  AIRPLAY: {
    className: "airplay",
    titleKey: "player.source.airplay",
    icon: () => Icon.Airplay(20),
  },
  DLNA: { className: "dlna", titleKey: "player.source.dlna", icon: () => Icon.Speaker(20) },
  TV: { className: "tv", titleKey: "player.source.tv", icon: () => Icon.Tv(20) },
  HDMI_1: { className: "tv", titleKey: "player.source.tv", icon: () => Icon.Tv(20) },
  SPOTIFY: {
    className: "streaming",
    titleKey: "player.source.spotify",
    icon: () => Icon.Music(20),
  },
  DEEZER: { className: "streaming", titleKey: "player.source.deezer", icon: () => Icon.Music(20) },
  PANDORA: {
    className: "streaming",
    titleKey: "player.source.pandora",
    icon: () => Icon.Music(20),
  },
  AMAZON: { className: "streaming", titleKey: "player.source.amazon", icon: () => Icon.Music(20) },
  STORED_MUSIC: {
    className: "streaming",
    titleKey: "player.source.storedMusic",
    icon: () => Icon.HardDrive(20),
  },
};

function getSourceBadge(t: (key: string) => string, source?: string, named = false) {
  if (!source) return null;
  // TUNEIN only gets a badge when resolver is active
  if (source === "TUNEIN" && !HAS_TUNEIN_SUPPORT) return null;
  const config = source === "TUNEIN" ? SOURCE_BADGE_MAP.INTERNET_RADIO : SOURCE_BADGE_MAP[source];
  if (!config) return null;
  const title = t(config.titleKey);
  // Non-radio sources repeat their name as text in the header: hide the badge from screen readers there.
  // A named DLNA preset shows its name instead, so the badge alone tells the source.
  const hasTextLabel = getSourceLabel(t, source) !== null && !named;
  return (
    <div
      className={`ui-source np-source ${config.className}`}
      title={title}
      {...(hasTextLabel ? { "aria-hidden": true } : { role: "img", "aria-label": title })}
    >
      {config.icon()}
    </div>
  );
}

let _artworkCounter = 0;

function ArtworkImage({ artUrl }: Readonly<{ artUrl?: string }>) {
  const fallback = useMemo(() => DEFAULT_ARTWORKS[_artworkCounter++ % DEFAULT_ARTWORKS.length], []);
  const [src, setSrc] = useState(artUrl || fallback);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (artUrl) {
      setSrc(artUrl);
      setFailed(false);
    } else {
      setSrc(fallback);
      setFailed(true);
    }
  }, [artUrl, fallback]);

  const handleError = useCallback(() => {
    if (!failed) {
      setSrc(fallback);
      setFailed(true);
    }
  }, [failed, fallback]);

  return <img src={src} alt="" onError={handleError} />;
}

// Sources the source switch can show as pressed
const SWITCH_SOURCES = new Set([
  "INTERNET_RADIO",
  "LOCAL_INTERNET_RADIO",
  "TUNEIN",
  "BLUETOOTH",
  "AUX",
]);

// Without a station name these say "No station"; every other unnamed source says "Other source"
const RADIO_SOURCES = new Set(["INTERNET_RADIO", "LOCAL_INTERNET_RADIO", "TUNEIN"]);

const SOURCE_LABEL_KEYS: Record<string, string> = {
  BLUETOOTH: "player.source.bluetooth",
  AUX: "player.source.aux",
  AIRPLAY: "player.source.airplay",
  DLNA: "player.source.dlna",
  TV: "player.source.tv",
  HDMI_1: "player.source.tv",
  SPOTIFY: "player.source.spotify",
  DEEZER: "player.source.deezer",
  PANDORA: "player.source.pandora",
  AMAZON: "player.source.amazon",
  STORED_MUSIC: "player.source.storedMusic",
  // Wave console (CD, DAB+, AM/FM, AUX): the speaker reports one source, no station and no track
  LOCAL: "player.source.local",
};

function getSourceLabel(t: (key: string) => string, source?: string): string | null {
  const key = source ? SOURCE_LABEL_KEYS[source] : undefined;
  return key ? t(key) : null;
}

function getHeaderDisplay(
  t: (key: string, opts?: Record<string, unknown>) => string,
  station?: string,
  source?: string,
  presetNumber?: number | null,
  presetName?: string
): string {
  if (source === "STORED_MUSIC") {
    if (presetName) return presetName;
    const badge = t("player.dlna.badge");
    return presetNumber ? `${badge} · ${t("player.dlna.preset", { number: presetNumber })}` : badge;
  }
  // For non-radio sources, show source label (e.g. "Bluetooth", "AUX")
  const sourceLabel = getSourceLabel(t, source);
  if (sourceLabel) {
    // If station is set (e.g. BT device name), show "Bluetooth · My Phone"
    return station ? `${sourceLabel} · ${station}` : sourceLabel;
  }
  // Radio sources: show station name
  if (station) return station;
  return t(!source || RADIO_SOURCES.has(source) ? "player.noStation" : "player.otherSource");
}

function MarqueeText({
  text,
  className,
  active,
  onOverflow,
  onCycleEnd,
}: Readonly<{
  text: string;
  className: string;
  /** Scroll once out and back now; afterwards the text rests with an ellipsis. */
  active: boolean;
  onOverflow: (overflows: boolean) => void;
  onCycleEnd: () => void;
}>) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const spanRef = useRef<HTMLSpanElement>(null);
  const [overflows, setOverflows] = useState(false);
  const [distance, setDistance] = useState(0);
  const onOverflowRef = useRef(onOverflow);
  onOverflowRef.current = onOverflow;

  useEffect(() => {
    const wrap = wrapRef.current;
    const span = spanRef.current;
    if (!wrap || !span) return;

    const measure = () => {
      const over = span.scrollWidth > wrap.clientWidth + 1;
      setOverflows(over);
      onOverflowRef.current(over);
      if (over) setDistance(span.scrollWidth - wrap.clientWidth);
    };

    const ro = new ResizeObserver(measure);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [text]);

  const animate = overflows && active;
  const duration = Math.max(6, distance / 10);

  return (
    <div ref={wrapRef} className={`np-marquee ${className}`} title={text}>
      <span
        ref={spanRef}
        className={`np-marquee-inner${animate ? " np-marquee-inner--scrolling" : ""}`}
        style={
          animate
            ? ({
                "--marquee-distance": `-${distance}px`,
                animationDuration: `${duration}s`,
              } as React.CSSProperties)
            : undefined
        }
        onAnimationEnd={onCycleEnd}
      >
        {text}
      </span>
    </div>
  );
}

function EmptyNowPlaying({
  headerLabel,
  headerAction,
}: Readonly<Pick<NowPlayingProps, "headerLabel" | "headerAction">>) {
  const { t } = useTranslation();
  return (
    <div className="np np--empty">
      <div className="np-header si-head">
        {headerAction ? (
          <div className="si-b-left">
            {headerLabel && <div className="np-station si-label">{headerLabel}</div>}
          </div>
        ) : null}
        {headerAction}
      </div>
      <div className="np-art">
        <div className="np-empty-inner">
          <span className="np-empty-icon" aria-hidden="true">
            {Icon.Music(28)}
          </span>
          <div className="np-placeholder" id="dv-no-playback">
            {t("player.noPlayback")}
          </div>
        </div>
      </div>
      <div className="np-info" />
    </div>
  );
}

function NowPlayingHeader({
  nowPlaying,
  headerLabel,
  headerAction,
}: Readonly<
  { nowPlaying: NowPlayingData } & Pick<NowPlayingProps, "headerLabel" | "headerAction">
>) {
  const { t } = useTranslation();
  // With the source switch the three choosable sources are shown by its pressed button: no extra badge for them.
  const badge =
    headerAction && SWITCH_SOURCES.has(nowPlaying.source ?? "")
      ? null
      : getSourceBadge(
          t,
          nowPlaying.source,
          nowPlaying.source === "STORED_MUSIC" && !!nowPlaying.preset_name
        );
  const label =
    headerLabel ??
    getHeaderDisplay(
      t,
      nowPlaying.station,
      nowPlaying.source,
      nowPlaying.preset_number,
      nowPlaying.preset_name
    );
  return (
    <div className={`np-header${headerAction ? " si-head" : ""}`}>
      {headerAction ? (
        <div className="si-b-left">
          {badge}
          <div className="np-station si-label" title={label}>
            {label}
          </div>
        </div>
      ) : (
        <>
          {badge}
          <div className="np-station" title={label}>
            {label}
          </div>
        </>
      )}
      {headerAction}
    </div>
  );
}

const ART_TILE_ICONS: Record<string, () => ReactElement> = {
  AUX: () => Icon.Headphones(56),
  BLUETOOTH: () => Icon.Bluetooth(56),
  LOCAL: () => Icon.Speaker(56),
};

function NowPlayingArt({ nowPlaying }: Readonly<{ nowPlaying: NowPlayingData }>) {
  // AUX and the Wave console have no cover; Bluetooth often has none: a quiet icon tile instead of a stock picture
  const source = nowPlaying.source ?? "";
  // The same for a source nobody knows: a stock picture would pretend that it is a station
  const named = !source || RADIO_SOURCES.has(source) || source in SOURCE_LABEL_KEYS;
  const tileIcon = nowPlaying.art_url
    ? undefined
    : (ART_TILE_ICONS[source] ?? (named ? undefined : () => Icon.Music(56)));
  if (tileIcon) {
    return (
      <div className="np-art np-art--none" aria-hidden="true">
        {tileIcon()}
      </div>
    );
  }
  return (
    <div className="np-art">
      <ArtworkImage artUrl={nowPlaying.art_url} />
    </div>
  );
}

export default function NowPlaying({
  nowPlaying,
  headerLabel,
  headerAction,
}: Readonly<NowPlayingProps>) {
  const [trackOverflows, setTrackOverflows] = useState(false);
  const [artistOverflows, setArtistOverflows] = useState(false);
  // Which line scrolls: the track once, then the artist once, then none until the user asks again
  const [run, setRun] = useState<"track" | "artist" | null>("track");

  const track = nowPlaying?.track;
  const artist = nowPlaying?.artist;
  useEffect(() => setTrackOverflows(false), [track]);
  useEffect(() => setArtistOverflows(false), [artist]);
  useEffect(() => setRun("track"), [track, artist]);

  const tooLong = trackOverflows || artistOverflows;
  const current = run === "track" && !trackOverflows ? "artist" : run;
  const runAgain = () => setRun((now) => now ?? "track");

  // The speaker's "no source" is the card without playback, not a station
  if (!nowPlaying || nowPlaying.source === "INVALID_SOURCE") {
    return <EmptyNowPlaying headerLabel={headerLabel} headerAction={headerAction} />;
  }

  return (
    <div className="np">
      <NowPlayingHeader
        nowPlaying={nowPlaying}
        headerLabel={headerLabel}
        headerAction={headerAction}
      />
      <NowPlayingArt nowPlaying={nowPlaying} />
      <div
        className="np-info"
        onPointerEnter={tooLong ? runAgain : undefined}
        onPointerDown={tooLong ? runAgain : undefined}
      >
        {nowPlaying.track && (
          <MarqueeText
            text={nowPlaying.track}
            className="np-track"
            active={trackOverflows && current === "track"}
            onOverflow={setTrackOverflows}
            onCycleEnd={() => setRun(artistOverflows ? "artist" : null)}
          />
        )}
        {nowPlaying.artist && (
          <MarqueeText
            text={nowPlaying.artist}
            className="np-artist"
            active={artistOverflows && current === "artist"}
            onOverflow={setArtistOverflows}
            onCycleEnd={() => setRun(null)}
          />
        )}
      </div>
    </div>
  );
}
