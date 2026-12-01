import { cx } from "./cx";

export interface SkeletonProps {
  width?: string;
  height?: string;
  borderRadius?: string;
  className?: string;
}

/** Shimmering placeholder block while content loads; decorative, so hidden from assistive tech. */
export function Skeleton({
  width = "100%",
  height = "20px",
  borderRadius = "4px",
  className,
}: Readonly<SkeletonProps>) {
  return (
    <div
      className={cx("ui-skeleton", className)}
      style={{ width, height, borderRadius }}
      aria-hidden="true"
    />
  );
}
