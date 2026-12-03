import type { HTMLAttributes, ReactNode, Ref } from "react";
import { cx } from "./cx";

export interface KeyValueItem {
  /** stable key; defaults to the index */
  id?: string;
  term: ReactNode;
  description: ReactNode;
  /** render the value as a scrollable, focusable code box (long paths and URLs) */
  code?: boolean;
}

export interface KeyValueListProps extends HTMLAttributes<HTMLDListElement> {
  items: KeyValueItem[];
  ref?: Ref<HTMLDListElement>;
}

/** Description list of key-value rows (ui-kv). Stacks below 481 px. Reusable on its own and inside ResultCard. */
export function KeyValueList({ items, className, ...rest }: Readonly<KeyValueListProps>) {
  return (
    <dl {...rest} className={cx("ui-kv", className)}>
      {items.map((item, i) => (
        <div className="ui-kv-row" key={item.id ?? i}>
          <dt>{item.term}</dt>
          <dd>
            {item.code ? (
              <code className="ui-kv-code" tabIndex={0}>
                {item.description}
              </code>
            ) : (
              item.description
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
