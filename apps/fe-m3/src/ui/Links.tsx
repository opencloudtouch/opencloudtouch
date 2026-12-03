import {
  Children,
  cloneElement,
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  type ElementType,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";
import { Icon } from "./Icon";
import { Spinner } from "./Spinner";
import { cx } from "./cx";

/**
 * Anchor attributes plus `as` and `linkProps`: render with a router link so navigation stays client side,
 * e.g. `as={RouterLink} linkProps={{ to: "/devices" }}`.
 */
export type LinkLikeProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  as?: ElementType;
  /** extra props for the element given in `as` (e.g. `to`) */
  linkProps?: Record<string, unknown>;
  ref?: Ref<HTMLAnchorElement>;
};

/* ---------------------------------------------------------------- LinkRow */

export type LinkRowProps = Omit<LinkLikeProps, "title" | "children"> & {
  /** content of the 44px source tile (icon or image) */
  icon?: ReactNode;
  title: ReactNode;
  /** second line */
  text?: ReactNode;
  /** opens in a new tab: safe rel, external icon instead of the chevron */
  external?: boolean;
  /** screen reader text for external rows, for example "opens in a new tab" from i18n (rendered in parentheses) */
  externalLabel?: string;
  /** an action behind the row is running: spinner in the end slot, clicks are ignored */
  busy?: boolean;
  /** not available: aria-disabled, out of the tab order, clicks are ignored */
  disabled?: boolean;
};

/** A whole row as ONE link (one tab stop, one name) in card form, with source tile, two lines and an end icon. */
export function LinkRow({
  as: Tag = "a",
  linkProps,
  icon,
  title,
  text,
  external = false,
  externalLabel,
  busy = false,
  disabled = false,
  className,
  onClick,
  tabIndex,
  ...rest
}: Readonly<LinkRowProps>) {
  const external_ = external ? { target: "_blank", rel: "noopener noreferrer" } : {};
  return (
    <Tag
      {...external_}
      {...rest}
      {...linkProps}
      className={cx("ui-linkrow", external && "ui-linkrow--external", className)}
      aria-busy={busy ? true : undefined}
      aria-disabled={disabled ? true : undefined}
      tabIndex={disabled ? -1 : tabIndex}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        if (busy || disabled) {
          e.preventDefault();
          return;
        }
        onClick?.(e);
      }}
    >
      {icon ? (
        <span className="ui-source" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <span className="ui-linkrow-body">
        <span className="ui-linkrow-title">
          {title}
          {external && externalLabel ? (
            <>
              {" "}
              <span className="visually-hidden">({externalLabel})</span>
            </>
          ) : null}
        </span>
        {text ? <span className="ui-linkrow-text">{text}</span> : null}
      </span>
      <span className="ui-linkrow-end">
        {external
          ? Icon.ExternalLink(18)
          : cloneElement(Icon.ChevronDown(18) as ReactElement<{ className?: string }>, {
              className: "ui-linkrow-chevron",
            })}
        <Spinner size="sm" />
      </span>
    </Tag>
  );
}

/** Grid list of LinkRows: wraps every child in an li. */
export function LinkRowList({
  children,
  className,
}: Readonly<{ children: ReactNode; className?: string }>) {
  return (
    <ul className={cx("ui-linkrow-list", className)}>
      {Children.toArray(children).map((child, i) => (
        <li key={i}>{child}</li>
      ))}
    </ul>
  );
}

/* ----------------------------------------------------------- ExternalLink */

export interface ExternalLinkProps extends Omit<
  AnchorHTMLAttributes<HTMLAnchorElement>,
  "target" | "rel"
> {
  /** screen reader text, for example "opens in a new tab" from i18n (rendered in parentheses) */
  externalLabel: string;
  /** use inside a sentence: stays inline, no 44px target */
  inline?: boolean;
  ref?: Ref<HTMLAnchorElement>;
}

/** Link that opens in a new tab (safe rel), announces that, and shows a decorative icon. */
export function ExternalLink({
  externalLabel,
  inline = false,
  className,
  children,
  ...rest
}: Readonly<ExternalLinkProps>) {
  return (
    <a
      {...rest}
      className={cx("ui-link", "ui-extlink", inline && "ui-extlink--inline", className)}
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
      <>
        {" "}
        <span className="visually-hidden">({externalLabel})</span>
      </>
      {Icon.ExternalLink(14)}
    </a>
  );
}

/* --------------------------------------------------------------- BackLink */

export type BackLinkProps = Omit<LinkLikeProps, "children"> & {
  /** names the target: "Back to Info", never only "Info" */
  children: ReactNode;
};

/** Link back to the overview page: arrow plus a text that names the target. */
export function BackLink({
  as: Tag = "a",
  linkProps,
  className,
  children,
  ...rest
}: Readonly<BackLinkProps>) {
  return (
    <Tag {...rest} {...linkProps} className={cx("ui-backlink", className)}>
      {Icon.ChevronDown(18)}
      {children}
    </Tag>
  );
}

/* ------------------------------------------------------------- LinkButton */

export interface LinkButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** use inside a sentence: stays inline */
  inline?: boolean;
  /**
   * Busy state: aria-busy, spinner after the text without shifting the layout, clicks ignored, stays focusable.
   * Pass a boolean (also false) on a button that can become busy.
   */
  busy?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

/** Looks like a link, acts like a button (type="button"). Replaces .inline-link-button. */
export function LinkButton({
  inline = false,
  busy,
  type = "button",
  className,
  onClick,
  children,
  ...rest
}: Readonly<LinkButtonProps>) {
  const isBusy = busy === true;
  return (
    <button
      {...rest}
      type={type}
      className={cx("ui-linkbtn", inline && "ui-linkbtn--inline", className)}
      aria-busy={isBusy ? true : undefined}
      onClick={(e) => {
        if (isBusy) {
          e.preventDefault();
          return;
        }
        onClick?.(e);
      }}
    >
      {children}
      {busy !== undefined ? <Spinner size="sm" /> : null}
    </button>
  );
}
