import { useEffect } from "react";
import { useTranslation } from "react-i18next";

const PRODUCT = "OpenCloudTouch";

/**
 * Names the current page in the document title, e.g. "Alarms – OpenCloudTouch" (WCAG 2.4.2).
 * Pass the same translated text as the page's h1, so tab, history and screen-reader page
 * announcements match what the page shows. Without a page name the title is the product name,
 * and a page name that already contains the product name is used as it is.
 */
export function usePageTitle(page: string | undefined): void {
  const { t } = useTranslation();
  useEffect(() => {
    if (!page) document.title = PRODUCT;
    else if (page.includes(PRODUCT)) document.title = page;
    else document.title = t("a11y.pageTitle", { page, interpolation: { escapeValue: false } });
  }, [page, t]);
}
