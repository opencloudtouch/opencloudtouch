import { i18next as i18n } from "../../../src/i18n";

/**
 * English strings of the DLNA keys added with the design audit fixes (batch 2).
 * Registered without overwriting, so the real locale strings win once they exist.
 */
const DLNA_EN: Record<string, string> = {
  "dlna.browser.status.folder_one": "{{title}}: {{count}} entry",
  "dlna.browser.status.folder_other": "{{title}}: {{count}} entries",
  "dlna.browser.status.pagesMore": "Page {{pages}} loaded, more entries available.",
  "dlna.browser.status.pagesAll": "All {{pages}} pages loaded.",
  "dlna.browser.status.matches_one": "{{count}} entry matches the filter.",
  "dlna.browser.status.matches_other": "{{count}} entries match the filter.",
  "dlna.browser.status.loadingMore": "Loading more entries",
  "settings.dlnaServers.loading": "Loading media servers",
  "settings.dlnaServers.retry": "Retry",
  "settings.dlnaServers.rescanError": "The search for media servers failed. Try again.",
  "settings.dlnaServers.toggleFailedSearch": "Library search could not be saved. Try again.",
  "settings.dlnaServers.toggleFailedVisible":
    "Show in source dialog could not be saved. Try again.",
};

export function registerDlnaI18n(): void {
  for (const [key, value] of Object.entries(DLNA_EN)) {
    if (!i18n.exists(key, { lng: "en" })) i18n.addResource("en", "translation", key, value);
  }
}
