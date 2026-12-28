import { useEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router";

/**
 * After a change of page the new one starts at the top and its title has the focus, so keyboard and
 * screen reader users do not stay on a removed link. <main> is the scroll container and survives
 * the route change. Render it once inside the router, after the routes.
 *
 * Changes of the query (?device=) are no page change. Targets that place focus and scroll
 * themselves are left alone: an anchor, a speaker's section in Diagnostics, the wizard.
 */
export default function RouteFocus() {
  const { pathname, search, hash, key } = useLocation();
  const navigationType = useNavigationType();
  const lastRef = useRef({ pathname, key });

  useEffect(() => {
    const previous = lastRef.current;
    lastRef.current = { pathname, key };
    if (previous.pathname === pathname) return;
    // "/" -> "/welcome" right after the start is still the first load
    const firstRedirect =
      previous.key === "default" &&
      navigationType === "REPLACE" &&
      document.activeElement === document.body;
    const placesItself =
      hash !== "" ||
      pathname === "/setup-wizard" ||
      (pathname === "/diagnostics" && new URLSearchParams(search).has("deviceId"));
    if (firstRedirect || placesItself) return;

    const main = document.getElementById("main-content");
    if (!main) return;
    main.scrollTop = 0;
    const heading = main.querySelector<HTMLElement>("h1");
    if (heading) heading.tabIndex = -1;
    (heading ?? main).focus({ preventScroll: true });
  }, [pathname, search, hash, key, navigationType]);

  return null;
}
