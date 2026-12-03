import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { HAS_TUNEIN_SUPPORT } from "../config/capabilities";
import { Icon, NowPlaying as NowPlayingView, type NowPlayingState } from "../ui";

export interface NowPlayingData {
  art_url?: string;
  station?: string;
  track?: string;
  artist?: string;
  play_status?: string;
  source?: string;
}

interface NowPlayingProps {
  readonly nowPlaying?: NowPlayingData | null;
  /** Replaces the station line (e.g. "Switching to AUX..."). */
  readonly headerLabel?: string;
  /** The device is in standby: the silhouette shows the standby hint instead of a cover. */
  readonly standby?: boolean;
}

interface SourceTile {
  titleKey: string;
  icon: () => ReactNode;
}

const RADIO_TILE: SourceTile = { titleKey: "player.source.radio", icon: () => Icon.Radio(20) };
const STREAM_TILE = (titleKey: string): SourceTile => ({ titleKey, icon: () => Icon.Music(20) });

const SOURCE_TILES: Record<string, SourceTile> = {
  BLUETOOTH: { titleKey: "player.source.bluetooth", icon: () => Icon.Bluetooth(20) },
  INTERNET_RADIO: RADIO_TILE,
  LOCAL_INTERNET_RADIO: RADIO_TILE,
  AUX: { titleKey: "player.source.aux", icon: () => Icon.Headphones(20) },
  AIRPLAY: { titleKey: "player.source.airplay", icon: () => Icon.Airplay(20) },
  DLNA: { titleKey: "player.source.dlna", icon: () => Icon.Speaker(20) },
  TV: { titleKey: "player.source.tv", icon: () => Icon.Tv(20) },
  HDMI_1: { titleKey: "player.source.tv", icon: () => Icon.Tv(20) },
  SPOTIFY: STREAM_TILE("player.source.spotify"),
  DEEZER: STREAM_TILE("player.source.deezer"),
  PANDORA: STREAM_TILE("player.source.pandora"),
  AMAZON: STREAM_TILE("player.source.amazon"),
  STORED_MUSIC: STREAM_TILE("player.source.storedMusic"),
};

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
};

function getSourceTile(source?: string): SourceTile | null {
  if (!source) return null;
  // TUNEIN only gets a tile when the resolver is active
  if (source === "TUNEIN") return HAS_TUNEIN_SUPPORT ? RADIO_TILE : null;
  return SOURCE_TILES[source] ?? null;
}

function viewState(data: NowPlayingData): NowPlayingState {
  if (data.source === "AUX") return "aux";
  if (data.source === "BLUETOOTH") return "bluetooth";
  switch (data.play_status) {
    case "PLAY_STATE":
      return "playing";
    case "BUFFERING_STATE":
      return "buffering";
    case "PAUSE_STATE":
    case "STOP_STATE":
      return "paused";
    default:
      return "none";
  }
}

/**
 * What a device plays: source tile, station, cover, title and artist, in one fixed silhouette (library `NowPlaying`).
 * A missing cover shows the initials of the station; AUX and Bluetooth show their icon tile.
 */
export default function NowPlaying({
  nowPlaying,
  headerLabel,
  standby = false,
}: Readonly<NowPlayingProps>) {
  const { t } = useTranslation();

  if (standby) {
    return (
      <NowPlayingView
        state="standby"
        station={t("device.standbyTitle")}
        empty={{
          icon: Icon.Power(32),
          title: t("device.standbyTitle"),
          text: t("device.standbyHint"),
        }}
      />
    );
  }

  if (!nowPlaying) {
    return (
      <NowPlayingView
        state="none"
        station={headerLabel}
        empty={{ icon: Icon.Music(28), title: t("player.noPlayback") }}
      />
    );
  }

  const tile = getSourceTile(nowPlaying.source);
  const sourceLabelKey = nowPlaying.source ? SOURCE_LABEL_KEYS[nowPlaying.source] : undefined;
  const sourceLabel = sourceLabelKey ? t(sourceLabelKey) : null;
  // Non-radio sources name themselves ("Bluetooth · My phone"); radio shows the station name
  const station =
    headerLabel ??
    (sourceLabel
      ? nowPlaying.station
        ? `${sourceLabel} · ${nowPlaying.station}`
        : sourceLabel
      : nowPlaying.station || t("player.noStation"));
  const state = viewState(nowPlaying);
  // AUX has no cover and Bluetooth often has none: a quiet icon tile instead of initials
  const iconCover = !nowPlaying.art_url && (state === "aux" || state === "bluetooth");
  const stateText: Record<NowPlayingState, string> = {
    playing: t("device.prRunning"),
    buffering: t("device.prStarting"),
    paused: t("device.prPaused"),
    aux: t("player.stateActive", "Active"),
    bluetooth: t("player.stateActive", "Active"),
    standby: t("device.standbyTitle"),
    none: t("player.noPlayback"),
  };

  return (
    <NowPlayingView
      state={state}
      source={tile ? { icon: tile.icon(), label: t(tile.titleKey) } : undefined}
      station={station}
      art={
        iconCover
          ? { icon: state === "aux" ? Icon.Headphones(56) : Icon.Bluetooth(56) }
          : {
              src: nowPlaying.art_url,
              name: nowPlaying.station || nowPlaying.track || "?",
              label: nowPlaying.station
                ? t("player.coverOf", "Cover: {{name}}", { name: nowPlaying.station })
                : undefined,
            }
      }
      title={nowPlaying.track}
      artist={nowPlaying.artist}
      stateText={stateText[state]}
      pauseLabel={t("player.pauseScrolling", "Pause scrolling title")}
    />
  );
}
