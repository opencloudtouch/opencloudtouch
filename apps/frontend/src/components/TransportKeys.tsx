import { useTranslation } from "react-i18next";
import { TransportBar, TransportKey as Key } from "../ui";

export type TransportKey = "PREV_TRACK" | "PLAY_PAUSE" | "NEXT_TRACK";

interface TransportKeysProps {
  playing: boolean;
  /** Previous/next only exist for sources that know tracks (Bluetooth, AirPlay, streaming). */
  showSkip: boolean;
  /** AUX: the playback is controlled on the connected device. */
  noControl: boolean;
  /** Standby, zone member or a source switch in progress: the keys stay in place but do nothing. */
  disabled: boolean;
  busyKey: TransportKey | null;
  onKey: (key: TransportKey) => void;
}

/** Previous / Play-Pause / Next below the now-playing block. The row keeps its height for every source. */
export default function TransportKeys({
  playing,
  showSkip,
  noControl,
  disabled,
  busyKey,
  onKey,
}: Readonly<TransportKeysProps>) {
  const { t } = useTranslation();
  const keyProps = (id: TransportKey) => ({
    disabled,
    busy: busyKey === id,
    onClick: () => {
      if (busyKey === null) onKey(id);
    },
    "data-test": `dv-${id}`,
  });

  return (
    <div data-test="dv-keys">
      <TransportBar
        label={t("player.playbackTitle")}
        state={playing ? "playing" : "paused"}
        noControl={noControl ? t("device.noControl") : undefined}
      >
        {showSkip && <Key kind="prev" label={t("player.prevTrack")} {...keyProps("PREV_TRACK")} />}
        <Key
          kind="play"
          playing={playing}
          label={playing ? t("player.pause") : t("player.play")}
          {...keyProps("PLAY_PAUSE")}
        />
        {showSkip && <Key kind="next" label={t("player.nextTrack")} {...keyProps("NEXT_TRACK")} />}
      </TransportBar>
    </div>
  );
}
