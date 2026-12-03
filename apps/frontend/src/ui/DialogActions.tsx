import { cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { Icon } from "./Icon";
import { cx } from "./cx";

export interface DialogHeaderProps {
  /** id of the title element: pass the same value as Modal `labelledBy` */
  titleId: string;
  title: ReactNode;
  /** icon tile before the title (e.g. a warning icon for a destructive confirm) */
  icon?: ReactNode;
  /** red icon tile */
  danger?: boolean;
  /** hairline between header and scroll area */
  divided?: boolean;
  /** shows the close button; closeLabel is its accessible name */
  onClose?: () => void;
  closeLabel?: string;
  /** an action is running: the close button is disabled */
  busy?: boolean;
  className?: string;
}

/** Dialog header: optional icon tile, the title (h2.dlg-title) and a close button. */
export function DialogHeader({
  titleId,
  title,
  icon,
  danger = false,
  divided = false,
  onClose,
  closeLabel,
  busy = false,
  className,
}: Readonly<DialogHeaderProps>) {
  const heading = (
    <h2 className="dlg-title" id={titleId}>
      {title}
    </h2>
  );
  return (
    <div className={cx("dlg-head", divided && "dlg-head--divided", className)}>
      {icon ? (
        <div className="dlg-head-main">
          <span className={cx("dlg-icon", danger && "dlg-icon--danger")} aria-hidden="true">
            {icon}
          </span>
          {heading}
        </div>
      ) : (
        heading
      )}
      {onClose ? (
        <button
          type="button"
          className="btn btn-ghost btn-icon dlg-close"
          aria-label={closeLabel}
          disabled={busy}
          onClick={onClose}
        >
          {Icon.X(20)}
        </button>
      ) : null}
    </div>
  );
}

export interface DialogActionsProps {
  /** tertiary or destructive action at the start edge (gets class dlg-actions-start); makes the footer a split footer */
  start?: ReactElement;
  /** the Cancel button */
  cancel?: ReactElement;
  /** the main action (a Button): marked busy while `busy` is set */
  primary?: ReactElement;
  /** free content instead of cancel and primary */
  children?: ReactNode;
  /** hairline between the scroll area and the footer */
  divided?: boolean;
  /** one column, primary on top and full width at <= 480px (default true) */
  stack?: boolean;
  /** an action is running: primary is busy, cancel and start are disabled */
  busy?: boolean;
  className?: string;
}

function withProps(el: ReactElement | undefined, props: Record<string, unknown>) {
  return el && isValidElement(el) ? cloneElement(el, props) : el;
}

/**
 * Dialog footer. DOM order = visual order from 481px: [start] [cancel] [primary].
 * While busy the primary button gets `busy` (aria-busy, clicks ignored, stays focusable) and Cancel is disabled.
 */
export function DialogActions({
  start,
  cancel,
  primary,
  children,
  divided = false,
  stack = true,
  busy = false,
  className,
}: Readonly<DialogActionsProps>) {
  const startProps: Record<string, unknown> = {
    className: cx(
      (start?.props as { className?: string } | undefined)?.className,
      "dlg-actions-start"
    ),
  };
  const lock: Record<string, unknown> = busy ? { disabled: true } : {};
  return (
    <div
      className={cx(
        "dlg-actions",
        divided && "dlg-actions--divided",
        start && "dlg-actions--split",
        stack && "dlg-actions--stack",
        className
      )}
    >
      {withProps(start, { ...startProps, ...lock })}
      {withProps(cancel, lock)}
      {/* a component (Button) takes `busy` and reserves the spinner slot even while idle; a plain DOM element would not know the prop */}
      {withProps(primary, typeof primary?.type === "string" ? {} : { busy })}
      {children}
    </div>
  );
}
