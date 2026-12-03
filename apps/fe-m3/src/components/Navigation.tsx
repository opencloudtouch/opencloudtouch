import { Link, useLocation, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import type { ComponentProps } from "react";
import LanguageSelector from "./LanguageSelector";
import { Icon } from "./Icon";
import { useScrollbarGutter } from "../hooks/useScrollbarGutter";
import { getLastDeviceId } from "../utils/lastDevice";
import { AppHeader, AppHeaderBrand, Nav, cx, type NavItem } from "../ui";

/** Router link for a library destination: the library hands over `href` (unused) and the router link needs `to`. */
function RouterLink({ href: _href, ...rest }: ComponentProps<typeof Link> & { href?: string }) {
  return <Link {...rest} />;
}

/** Same, with the class the e2e specs select the main destinations by. */
function NavRouterLink({ className, ...rest }: ComponentProps<typeof RouterLink>) {
  return <RouterLink {...rest} className={cx(className, "nav-link")} />;
}

/** Page header: logo, main navigation (bottom bar on phones, see the library CSS) and the language menu. */
export default function Navigation() {
  const [searchParams] = useSearchParams();
  const { t } = useTranslation();
  useScrollbarGutter();
  const { pathname } = useLocation();
  const isOn = (...paths: string[]) =>
    paths.some((p) => pathname === p || (p !== "/" && pathname.startsWith(`${p}/`)));
  // The wizard uses ?deviceId=, all other pages ?device=
  const deviceParam = searchParams.get("device") ?? searchParams.get("deviceId");
  // Without a device in the URL (e.g. on the wizard) the last visited device is kept
  const activeDevice = deviceParam ?? getLastDeviceId();

  // Preserve device parameter across all navigation
  const withDevice = (path: string) => {
    if (!activeDevice) return path;
    return `${path}?device=${encodeURIComponent(activeDevice)}`;
  };

  const destination = (
    key: string,
    path: string,
    label: string,
    icon: NavItem["icon"],
    current: boolean
  ): NavItem => ({
    key,
    label,
    icon,
    current,
    as: NavRouterLink,
    linkProps: { to: withDevice(path) },
  });

  const items: NavItem[] = [
    destination("devices", "/", t("nav.devices"), Icon.Radio(22), isOn("/")),
    destination("multiroom", "/multiroom", t("nav.zones"), Icon.Link(22), isOn("/multiroom")),
    destination("settings", "/settings", t("nav.settings"), Icon.Settings(22), isOn("/settings")),
    // Diagnostics and Licenses belong to "About": the entry stays active on them
    destination(
      "about",
      "/about",
      t("nav.about"),
      Icon.Info(22),
      isOn("/about", "/diagnostics", "/licenses")
    ),
  ];

  return (
    <AppHeader
      brand={
        <AppHeaderBrand
          as={RouterLink}
          linkProps={{ to: withDevice("/") }}
          mark={Icon.Radio(22)}
          name="OpenCloudTouch"
        />
      }
      nav={<Nav label={t("nav.ariaLabel")} items={items} className="nav" />}
      end={<LanguageSelector />}
    />
  );
}
