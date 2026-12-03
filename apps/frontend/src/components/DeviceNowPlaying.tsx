/**
 * Compact Now-Playing line for device cards (library `NowPlaying compact`).
 * One row: artwork, or a decorative source icon when there is none (or it fails to load), title and artist, ellipsized.
 */
import type { ReactNode } from "react";
import type { NowPlayingState } from "../api/devices";
import { Icon, NowPlaying } from "../ui";

interface DeviceNowPlayingProps {
  readonly nowPlaying: NowPlayingState | null;
  readonly loading?: boolean;
}

const SOURCE_ICONS: Record<string, () => ReactNode> = {
  TUNEIN: () => Icon.Radio(18),
  INTERNET_RADIO: () => Icon.Radio(18),
  LOCAL_INTERNET_RADIO: () => Icon.Radio(18),
  BLUETOOTH: () => Icon.Bluetooth(18),
  AUX: () => Icon.Headphones(18),
};

/** The row keeps its height when nothing plays: the card must not grow when the data arrives. */
const PLACEHOLDER = <div className="dnp dnp--empty" aria-hidden="true" />;

export function DeviceNowPlaying({ nowPlaying, loading }: DeviceNowPlayingProps) {
  // Only show if actually playing
  if (loading || nowPlaying?.state !== "PLAY_STATE") {
    return PLACEHOLDER;
  }

  const title = nowPlaying.track || nowPlaying.station_name;
  const subtitle = nowPlaying.artist;

  // No info available
  if (!title && !subtitle) {
    return PLACEHOLDER;
  }

  const sourceIcon = SOURCE_ICONS[nowPlaying.source ?? ""];
  const art = nowPlaying.artwork_url
    ? { src: nowPlaying.artwork_url, name: title || undefined }
    : sourceIcon
      ? { icon: sourceIcon() }
      : undefined;

  return (
    <div className="dnp">
      <NowPlaying
        compact
        state="playing"
        art={art}
        title={title || undefined}
        artist={subtitle || undefined}
      />
    </div>
  );
}
