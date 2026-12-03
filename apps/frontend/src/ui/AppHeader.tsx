import type { ElementType, MouseEvent, ReactNode } from "react";
import { cx } from "./cx";
import type { LinkLikeProps } from "./Links";

/* -------------------------------------------------------------- SkipLink */

export interface SkipLinkProps {
  /** the visible text, e.g. "Skip to content" from i18n */
  children: ReactNode;
  /** id of the main region (default main-content) */
  targetId?: string;
  className?: string;
}

/** First focusable element of the page: jumps over the header to the main region and focuses it. */
export function SkipLink({
  children,
  targetId = "main-content",
  className,
}: Readonly<SkipLinkProps>) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    const target = document.getElementById(targetId);
    if (!target) return; // fall back to the native jump
    e.preventDefault();
    if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    target.focus();
    target.scrollIntoView?.({ block: "start" });
  };
  return (
    <a className={cx("ui-skip", className)} href={`#${targetId}`} onClick={onClick}>
      {children}
    </a>
  );
}

/* ------------------------------------------------------------------- Nav */

export interface NavItem {
  key: string;
  label: ReactNode;
  /** icon above (below 769px, or always) or beside the label */
  icon?: ReactNode;
  href?: string;
  /** the page the user is on: aria-current="page" */
  current?: boolean;
  /** render with another element, e.g. a router link; pass its props (`to`) in linkProps */
  as?: ElementType;
  linkProps?: Record<string, unknown>;
}

export interface NavProps {
  /** accessible name of the navigation landmark */
  label: string;
  items: NavItem[];
  /** icon beside the label from 769px (default: icon above) */
  inline?: boolean;
  /** called when a destination is activated (before the browser navigates) */
  onNavigate?: (key: string, event: MouseEvent<HTMLElement>) => void;
  className?: string;
}

/** Main navigation. On phones (<= 600px) the same markup becomes the bottom bar (CSS only). */
export function Nav({ label, items, inline = false, onNavigate, className }: Readonly<NavProps>) {
  return (
    <nav className={cx("ui-nav", inline && "ui-nav--inline", className)} aria-label={label}>
      <ul className="ui-nav-list">
        {items.map(({ key, label: text, icon, href, current, as: Tag = "a", linkProps }) => (
          <li key={key}>
            <Tag
              {...linkProps}
              className="ui-nav-link"
              href={href}
              aria-current={current ? "page" : undefined}
              onClick={(e: MouseEvent<HTMLElement>) => onNavigate?.(key, e)}
            >
              {icon ? (
                <span className="ui-nav-icon" aria-hidden="true">
                  {icon}
                </span>
              ) : null}
              <span className="ui-nav-label">{text}</span>
            </Tag>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/* ------------------------------------------------------------- AppHeader */

export type AppHeaderBrandProps = Omit<LinkLikeProps, "children"> & {
  /** logo tile content (decorative) */
  mark?: ReactNode;
  /** product name (hidden visually between 601 and 768px, still the link name) */
  name: ReactNode;
};

/** Logo link of the header. */
export function AppHeaderBrand({
  as: Tag = "a",
  linkProps,
  mark,
  name,
  className,
  ...rest
}: Readonly<AppHeaderBrandProps>) {
  return (
    <Tag {...rest} {...linkProps} className={cx("ui-appheader-brand", className)}>
      {mark ? (
        <span className="ui-appheader-mark" aria-hidden="true">
          {mark}
        </span>
      ) : null}
      <span className="ui-appheader-name">{name}</span>
    </Tag>
  );
}

export interface AppHeaderProps {
  /** usually an AppHeaderBrand */
  brand: ReactNode;
  /** usually a Nav; omit on pages without navigation (welcome) */
  nav?: ReactNode;
  /** end slot: language menu, actions */
  end?: ReactNode;
  /** 56px high */
  compact?: boolean;
  sticky?: boolean;
  className?: string;
}

/** Page header: brand, main navigation and an end slot. */
export function AppHeader({
  brand,
  nav,
  end,
  compact = false,
  sticky = false,
  className,
}: Readonly<AppHeaderProps>) {
  return (
    <header
      className={cx(
        "ui-appheader",
        compact && "ui-appheader--compact",
        sticky && "ui-appheader--sticky",
        className
      )}
    >
      <div className="ui-appheader-inner">
        {brand}
        {nav}
        {end ? <div className="ui-appheader-end">{end}</div> : null}
      </div>
    </header>
  );
}
