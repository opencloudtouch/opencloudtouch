import { useId } from "react";
import { cx } from "./cx";

export interface SliderProps {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  /** called with a number, not an event */
  onChange: (value: number) => void;
  disabled?: boolean;
  className?: string;
}

/** Labelled range input with a visible value. The slider itself is the native control, so keyboard and touch work. */
export function Slider({
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  onChange,
  disabled,
  className,
}: Readonly<SliderProps>) {
  const id = useId();
  return (
    <div className={cx("ui-slider", className)}>
      <div className="ui-slider-head">
        <label htmlFor={id}>{label}</label>
        <span className="ui-slider-value" aria-hidden="true">
          {value}
        </span>
      </div>
      <input
        id={id}
        className="ui-slider-input"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}
