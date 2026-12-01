import { cx } from "./cx";

export interface ProgressBarProps {
  /** 0 to 100; ignored when indeterminate */
  value?: number;
  indeterminate?: boolean;
  /** accessible name */
  label: string;
  className?: string;
}

export function ProgressBar({
  value = 0,
  indeterminate = false,
  label,
  className,
}: Readonly<ProgressBarProps>) {
  const clamped = Math.min(100, Math.max(0, Math.round(value)));
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : clamped}
      className={cx("wz-progress", indeterminate && "wz-progress--indeterminate", className)}
    >
      <span
        className="wz-progress-bar"
        style={indeterminate ? undefined : { width: `${clamped}%` }}
      />
    </span>
  );
}
