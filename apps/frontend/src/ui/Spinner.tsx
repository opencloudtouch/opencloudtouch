import { cx } from "./cx";

export interface SpinnerProps {
  /** sm = inline in a button (16px), md = next to a text (24px), lg = centred loading area (40px) */
  size?: "sm" | "md" | "lg";
  /** accessible name; without it the spinner is decoration (hide it from assistive tech) */
  label?: string;
  /** take the colour of the surrounding text instead of the primary colour */
  current?: boolean;
  className?: string;
}

const SIZE_CLASS = { sm: "ui-spinner--sm", md: undefined, lg: "ui-spinner--lg" } as const;

/** The one spinner (.ui-spinner). Decorative next to a text or inside a busy control, stand-alone with a label. */
export function Spinner({
  size = "md",
  label,
  current = false,
  className,
}: Readonly<SpinnerProps>) {
  const classes = cx("ui-spinner", SIZE_CLASS[size], current && "ui-spinner--current", className);
  if (label) {
    return <span role="status" aria-label={label} className={classes} />;
  }
  return <span aria-hidden="true" className={classes} />;
}
