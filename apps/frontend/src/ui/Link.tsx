import type { AnchorHTMLAttributes } from "react";
import { Icon } from "../components/Icon";
import { cx } from "./cx";

export interface LinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  /** opens in a new tab with a safe rel and an icon */
  external?: boolean;
  /** text for screen readers on external links, for example "(opens in a new tab)" from i18n */
  externalLabel?: string;
}

export function Link({
  external = false,
  externalLabel,
  className,
  children,
  ...rest
}: Readonly<LinkProps>) {
  if (!external) {
    return (
      <a {...rest} className={cx("ui-link", className)}>
        {children}
      </a>
    );
  }
  return (
    <a {...rest} className={cx("ui-link", className)} target="_blank" rel="noopener noreferrer">
      {children}
      {externalLabel ? (
        <>
          {" "}
          <span className="visually-hidden">({externalLabel})</span>
        </>
      ) : null}
      <span aria-hidden="true">{Icon.ExternalLink(14)}</span>
    </a>
  );
}
