import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { useLocation, useNavigationType } from "react-router";
import { useTranslation } from "react-i18next";

export const APP_NAME = "OpenCloudTouch";

/**
 * Page title key per route (central list, so pages need no title code of their own).
 * Unknown paths fall back to the 404 title.
 */
const ROUTE_TITLE_KEYS: Readonly<Record<string, string>> = {
  "/": "nav.devices",
  "/multiroom": "multiroom.pageTitle",
  "/alarms": "alarms.title",
  "/settings": "settings.title",
  "/diagnostics": "diagnostics.title",
  "/recovery/emergency": "emergency.title",
  "/recovery/backups": "backups.title",
  "/about": "about.sectionTitle",
  "/licenses": "about.licensesTitle",
  "/setup-wizard": "restore.choice.setup_title",
  "/welcome": "shell.pageTitle.welcome",
};

const NOT_FOUND_TITLE_KEY = "errors.pageNotFound";

export function routeTitleKey(pathname: string): string {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, "") || "/" : pathname;
  return ROUTE_TITLE_KEYS[normalized] ?? NOT_FOUND_TITLE_KEY;
}

/** "{page} – OpenCloudTouch"; just the app name when there is no page title. */
export function formatDocumentTitle(page: string): string {
  return page ? `${page} – ${APP_NAME}` : APP_NAME;
}

/** Sets document.title to "{page} – OpenCloudTouch" (pass a translated string; re-runs when it changes). */
export function useDocumentTitle(page: string): void {
  useEffect(() => {
    document.title = formatDocumentTitle(page);
  }, [page]);
}

/**
 * Moves focus to the page's h1 (made focusable with tabindex=-1), or to the container itself
 * when the page has no h1 yet. Scrolling is left to the caller.
 */
export function focusPageHeading(container: HTMLElement | null): void {
  if (!container) return;
  const heading = container.querySelector<HTMLElement>("h1");
  if (heading) {
    if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
    heading.focus({ preventScroll: true });
    return;
  }
  container.focus({ preventScroll: true });
}

/** How long after a route change a replaced heading still gets the focus back. */
const SETTLE_MS = 3000;

/**
 * Many pages swap their h1 when their data arrives (loading state -> content). The focused heading
 * is then removed and focus falls back to <body>. Until the user interacts or SETTLE_MS pass, put it
 * on the new heading (or <main>) whenever that happens. Returns the cleanup.
 */
function keepFocusWhilePageSettles(main: HTMLElement): () => void {
  const lostFocus = () =>
    document.activeElement === null || document.activeElement === document.body;
  const observer = new MutationObserver(() => {
    if (lostFocus() && main.isConnected) focusPageHeading(main);
  });
  observer.observe(main, { childList: true, subtree: true });
  const stop = () => {
    observer.disconnect();
    clearTimeout(timer);
    document.removeEventListener("pointerdown", stop, true);
    document.removeEventListener("keydown", stop, true);
  };
  const timer = setTimeout(stop, SETTLE_MS);
  document.addEventListener("pointerdown", stop, true);
  document.addEventListener("keydown", stop, true);
  return stop;
}

/**
 * Route announcer for the app shell. On every route change it
 * - sets the document title for the route (translated, follows language changes),
 * - moves focus to the new page's h1 or the main container (not on first load and not when only
 *   the query string changes, e.g. ?device=),
 * - resets the scroll position of the scrolling main container to the top (back/forward restores the
 *   position the entry had when it was left).
 */
export function useRouteAnnouncer(mainRef: RefObject<HTMLElement | null>): void {
  const { t } = useTranslation();
  const { pathname, key } = useLocation();
  const navigationType = useNavigationType();

  useDocumentTitle(t(routeTitleKey(pathname)));

  const previousPathnameRef = useRef<string | null>(null);
  const currentKeyRef = useRef(key);
  const scrollPositionsRef = useRef(new Map<string, number>());

  // Remember the scroll offset of the current history entry, for back/forward. Listens on the
  // document (scroll events do not bubble, so in the capture phase) because the <main> element itself
  // can be replaced, e.g. between the welcome screen and the shell.
  useEffect(() => {
    const remember = (event: Event) => {
      const main = mainRef.current;
      if (main && event.target === main) {
        scrollPositionsRef.current.set(currentKeyRef.current, main.scrollTop);
      }
    };
    document.addEventListener("scroll", remember, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", remember, { capture: true });
  }, [mainRef]);

  useLayoutEffect(() => {
    currentKeyRef.current = key;
    const previous = previousPathnameRef.current;
    previousPathnameRef.current = pathname;
    if (previous === null || previous === pathname) return;

    const main = mainRef.current;
    if (!main) return;
    main.scrollTop = navigationType === "POP" ? (scrollPositionsRef.current.get(key) ?? 0) : 0;
    focusPageHeading(main);
    return keepFocusWhilePageSettles(main);
  }, [pathname, key, navigationType, mainRef]);
}
