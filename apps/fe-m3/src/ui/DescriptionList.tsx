import type { ReactNode } from "react";
import { cx } from "./cx";

export interface DescriptionItem {
  /** the term (dt) */
  label: ReactNode;
  /** the value (dd); null, undefined or "" means "nothing known" and shows a dash plus the hidden emptyLabel */
  value?: ReactNode;
  /** monospace value (IP, MAC, IDs, paths) */
  mono?: boolean;
  /** stable key when labels repeat */
  id?: string;
}

export interface DescriptionListProps {
  items: DescriptionItem[];
  /** screen reader text for rows without a value, e.g. "not available" from i18n (required if a row can be empty) */
  emptyLabel?: string;
  /** tighter rows */
  compact?: boolean;
  /** no row dividers */
  plain?: boolean;
  className?: string;
}

/** Key and value pairs on a real description list (dl, dt, dd). Two columns from 601px, stacked below. */
export function DescriptionList({
  items,
  emptyLabel,
  compact = false,
  plain = false,
  className,
}: Readonly<DescriptionListProps>) {
  return (
    <dl className={cx("ui-dl", compact && "ui-dl--compact", plain && "ui-dl--plain", className)}>
      {items.map((item, i) => {
        const empty = item.value === null || item.value === undefined || item.value === "";
        return (
          <div className="ui-dl-row" key={item.id ?? i}>
            <dt className="ui-dl-key">{item.label}</dt>
            <dd
              className={cx(
                "ui-dl-value",
                item.mono && "ui-dl-value--mono",
                empty && "ui-dl-value--empty"
              )}
            >
              {empty ? (
                <>
                  <span aria-hidden="true">—</span>
                  {emptyLabel ? <span className="visually-hidden">{emptyLabel}</span> : null}
                </>
              ) : (
                item.value
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
