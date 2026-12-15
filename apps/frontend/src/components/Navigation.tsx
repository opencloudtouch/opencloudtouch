import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Link, NavLink, useLocation, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import LanguageSelector from "./LanguageSelector";
import { Icon } from "./Icon";
import { useScrollbarGutter } from "../hooks/useScrollbarGutter";
import { getLastDeviceId } from "../utils/lastDevice";
import "./Navigation.css";

/**
 * SHELL-13/14: true when the five labelled entries do not fit the free width of the container (for
 * example pt-BR on a 360 px phone). The entries then show icons only, with the label as tooltip.
 * Decided by measuring, not by a breakpoint, so it holds for every locale and font. The width the
 * labels needed is kept, so the labels come back once the container is wide enough again; a new
 * language measures afresh.
 */
function useLabelsOverflow(containerRef: RefObject<HTMLElement | null>, language: string): boolean {
  // The language whose labels did not fit, and the width they needed
  const [overflow, setOverflow] = useState<{ language: string; needed: number } | null>(null);
  const iconOnly = overflow?.language === language;

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      if (!iconOnly) {
        if (el.scrollWidth > el.clientWidth) setOverflow({ language, needed: el.scrollWidth });
      } else if (overflow && el.clientWidth >= overflow.needed) {
        setOverflow(null);
      }
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.querySelectorAll(".nav-link").forEach((link) => observer.observe(link));
    return () => observer.disconnect();
  }, [containerRef, language, iconOnly, overflow]);

  return iconOnly;
}

export default function Navigation() {
  const [searchParams] = useSearchParams();
  const { t, i18n } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const iconOnly = useLabelsOverflow(containerRef, i18n.language);
  useScrollbarGutter();
  const { pathname } = useLocation();
  // Diagnostics and Licenses belong to "About": the entry stays active on them
  const aboutActive = ["/about", "/diagnostics", "/licenses"].some(
    (p) => pathname === p || pathname.startsWith(`${p}/`)
  );
  // The wizard uses ?deviceId=, all other pages ?device=
  const deviceParam = searchParams.get("device") ?? searchParams.get("deviceId");
  // Without a device in the URL (e.g. on the wizard) the last visited device is kept
  const activeDevice = deviceParam ?? getLastDeviceId();

  // Preserve device parameter across all navigation
  const withDevice = (path: string) => {
    if (!activeDevice) return path;
    return `${path}?device=${encodeURIComponent(activeDevice)}`;
  };

  return (
    <nav className={`nav${iconOnly ? " nav--icons" : ""}`} aria-label={t("nav.ariaLabel")}>
      <div className="nav-inner">
        <div className="nav-container" ref={containerRef}>
          <NavLink to={withDevice("/")} className="nav-link">
            <span className="nav-icon" aria-hidden="true">
              {Icon.Radio(22)}
            </span>
            <span className="nav-label">{t("nav.devices")}</span>
          </NavLink>
          <NavLink to={withDevice("/multiroom")} className="nav-link">
            <span className="nav-icon" aria-hidden="true">
              {Icon.Link(22)}
            </span>
            <span className="nav-label">{t("nav.zones")}</span>
          </NavLink>
          <NavLink to={withDevice("/alarms")} className="nav-link">
            <span className="nav-icon" aria-hidden="true">
              {Icon.Clock(22)}
            </span>
            <span className="nav-label">{t("nav.alarms")}</span>
          </NavLink>
          <NavLink to={withDevice("/settings")} className="nav-link">
            <span className="nav-icon" aria-hidden="true">
              {Icon.Settings(22)}
            </span>
            <span className="nav-label">{t("nav.settings")}</span>
          </NavLink>
          <Link
            to={withDevice("/about")}
            className={`nav-link${aboutActive ? " active" : ""}`}
            aria-current={aboutActive ? "page" : undefined}
          >
            <span className="nav-icon" aria-hidden="true">
              {Icon.Info(22)}
            </span>
            <span className="nav-label">{t("nav.about")}</span>
          </Link>
        </div>
        <LanguageSelector />
      </div>
    </nav>
  );
}
