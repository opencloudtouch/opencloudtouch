import i18n from "i18next";

/**
 * Timer strings that tests need before they reach the locale files. Added without overwriting,
 * so once the locales carry these keys their real values win.
 */
const TIMER_KEYS = {
  en: {
    sleepLeft: "Sleep timer, {{time}} left",
    wakeAt: "Wake-up at {{time}}",
    sleepUnknown: "Sleep timer, state unknown",
    wakeUnknown: "Wake timer, state unknown",
    unknownNote: "Could not load the timers. A running timer may not be shown.",
  },
  de: {
    sleepLeft: "Aus-Timer, noch {{time}}",
    wakeAt: "Ein-Timer um {{time}}",
    sleepUnknown: "Aus-Timer, Status unbekannt",
    wakeUnknown: "Ein-Timer, Status unbekannt",
    unknownNote:
      "Die Timer konnten nicht geladen werden. Ein laufender Timer wird eventuell nicht angezeigt.",
  },
} as const;

export function addTimerPillsKeys(): void {
  for (const [lng, timer] of Object.entries(TIMER_KEYS)) {
    i18n.addResourceBundle(lng, "translation", { timer }, true, false);
  }
}
