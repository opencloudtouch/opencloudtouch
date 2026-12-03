import type { CSSProperties, HTMLAttributes, ReactNode } from "react";
import { cx } from "./cx";

type Gap = "xs" | "sm" | "12" | "md" | "20" | "lg" | "xl" | "2xl";

export interface StackProps extends HTMLAttributes<HTMLDivElement> {
  direction?: "column" | "row";
  /** spacing token: xs 4, sm 8, 12, md 16, 20, lg 24, xl 32, 2xl 48 */
  gap?: Gap;
  wrap?: boolean;
  align?: CSSProperties["alignItems"];
  justify?: CSSProperties["justifyContent"];
  children?: ReactNode;
}

/** Flex layout with a token gap, instead of a one-off class per page. */
export function Stack({
  direction = "column",
  gap = "md",
  wrap = false,
  align,
  justify,
  style,
  children,
  ...rest
}: Readonly<StackProps>) {
  return (
    <div
      {...rest}
      style={{
        display: "flex",
        flexDirection: direction,
        flexWrap: wrap ? "wrap" : undefined,
        gap: `var(--space-${gap})`,
        alignItems: align,
        justifyContent: justify,
        minWidth: 0,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

export function Divider({ className }: Readonly<{ className?: string }>) {
  return <hr className={cx("ui-divider", className)} />;
}

/** Text for screen readers only. */
export function VisuallyHidden({ children }: Readonly<{ children: ReactNode }>) {
  return <span className="visually-hidden">{children}</span>;
}

export function Code({
  children,
  className,
}: Readonly<{ children: ReactNode; className?: string }>) {
  return <code className={cx("ui-code", className)}>{children}</code>;
}
