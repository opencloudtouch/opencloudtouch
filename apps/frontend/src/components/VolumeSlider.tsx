import { useTranslation } from "react-i18next";
import { VolumeControl } from "../ui";

interface VolumeSliderProps {
  volume: number;
  onVolumeChange: (volume: number) => void;
  muted: boolean;
  onMuteToggle: () => void;
}

/**
 * Mute button, slider and readout of one device (library `VolumeControl`: native range input, so keyboard,
 * touch and screen readers work as for every range). Sending the volume is throttled by `useVolume`.
 */
export default function VolumeSlider({
  volume,
  onVolumeChange,
  muted,
  onMuteToggle,
}: Readonly<VolumeSliderProps>) {
  const { t } = useTranslation();
  return (
    <VolumeControl
      label={t("a11y.volume")}
      muteLabel={t("player.muteOff")}
      value={volume}
      onChange={onVolumeChange}
      muted={muted}
      onMutedChange={onMuteToggle}
      valueText={(value, isMuted) =>
        isMuted
          ? t("player.volumeMutedText", "Muted, volume {{value}}", { value })
          : t("player.volumeText", "{{value}} percent", { value })
      }
      mutedText="–"
    />
  );
}
