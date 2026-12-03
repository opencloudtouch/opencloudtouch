import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Icon, SegmentedControl, type SegmentedOption } from "../ui";
import { applyHooks } from "../utils/testHooks";

export type DeviceSource = "presets" | "bluetooth" | "aux";

const SOURCES: { id: DeviceSource; labelKey: string; icon: () => ReactNode }[] = [
  { id: "presets", labelKey: "device.src.presets", icon: () => Icon.Radio(18) },
  { id: "bluetooth", labelKey: "player.source.bluetooth", icon: () => Icon.Bluetooth(18) },
  { id: "aux", labelKey: "player.source.aux", icon: () => Icon.Headphones(18) },
];

interface SourceSwitchProps {
  /** The source the device plays now; null when it plays something that cannot be chosen here (Spotify, AirPlay, ...). */
  current: DeviceSource | null;
  /** The source a switch is running for. */
  switching: DeviceSource | null;
  /** The source whose last switch failed: its key is marked, choosing it again tries again. */
  failed?: DeviceSource | null;
  /** Standby, zone member or a switch in progress: the options stay in place but do nothing. */
  disabled: boolean;
  /** why the options are locked (zone member hint); shown in the status line when a locked option has focus */
  reason?: ReactNode;
  onSelect: (source: DeviceSource) => void;
}

/**
 * Source choice of a device: Presets, Bluetooth, AUX as a labelled radio group (library `SegmentedControl`).
 * Arrow keys only move the focus (a switch takes time); Space or Enter chooses.
 */
export default function SourceSwitch({
  current,
  switching,
  failed = null,
  disabled,
  reason,
  onSelect,
}: Readonly<SourceSwitchProps>) {
  const { t } = useTranslation();
  const options: SegmentedOption[] = SOURCES.map((source) => {
    const label = t(source.labelKey);
    return {
      value: source.id,
      label,
      icon: source.icon(),
      // busy and failed are driven from outside: the page owns the switch
      busy: switching === source.id,
      failed: failed === source.id && switching !== source.id,
      busyText: t("device.sourceSwitching", { source: label }),
      failedText: t("device.sourceFailedKey", { source: label }),
    };
  });

  return (
    <div
      className="dv-source"
      data-testid="source-switch"
      // test ids of the established specs: the library renders the options itself
      ref={(el) =>
        applyHooks(
          el,
          SOURCES.map((source, nth) => ({
            selector: "[role=radio]",
            nth,
            attrs: { "data-testid": `source-${source.id}` },
          }))
        )
      }
    >
      <SegmentedControl
        label={t("device.sourceChoose")}
        variant="labels"
        activation="manual"
        options={options.map((o) => ({ ...o, disabled, reason }))}
        value={current}
        onChange={(value) => {
          if (!disabled && value !== current) onSelect(value as DeviceSource);
        }}
      />
    </div>
  );
}
