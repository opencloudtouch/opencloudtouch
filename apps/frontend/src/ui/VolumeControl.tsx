import type { ChangeEvent, CSSProperties, ReactNode, Ref } from "react";
import { cx } from "./cx";
import { Icon } from "./Icon";
import { IconToggle } from "./IconToggle";
import { PlayerIcon } from "./player-icons";

export interface VolumeControlProps {
  /** accessible name of the slider ("Volume Living room") */
  label: string;
  /** accessible name of the mute button; static, the state is aria-pressed */
  muteLabel: string;
  value: number;
  /** called with the new number; moving the slider while muted also calls onMutedChange(false) */
  onChange: (value: number) => void;
  muted?: boolean;
  onMutedChange?: (muted: boolean) => void;
  min?: number;
  max?: number;
  step?: number;
  /** spoken value of the slider (aria-valuetext), e.g. `(v, muted) => muted ? "Muted, 42 percent" : "42 percent"` */
  valueText: (value: number, muted: boolean) => string;
  /** readout while muted (visible text instead of the number) */
  mutedText?: ReactNode;
  /** standby: shown but not operable (inert, dashed) */
  inert?: boolean;
  /** not operable, e.g. zone member (native disabled) */
  disabled?: boolean;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

/** Mute toggle, native range slider and readout. The root carries data-no-swipe so a carousel never steals the drag. */
export function VolumeControl({
  label,
  muteLabel,
  value,
  onChange,
  muted = false,
  onMutedChange,
  min = 0,
  max = 100,
  step = 1,
  valueText,
  mutedText,
  inert = false,
  disabled = false,
  className,
  ref,
}: Readonly<VolumeControlProps>) {
  const fraction = max > min ? (value - min) / (max - min) : 0;
  const style = {
    "--pct": `calc(11px + (100% - 22px) * ${fraction})`,
  } as CSSProperties;
  const off = inert || disabled;
  const readout = inert ? "–" : muted && mutedText !== undefined ? mutedText : value;

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (muted) onMutedChange?.(false);
    onChange(Number(e.target.value));
  };

  return (
    <div
      ref={ref}
      className={cx("ui-vol", muted && "ui-vol--muted", inert && "ui-vol--inert", className)}
      data-no-swipe=""
      inert={inert}
    >
      <IconToggle
        className="ui-vol-mute"
        aria-label={muteLabel}
        pressed={muted}
        iconOff={PlayerIcon.Volume(22)}
        iconOn={Icon.VolumeX(22)}
        disabled={inert}
        nativeDisabled={disabled}
        onPressedChange={onMutedChange}
      />
      <input
        type="range"
        className="ui-vol-input"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={off}
        aria-label={label}
        aria-valuetext={valueText(value, muted)}
        style={style}
        onChange={handleChange}
      />
      <output className="ui-vol-value" aria-hidden="true">
        {readout}
      </output>
    </div>
  );
}
