import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Icon } from "./Icon";
import { Spinner } from "./Spinner";
import { cx } from "./cx";

/* ---------------------------------------------------------------- types */

export interface ListboxOption {
  value: string;
  label: ReactNode;
  /** plain text used by type-ahead; defaults to `label` when that is a string */
  textValue?: string;
  /** short text at the end, e.g. a language code */
  meta?: ReactNode;
  /** stays focusable, cannot be chosen (aria-disabled) */
  disabled?: boolean;
}

export type MenuEntry =
  | {
      type?: "item";
      key: string;
      label: ReactNode;
      textValue?: string;
      /** icon or short text before the label */
      lead?: ReactNode;
      meta?: ReactNode;
      danger?: boolean;
      /** stays focusable, cannot be chosen (aria-disabled) */
      disabled?: boolean;
      /** set to make it a menuitemradio with aria-checked */
      checked?: boolean;
      onSelect?: () => void;
    }
  | { type: "separator"; key?: string }
  | { type: "heading"; key: string; label: ReactNode };

interface ItemRow {
  type: "item";
  key: string;
  label: ReactNode;
  textValue: string;
  lead?: ReactNode;
  meta?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  /** aria-selected (listbox) or aria-checked (menuitemradio); undefined for a plain menuitem */
  selected?: boolean;
  onSelect: () => void;
}
type Row =
  | ItemRow
  | { type: "separator"; key: string }
  | { type: "heading"; key: string; label: ReactNode };

function textOf(label: ReactNode, textValue?: string): string {
  if (textValue !== undefined) return textValue;
  return typeof label === "string" || typeof label === "number" ? String(label) : "";
}

/* ----------------------------------------------------------- placement */

const MARGIN = 8;

/** Fixed placement that stays inside the viewport: below the trigger (end-aligned), flipped upwards when needed. */
function place(trigger: HTMLElement, pop: HTMLElement) {
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const vh = window.innerHeight;
  pop.setAttribute("data-placed", "");
  pop.style.setProperty("--ui-menu-maxh", "none");
  pop.style.setProperty("--ui-menu-x", "0px");
  pop.style.setProperty("--ui-menu-y", "0px");
  const r = trigger.getBoundingClientRect();
  const w = Math.min(pop.offsetWidth, vw - 2 * MARGIN);
  const natural = pop.scrollHeight + 2;
  let x = r.right - w;
  if (x < MARGIN) x = r.left;
  if (x + w > vw - MARGIN) x = vw - MARGIN - w;
  if (x < MARGIN) x = MARGIN;
  const below = vh - r.bottom - MARGIN - 4;
  const above = r.top - MARGIN - 4;
  let y: number;
  let maxh: number;
  if (natural <= below || below >= above) {
    maxh = Math.min(natural, below);
    y = r.bottom + 4;
  } else {
    maxh = Math.min(natural, above);
    y = r.top - 4 - maxh;
  }
  pop.style.setProperty("--ui-menu-x", `${Math.round(x)}px`);
  pop.style.setProperty("--ui-menu-y", `${Math.round(y)}px`);
  pop.style.setProperty("--ui-menu-maxh", `${Math.max(88, Math.floor(maxh))}px`);
}

/* ------------------------------------------------------- shared popover */

interface PopoverMenuProps {
  kind: "menu" | "listbox";
  /** accessible name of the trigger */
  label: string;
  /** accessible name of a listbox popover */
  listLabel?: string;
  rows: Row[];
  icon?: ReactNode;
  triggerText?: ReactNode;
  iconOnly?: boolean;
  busy?: boolean;
  disabled?: boolean;
  className?: string;
}

const TYPE_AHEAD_MS = 700;

function PopoverMenu({
  kind,
  label,
  listLabel,
  rows,
  icon,
  triggerText,
  iconOnly = false,
  busy = false,
  disabled = false,
  className,
}: Readonly<PopoverMenuProps>) {
  const baseId = useId();
  const triggerId = `${baseId}-trigger`;
  const popId = `${baseId}-popover`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLUListElement>(null);
  const itemElsRef = useRef<Array<HTMLLIElement | null>>([]);
  const pendingFocusRef = useRef<number | null>(null);
  const typedRef = useRef({ text: "", timer: 0 as ReturnType<typeof setTimeout> | 0 });

  const items = rows.filter((r): r is ItemRow => r.type === "item");

  const focusItem = useCallback((index: number) => {
    setActive(index);
    const el = itemElsRef.current[index];
    if (el) {
      el.focus();
      el.scrollIntoView?.({ block: "nearest" });
    }
  }, []);

  const openAt = (where: "current" | "last") => {
    if (items.length === 0) return;
    const current = items.findIndex((i) => i.selected === true);
    const index = where === "last" ? items.length - 1 : current > -1 ? current : 0;
    pendingFocusRef.current = index;
    setActive(index);
    setOpen(true);
  };

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  // placement and first focus once the popover is visible
  useLayoutEffect(() => {
    const pop = popRef.current;
    const trigger = triggerRef.current;
    if (!open || !pop || !trigger) return;
    place(trigger, pop);
    if (pendingFocusRef.current !== null) {
      focusItem(pendingFocusRef.current);
      pendingFocusRef.current = null;
    }
    const reposition = () => place(trigger, pop);
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
      pop.removeAttribute("data-placed");
    };
  }, [open, focusItem]);

  // outside click closes
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) close(false);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [open, close]);

  useEffect(
    () => () => {
      if (typedRef.current.timer) clearTimeout(typedRef.current.timer);
    },
    []
  );

  const choose = (index: number) => {
    const item = items[index];
    if (!item || item.disabled) return;
    item.onSelect();
    close(true);
  };

  const typeAhead = (char: string, from: number) => {
    const t = typedRef.current;
    t.text += char.toLowerCase();
    if (t.timer) clearTimeout(t.timer);
    t.timer = setTimeout(() => {
      t.text = "";
    }, TYPE_AHEAD_MS);
    const start = t.text.length > 1 ? from : from + 1;
    for (let n = 0; n < items.length; n++) {
      const i = (start + n) % items.length;
      if (items[i]?.textValue.trim().toLowerCase().startsWith(t.text)) {
        focusItem(i);
        return;
      }
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const k = e.key;
    const onTrigger = triggerRef.current?.contains(e.target as Node) ?? false;
    if (!open) {
      if (onTrigger && !disabled && !busy) {
        if (k === "ArrowDown") {
          e.preventDefault();
          openAt("current");
        } else if (k === "ArrowUp") {
          e.preventDefault();
          openAt("last");
        }
      }
      return;
    }
    const n = items.length;
    const i = itemElsRef.current.indexOf(document.activeElement as HTMLLIElement);
    if (k === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (k === "Tab") {
      close(false);
    } else if (n === 0) {
      return;
    } else if (k === "ArrowDown") {
      e.preventDefault();
      focusItem((i + 1) % n);
    } else if (k === "ArrowUp") {
      e.preventDefault();
      focusItem((i - 1 + n) % n);
    } else if (k === "Home") {
      e.preventDefault();
      focusItem(0);
    } else if (k === "End") {
      e.preventDefault();
      focusItem(n - 1);
    } else if ((k === "Enter" || k === " ") && i > -1) {
      e.preventDefault();
      choose(i);
    } else if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && k !== " ") {
      typeAhead(k, i);
    }
  };

  let itemIndex = -1;
  const showCheck = (item: ItemRow) => kind === "listbox" || item.selected !== undefined;
  return (
    <div ref={rootRef} className={cx("ui-menu", className)} onKeyDown={onKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        id={triggerId}
        className={cx("ui-menu-trigger", iconOnly && "ui-menu-trigger--icon")}
        aria-haspopup={kind}
        aria-expanded={open}
        aria-controls={popId}
        aria-label={label}
        aria-busy={busy ? true : undefined}
        disabled={disabled}
        onClick={() => {
          if (busy) return;
          if (open) close(true);
          else openAt("current");
        }}
      >
        {iconOnly ? (
          busy ? (
            <Spinner size="sm" current />
          ) : (
            icon
          )
        ) : (
          <>
            {icon}
            {triggerText !== undefined ? (
              <span className="ui-menu-trigger-code">{triggerText}</span>
            ) : null}
            {busy ? (
              <Spinner size="sm" current />
            ) : (
              <span className="ui-menu-chevron" aria-hidden="true">
                {Icon.ChevronDown(16)}
              </span>
            )}
          </>
        )}
      </button>
      <ul
        ref={popRef}
        id={popId}
        className="ui-menu-popover"
        role={kind}
        aria-label={kind === "listbox" ? listLabel : undefined}
        aria-labelledby={kind === "menu" ? triggerId : undefined}
        hidden={!open}
      >
        {rows.map((row) => {
          if (row.type === "separator")
            return <li key={row.key} className="ui-menu-sep" role="separator" />;
          if (row.type === "heading") {
            return (
              <li key={row.key} className="ui-menu-heading" role="presentation">
                {row.label}
              </li>
            );
          }
          const index = ++itemIndex;
          const radio = kind === "menu" && row.selected !== undefined;
          const role = kind === "listbox" ? "option" : radio ? "menuitemradio" : "menuitem";
          return (
            <li
              key={row.key}
              ref={(el) => {
                itemElsRef.current[index] = el;
              }}
              className={cx("ui-menu-item", row.danger && "ui-menu-item--danger")}
              role={role}
              tabIndex={index === active ? 0 : -1}
              aria-selected={kind === "listbox" ? Boolean(row.selected) : undefined}
              aria-checked={radio ? Boolean(row.selected) : undefined}
              aria-disabled={row.disabled ? true : undefined}
              onClick={() => choose(index)}
            >
              {row.lead ? (
                <span className="ui-menu-lead" aria-hidden="true">
                  {row.lead}
                </span>
              ) : null}
              <span className="ui-menu-label">{row.label}</span>
              {row.meta ? <span className="ui-menu-meta">{row.meta}</span> : null}
              {showCheck(row) ? (
                <span className="ui-menu-check" aria-hidden="true">
                  {Icon.Check(18)}
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* --------------------------------------------------------------- Listbox */

export interface ListboxProps {
  /** accessible name of the trigger, including the current value, e.g. "Language: Deutsch (DE)" */
  label: string;
  /** accessible name of the list */
  listLabel: string;
  value: string;
  onChange: (value: string) => void;
  options: ListboxOption[];
  /** icon before the trigger text */
  icon?: ReactNode;
  /** trigger text; default = meta (or label) of the current option */
  triggerText?: ReactNode;
  /** a change is being applied: spinner instead of the chevron, trigger does not open */
  busy?: boolean;
  disabled?: boolean;
  className?: string;
}

/** Choose one value from a popover list (aria-haspopup="listbox"). The current option shows a check, not colour alone. */
export function Listbox({
  label,
  listLabel,
  value,
  onChange,
  options,
  icon,
  triggerText,
  busy,
  disabled,
  className,
}: Readonly<ListboxProps>) {
  const current = options.find((o) => o.value === value);
  const rows: Row[] = options.map((o) => ({
    type: "item",
    key: o.value,
    label: o.label,
    textValue: textOf(o.label, o.textValue),
    meta: o.meta,
    disabled: o.disabled,
    selected: o.value === value,
    onSelect: () => onChange(o.value),
  }));
  return (
    <PopoverMenu
      kind="listbox"
      label={label}
      listLabel={listLabel}
      rows={rows}
      icon={icon}
      triggerText={triggerText ?? current?.meta ?? current?.label}
      busy={busy}
      disabled={disabled}
      className={className}
    />
  );
}

/* ------------------------------------------------------------------ Menu */

export interface MenuProps {
  /** accessible name of the trigger (required for an icon-only trigger), e.g. "Actions for Living room" */
  label: string;
  items: MenuEntry[];
  /** trigger icon */
  icon?: ReactNode;
  /** visible trigger text */
  triggerText?: ReactNode;
  /** square icon trigger without text and chevron */
  iconOnly?: boolean;
  busy?: boolean;
  disabled?: boolean;
  className?: string;
}

/** Popover menu of actions (aria-haspopup="menu"): keys, roving focus and focus return as in the Listbox. */
export function Menu({
  label,
  items,
  icon,
  triggerText,
  iconOnly,
  busy,
  disabled,
  className,
}: Readonly<MenuProps>) {
  const rows: Row[] = items.map((entry, i) => {
    if (entry.type === "separator") return { type: "separator", key: entry.key ?? `sep-${i}` };
    if (entry.type === "heading") return entry;
    return {
      type: "item",
      key: entry.key,
      label: entry.label,
      textValue: textOf(entry.label, entry.textValue),
      lead: entry.lead,
      meta: entry.meta,
      danger: entry.danger,
      disabled: entry.disabled,
      selected: entry.checked,
      onSelect: () => entry.onSelect?.(),
    };
  });
  return (
    <PopoverMenu
      kind="menu"
      label={label}
      rows={rows}
      icon={icon}
      triggerText={triggerText}
      iconOnly={iconOnly}
      busy={busy}
      disabled={disabled}
      className={className}
    />
  );
}
