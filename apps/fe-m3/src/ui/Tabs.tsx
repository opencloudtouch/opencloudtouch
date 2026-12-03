import { useId, type KeyboardEvent, type ReactNode } from "react";
import { cx } from "./cx";

export interface TabItem {
  id: string;
  label: ReactNode;
  panel: ReactNode;
}

export interface TabsProps {
  /** accessible name of the tab list */
  label: string;
  tabs: TabItem[];
  value: string;
  onChange: (id: string) => void;
  className?: string;
}

/** Tab pattern: roving tabindex, arrow keys, Home and End; only the selected panel is rendered. */
export function Tabs({ label, tabs, value, onChange, className }: Readonly<TabsProps>) {
  const tabsId = useId();
  const index = Math.max(
    0,
    tabs.findIndex((t) => t.id === value)
  );
  const current = tabs[index];

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const last = tabs.length - 1;
    let next: number | null = null;
    if (e.key === "ArrowRight") next = index === last ? 0 : index + 1;
    else if (e.key === "ArrowLeft") next = index === 0 ? last : index - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = last;
    if (next === null) return;
    e.preventDefault();
    const target = tabs[next];
    if (!target) return;
    onChange(target.id);
    document.getElementById(`${tabsId}-tab-${target.id}`)?.focus();
  };

  if (!current) return null;
  return (
    <div className={className}>
      <div role="tablist" aria-label={label} className="ui-tabs-list">
        {tabs.map((t) => (
          <button
            key={t.id}
            id={`${tabsId}-tab-${t.id}`}
            type="button"
            role="tab"
            className={cx("ui-tab")}
            aria-selected={t.id === current.id}
            aria-controls={`${tabsId}-panel`}
            tabIndex={t.id === current.id ? 0 : -1}
            onClick={() => onChange(t.id)}
            onKeyDown={onKeyDown}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div
        id={`${tabsId}-panel`}
        role="tabpanel"
        aria-labelledby={`${tabsId}-tab-${current.id}`}
        className="ui-tabpanel"
      >
        {current.panel}
      </div>
    </div>
  );
}
