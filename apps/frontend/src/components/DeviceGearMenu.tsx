/**
 * Gear button of a device card and its menu (replaces SetupBadge).
 *
 * The gear always means "this speaker's settings". A small badge on the gear appears only for a setup
 * state that needs attention; a set-up speaker shows the plain gear. Every menu item leads to its own
 * page: nothing opens on top of the menu.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactElement } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Icon } from "./Icon";
import "./DeviceGearMenu.css";

type DisplayStatus =
  | "unknown"
  | "unconfigured"
  | "configured"
  | "pending"
  | "failed"
  | "outdated"
  | "offline";

type Tone = "ok" | "warn" | "fail" | "run" | "unk" | "off";

type Glyph = (size: number) => ReactElement;

/**
 * Every state has its own icon (never colour alone); "configured" has no badge on the gear.
 * `icon` is the framed status icon of the menu head; `glyph` is its bare form for the small
 * badge on the gear, where a framed icon (circle in a circle) would be too busy.
 */
const STATUS: Record<DisplayStatus, { tone: Tone; icon: Glyph; glyph: Glyph }> = {
  configured: { tone: "ok", icon: Icon.CircleCheck, glyph: Icon.Check },
  unconfigured: { tone: "warn", icon: Icon.Alert, glyph: Icon.Exclamation },
  outdated: { tone: "warn", icon: Icon.Alert, glyph: Icon.Exclamation },
  failed: { tone: "fail", icon: Icon.CircleX, glyph: Icon.X },
  pending: { tone: "run", icon: Icon.Hourglass, glyph: Icon.Hourglass },
  unknown: { tone: "unk", icon: Icon.CircleHelp, glyph: Icon.Question },
  offline: { tone: "off", icon: Icon.WifiOff, glyph: Icon.WifiOff },
};

/** Glyph size in the gear badge: 16 px disc, 3 px inset on every side (see DeviceGearMenu.css). */
const BADGE_GLYPH = 10;

const VALID = new Set<string>(Object.keys(STATUS));

interface DeviceGearMenuProps {
  deviceId: string;
  deviceName: string;
  setupStatus?: string;
}

export default function DeviceGearMenu({
  deviceId,
  deviceName,
  setupStatus,
}: Readonly<DeviceGearMenuProps>) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const status: DisplayStatus =
    setupStatus && VALID.has(setupStatus) ? (setupStatus as DisplayStatus) : "unknown";
  const { tone, icon, glyph } = STATUS[status];
  const statusTitle = t(`deviceMenu.status.${status}.title`);
  const gearLabel =
    status === "configured"
      ? t("deviceMenu.gear")
      : t("deviceMenu.gearWithStatus", { status: statusTitle });
  const id = encodeURIComponent(deviceId);

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  }, []);

  // Outside click closes the menu (focus stays where the user clicked)
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open, close]);

  // Opening moves the focus to the first item
  useEffect(() => {
    if (open) menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [open]);

  const onMenuKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []
    );
    const index = items.indexOf(document.activeElement as HTMLElement);
    let next: number | null = null;
    if (event.key === "ArrowDown") next = (index + 1) % items.length;
    else if (event.key === "ArrowUp") next = (index - 1 + items.length) % items.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = items.length - 1;
    else if (event.key === "Escape") {
      event.preventDefault();
      close(true);
      return;
    } else if (event.key === "Tab") {
      close(false);
      return;
    }
    if (next !== null) {
      event.preventDefault();
      items[next]?.focus();
    }
  };

  const onButtonKey = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
    }
  };

  const item = (to: string, label: string, itemIcon: ReactElement, test: string) => (
    <Link
      to={to}
      role="menuitem"
      tabIndex={-1}
      className="gm-item"
      data-test={`gear-menu-${test}`}
      onClick={() => setOpen(false)}
    >
      <span className="gm-item-icon" aria-hidden="true">
        {itemIcon}
      </span>
      <span className="gm-item-label">{label}</span>
      <span className="gm-item-chev" aria-hidden="true">
        {Icon.ChevronRight(18)}
      </span>
    </Link>
  );

  return (
    <div className="gm" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className="gm-gear"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={gearLabel}
        title={gearLabel}
        data-test="gear-button"
        data-status={status}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={onButtonKey}
      >
        {Icon.Settings(22)}
        {status !== "configured" && (
          <span className={`gm-badge gm-badge--${tone}`} aria-hidden="true">
            {glyph(BADGE_GLYPH)}
          </span>
        )}
      </button>
      {open && (
        <div className="gm-pop" data-test="gear-menu">
          <div className={`gm-status gm-status--${tone}`}>
            <span className="gm-status-icon" aria-hidden="true">
              {icon(20)}
            </span>
            <span className="gm-status-text">
              <span className="gm-status-title">{statusTitle}</span>
              <span className="gm-status-sub">{t(`deviceMenu.status.${status}.text`)}</span>
            </span>
          </div>
          <div
            id={menuId}
            ref={menuRef}
            role="menu"
            // Focusable as a container (not a tab stop): the items keep the roving focus
            tabIndex={-1}
            aria-label={t("deviceMenu.label", { name: deviceName })}
            onKeyDown={onMenuKey}
            className="gm-menu"
          >
            {item(
              `/setup-wizard?deviceId=${id}&mode=setup`,
              status === "configured" ? t("deviceMenu.setupAgain") : t("deviceMenu.setup"),
              Icon.Wrench(20),
              "setup"
            )}
            {item(
              `/devices/${id}/settings`,
              t("deviceMenu.settings"),
              Icon.Settings(20),
              "settings"
            )}
            {item(
              `/setup-wizard?deviceId=${id}&mode=restore`,
              t("deviceMenu.restore"),
              Icon.ArchiveRestore(20),
              "restore"
            )}
            {item(
              `/diagnostics?deviceId=${id}`,
              t("deviceMenu.diagnosis"),
              Icon.Bug(20),
              "diagnosis"
            )}
            <hr className="gm-sep" />
            {item(`/devices/${id}/restart`, t("deviceMenu.restart"), Icon.Power(20), "restart")}
          </div>
        </div>
      )}
    </div>
  );
}
