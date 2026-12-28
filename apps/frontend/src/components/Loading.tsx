import type { ReactNode } from "react";

/**
 * The loading state of a data view: one spinner and a line of text, announced politely.
 * "page" is the centred card for a whole page (counterpart of LoadError), "line" a single line
 * inside a card, a list or a dialog.
 */
export default function Loading({
  label,
  variant = "line",
  children,
}: Readonly<{
  label: string;
  variant?: "page" | "line";
  /** Further lines or a button under the label (only used by "page") */
  children?: ReactNode;
}>) {
  if (variant === "page") {
    return (
      <output className="ui-state">
        <span className="spinner" aria-hidden="true" />
        <p>{label}</p>
        {children}
      </output>
    );
  }
  return (
    <output className="ui-loading">
      <span className="wz-spinner" aria-hidden="true" />
      <span>{label}</span>
    </output>
  );
}
