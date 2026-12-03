import { useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { Button } from "./Button";
import { Icon } from "./Icon";
import { Spinner } from "./Spinner";
import { cx } from "./cx";

export interface ResultItem {
  key: string;
  title: ReactNode;
  /** one line below the title (ellipsis) */
  sub?: ReactNode;
  /** 44px tile: image, initials or icon (decorative) */
  avatar?: ReactNode;
  /** at the end, e.g. a Badge ("Playing"): state in text, not colour alone */
  meta?: ReactNode;
  /** renders the row as a link */
  href?: string;
  /** selected or now playing: aria-current="true" */
  current?: boolean;
  /** the row's action is running: spinner in the chevron slot, clicks are ignored */
  busy?: boolean;
  /** not available: aria-disabled, clicks are ignored (stays focusable) */
  disabled?: boolean;
  onSelect?: () => void;
}

export interface ResultListProps {
  /** accessible name of the list */
  label: string;
  items: ResultItem[];
  /** skeleton rows instead of items (aria-busy) */
  loading?: boolean;
  /** screen reader text while loading, e.g. "Stations are loading ..." (required when `loading` is used) */
  loadingLabel?: string;
  skeletonCount?: number;
  /** adds the load-more row; loadMoreLabel is the button text */
  onLoadMore?: () => void;
  loadMoreLabel?: string;
  /** more rows are being fetched: the button is busy */
  loadingMore?: boolean;
  /** text of a polite live region, e.g. "6 of 14 stations shown" (new rows are announced, focus stays) */
  status?: string;
  className?: string;
}

function SkeletonRow({ index }: Readonly<{ index: number }>) {
  return (
    <li aria-hidden="true">
      <div className="ui-hit ui-hit--skeleton">
        <span className="ui-hit-avatar">
          <span
            className="ui-skeleton"
            style={{ width: 44, height: 44, borderRadius: "var(--border-radius-sm)" }}
          />
        </span>
        <span className="ui-hit-main">
          <span
            className="ui-skeleton ui-hit-bar"
            style={{ width: `${55 + ((index * 17) % 30)}%` }}
          />
          <span
            className="ui-skeleton ui-hit-bar"
            style={{ width: `${30 + ((index * 11) % 25)}%` }}
          />
        </span>
      </div>
    </li>
  );
}

/** List of tappable rows with roving tabindex (one tab stop; arrows, Home and End move), skeleton rows and a load-more row. */
export function ResultList({
  label,
  items,
  loading = false,
  loadingLabel,
  skeletonCount = 5,
  onLoadMore,
  loadMoreLabel,
  loadingMore = false,
  status,
  className,
}: Readonly<ResultListProps>) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const rowElsRef = useRef(new Map<string, HTMLElement>());

  const keys = items.map((i) => i.key);
  const active =
    activeKey !== null && keys.includes(activeKey)
      ? activeKey
      : (items.find((i) => i.current)?.key ?? keys[0] ?? null);

  const move = (key: string | undefined) => {
    if (!key) return;
    setActiveKey(key);
    rowElsRef.current.get(key)?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>, key: string) => {
    const i = keys.indexOf(key);
    let next: string | undefined;
    if (e.key === "ArrowDown") next = keys[Math.min(keys.length - 1, i + 1)];
    else if (e.key === "ArrowUp") next = keys[Math.max(0, i - 1)];
    else if (e.key === "Home") next = keys[0];
    else if (e.key === "End") next = keys[keys.length - 1];
    else return;
    e.preventDefault();
    move(next);
  };

  if (loading) {
    return (
      <ul className={cx("ui-hits", className)} aria-busy="true" aria-label={label}>
        {loadingLabel ? (
          <li className="visually-hidden" role="status">
            {loadingLabel}
          </li>
        ) : null}
        {Array.from({ length: skeletonCount }, (_, i) => (
          <SkeletonRow key={i} index={i} />
        ))}
      </ul>
    );
  }

  return (
    <>
      <ul className={cx("ui-hits", className)} aria-label={label}>
        {items.map((item) => {
          const inactive = Boolean(item.busy || item.disabled);
          const Tag = item.href ? "a" : "button";
          return (
            <li key={item.key}>
              <Tag
                ref={(el: HTMLElement | null) => {
                  if (el) rowElsRef.current.set(item.key, el);
                  else rowElsRef.current.delete(item.key);
                }}
                {...(item.href ? { href: item.href } : { type: "button" as const })}
                className="ui-hit"
                tabIndex={item.key === active ? 0 : -1}
                aria-current={item.current ? "true" : undefined}
                aria-busy={item.busy ? true : undefined}
                aria-disabled={item.disabled ? true : undefined}
                onFocus={() => setActiveKey(item.key)}
                onKeyDown={(e: KeyboardEvent<HTMLElement>) => onKeyDown(e, item.key)}
                onClick={(e: MouseEvent<HTMLElement>) => {
                  if (inactive) {
                    e.preventDefault();
                    return;
                  }
                  item.onSelect?.();
                }}
              >
                {item.avatar ? (
                  <span className="ui-hit-avatar" aria-hidden="true">
                    {item.avatar}
                  </span>
                ) : null}
                <span className="ui-hit-main">
                  <span className="ui-hit-title">{item.title}</span>
                  {item.sub ? <span className="ui-hit-sub">{item.sub}</span> : null}
                </span>
                {item.meta ? <span className="ui-hit-meta">{item.meta}</span> : null}
                <span className="ui-hit-chevron" aria-hidden="true">
                  {Icon.ChevronDown(18)}
                  <Spinner size="sm" />
                </span>
              </Tag>
            </li>
          );
        })}
        {onLoadMore ? (
          <li className="ui-hits-more">
            <Button variant="secondary" busy={loadingMore} onClick={onLoadMore}>
              {loadMoreLabel}
            </Button>
          </li>
        ) : null}
      </ul>
      <p className="visually-hidden" role="status">
        {status}
      </p>
    </>
  );
}
