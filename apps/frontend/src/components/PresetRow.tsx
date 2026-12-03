import { useTranslation } from "react-i18next";
import { PresetTile, type PresetState } from "../ui";
import { applyHooks } from "../utils/testHooks";

export interface Preset {
  station_uuid?: string;
  station_name: string;
  station_url?: string;
  station_favicon?: string;
  source?: string; // TUNEIN, INTERNET_RADIO, LOCAL_INTERNET_RADIO, etc.
}

export type PresetRowState = "idle" | "playing" | "paused" | "starting" | "failed";

interface PresetRowProps {
  number: number;
  preset?: Preset | null;
  state: PresetRowState;
  /** Zone member: the large button is announced as unavailable and does nothing. Changing the station stays possible (database only). */
  disabled?: boolean;
  /** Large area: starts, pauses or resumes the preset (a toggle). */
  onToggle: () => void;
  /** Small button (or the whole empty row): opens the station assignment. */
  onChange: () => void;
}

/**
 * One of the six presets (an `li` of a `PresetList`): a toggle with a state line and its own small "change" button.
 * The library tile carries the look; the hooks below keep the established test ids.
 */
export default function PresetRow({
  number,
  preset,
  state,
  disabled = false,
  onToggle,
  onChange,
}: Readonly<PresetRowProps>) {
  const { t } = useTranslation();

  const hooks = (li: HTMLLIElement | null) =>
    applyHooks(li, [
      { attrs: { "data-testid": `preset-${number}` } },
      {
        selector: ".ui-preset-main",
        attrs: { "data-testid": preset ? `preset-play-${number}` : `preset-empty-${number}` },
      },
      { selector: ".ui-preset-edit", attrs: { "data-testid": `preset-change-${number}` } },
    ]);

  if (!preset) {
    return (
      <PresetTile
        ref={hooks}
        number={number}
        state="empty"
        emptyText={`${t("presets.assignPreset")} ${number}`}
        // no promise back: the page owns the starting and failed states
        onSelect={() => onChange()}
      />
    );
  }

  const stateText: Record<PresetRowState, string> = {
    idle: "",
    playing: t("device.prRunning"),
    paused: t("device.prPaused"),
    starting: t("device.prStarting"),
    failed: t("device.prFailed"),
  };
  const shown: PresetState = disabled ? "disabled" : state;

  return (
    <PresetTile
      ref={hooks}
      number={number}
      name={preset.station_name}
      logoSrc={preset.station_favicon}
      state={shown}
      stateText={disabled ? t("device.prLocked", "Controlled by the master") : stateText[state]}
      editLabel={t("device.presetChange", { n: number })}
      // no promise back: the page owns the starting and failed states
      onSelect={() => {
        void onToggle();
      }}
      onEdit={onChange}
    />
  );
}
