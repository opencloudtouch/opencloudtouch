import { Link, NavLink, useLocation, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import LanguageSelector from "./LanguageSelector";
import { Icon } from "./Icon";
import { useScrollbarGutter } from "../hooks/useScrollbarGutter";
import { getLastDeviceId } from "../utils/lastDevice";
import "./Navigation.css";

export default function Navigation() {
  const [searchParams] = useSearchParams();
  const { t } = useTranslation();
  useScrollbarGutter();
  const { pathname } = useLocation();
  // Diagnostics, Licenses and the recovery pages belong to "About": the entry stays active on them
  const aboutActive = ["/about", "/diagnostics", "/licenses", "/recovery"].some(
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
    <nav className="nav" aria-label={t("nav.ariaLabel")}>
      <div className="nav-inner">
        <div className="nav-container">
          <NavLink to={withDevice("/")} className="nav-link" title={t("nav.devices")}>
            <span className="nav-icon" aria-hidden="true">
              {Icon.Radio(22)}
            </span>
            <span className="nav-label">{t("nav.devices")}</span>
          </NavLink>
          <NavLink to={withDevice("/multiroom")} className="nav-link" title={t("nav.zones")}>
            <span className="nav-icon" aria-hidden="true">
              {Icon.Link(22)}
            </span>
            <span className="nav-label">{t("nav.zones")}</span>
          </NavLink>
          <NavLink to={withDevice("/alarms")} className="nav-link" title={t("nav.alarms")}>
            <span className="nav-icon" aria-hidden="true">
              {Icon.Clock(22)}
            </span>
            <span className="nav-label">{t("nav.alarms")}</span>
          </NavLink>
          <NavLink to={withDevice("/settings")} className="nav-link" title={t("nav.settings")}>
            <span className="nav-icon" aria-hidden="true">
              {Icon.Settings(22)}
            </span>
            <span className="nav-label">{t("nav.settings")}</span>
          </NavLink>
          <Link
            to={withDevice("/about")}
            className={`nav-link${aboutActive ? " active" : ""}`}
            aria-current={aboutActive ? "page" : undefined}
            title={t("nav.about")}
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
