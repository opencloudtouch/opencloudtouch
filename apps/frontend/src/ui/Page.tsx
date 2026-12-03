import type { ReactNode } from "react";
import { cx } from "./cx";

export interface PageHeaderProps {
  /** the one h1 of the page */
  title: ReactNode;
  /** short line below the title */
  sub?: ReactNode;
  /** slot above the title: a BackLink */
  backLink?: ReactNode;
  /** slot at the end: buttons (wrap, full width on phones) */
  actions?: ReactNode;
  /** id of the h1, e.g. for aria-labelledby */
  titleId?: string;
  className?: string;
}

/** Title row of a page: optional back link, h1, subtitle and an actions slot. */
export function PageHeader({
  title,
  sub,
  backLink,
  actions,
  titleId,
  className,
}: Readonly<PageHeaderProps>) {
  return (
    <header className={cx("ui-page-header", className)}>
      <div className="ui-page-header-main">
        {backLink}
        <h1 className="ui-page-title" id={titleId}>
          {title}
        </h1>
        {sub ? <p className="ui-page-sub">{sub}</p> : null}
      </div>
      {actions ? <div className="ui-page-actions">{actions}</div> : null}
    </header>
  );
}

export interface PageProps extends Partial<PageHeaderProps> {
  /** 640px wide: forms, wizard, detail pages */
  narrow?: boolean;
  /** element of the container: main (default, the focus target after a page change) or div when nested */
  as?: "main" | "div";
  /** id of the container; the skip link targets #main-content */
  id?: string;
  children?: ReactNode;
}

/** Page container with consistent padding, max width and 24px section gap. Renders the PageHeader when `title` is given. */
export function Page({
  narrow = false,
  as = "main",
  id = "main-content",
  title,
  sub,
  backLink,
  actions,
  titleId,
  className,
  children,
}: Readonly<PageProps>) {
  const Tag = as;
  return (
    <Tag
      className={cx("ui-page", narrow && "ui-page--narrow", className)}
      id={id}
      tabIndex={as === "main" ? -1 : undefined}
    >
      {title ? (
        <PageHeader
          title={title}
          sub={sub}
          backLink={backLink}
          actions={actions}
          titleId={titleId}
        />
      ) : null}
      {children}
    </Tag>
  );
}
