import { useEffect } from "react";

/**
 * Asks the browser to confirm before the page is closed or reloaded while `active` (REC-05):
 * a running restore cannot be resumed after a reload yet (that needs a server-side run id).
 * In-app navigation is not covered: the app uses <BrowserRouter>, which has no navigation blocker.
 */
export function useWarnBeforeUnload(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // legacy browsers only show the prompt when returnValue is set
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [active]);
}
