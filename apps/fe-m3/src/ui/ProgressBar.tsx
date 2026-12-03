import { useEffect, useId, useState, type ReactNode } from "react";
import { cx } from "./cx";
import { formatClock } from "./wizard-shared";

export type ProgressTone = "default" | "warning" | "success" | "danger";

export interface ProgressBarProps {
  /** 0 to max; ignored when indeterminate */
  value?: number;
  /** upper bound of value (aria-valuemax); default 100 */
  max?: number;
  indeterminate?: boolean;
  /** accessible name; shown above the bar when any of the optional parts below is used */
  label: string;
  /** visible value text on the right of the label (for example "62 %"); with showElapsed it replaces the clock */
  valueLabel?: ReactNode;
  /** spoken value (aria-valuetext) */
  valueText?: string;
  /** line below the bar */
  hint?: ReactNode;
  /** colour of the fill; the state must also be told by valueLabel or hint */
  tone?: ProgressTone;
  /** indeterminate bars: show the elapsed time as m:ss (timestamp based, paused while the page is hidden) */
  showElapsed?: boolean;
  /** show the label above the bar even without the other parts */
  showLabel?: boolean;
  className?: string;
}

function useElapsed(active: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!active) return undefined;
    const t0 = Date.now();
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      setSeconds(Math.floor((Date.now() - t0) / 1000));
    }, 1000);
    return () => clearInterval(id);
  }, [active]);
  return seconds;
}

/**
 * Progress bar. Bare (label only): the plain bar with aria-label, as before.
 * With valueLabel, hint, tone, showElapsed or showLabel: a block with visible label, value and hint (ui-progress).
 */
export function ProgressBar({
  value = 0,
  max = 100,
  indeterminate = false,
  label,
  valueLabel,
  valueText,
  hint,
  tone = "default",
  showElapsed = false,
  showLabel = false,
  className,
}: Readonly<ProgressBarProps>) {
  const labelId = useId();
  const hintId = useId();
  const elapsed = useElapsed(showElapsed && indeterminate);
  const upper = max > 0 ? max : 100;
  const clamped = Math.min(upper, Math.max(0, Math.round(value)));
  const percent = Math.round((clamped / upper) * 100);
  const wrapped =
    showLabel ||
    valueLabel != null ||
    hint != null ||
    tone !== "default" ||
    (showElapsed && indeterminate);
  const shownValue = valueLabel ?? (showElapsed && indeterminate ? formatClock(elapsed) : null);

  const bar = (
    <span
      role="progressbar"
      aria-label={wrapped ? undefined : label}
      aria-labelledby={wrapped ? labelId : undefined}
      aria-describedby={wrapped && hint != null ? hintId : undefined}
      aria-valuemin={0}
      aria-valuemax={upper}
      aria-valuenow={indeterminate ? undefined : clamped}
      aria-valuetext={valueText}
      className={cx(
        "wz-progress",
        indeterminate && "wz-progress--indeterminate",
        !wrapped && className
      )}
    >
      <span
        className="wz-progress-bar"
        style={indeterminate ? undefined : { width: `${percent}%` }}
      />
    </span>
  );
  if (!wrapped) return bar;
  return (
    <div className={cx("ui-progress", tone !== "default" && `ui-progress--${tone}`, className)}>
      <div className="ui-progress-head">
        <span className="ui-progress-label" id={labelId}>
          {label}
        </span>
        {shownValue != null ? <span className="ui-progress-value">{shownValue}</span> : null}
      </div>
      {bar}
      {hint != null ? (
        <p className="ui-progress-hint" id={hintId}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}
