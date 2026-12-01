import { cx } from "./cx";

export interface SpinnerProps {
  /** sm = inline in a button, md = next to a text, lg = centred loading area */
  size?: "sm" | "md" | "lg";
  /** accessible name; without it the spinner is decoration (hide it from assistive tech) */
  label?: string;
  className?: string;
}

const CLASS = { sm: "spinner-small", md: "wz-spinner", lg: "spinner" } as const;

export function Spinner({ size = "md", label, className }: Readonly<SpinnerProps>) {
  if (label) {
    return <span role="status" aria-label={label} className={cx(CLASS[size], className)} />;
  }
  return <span aria-hidden="true" className={cx(CLASS[size], className)} />;
}
