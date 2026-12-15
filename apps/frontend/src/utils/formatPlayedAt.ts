import type { TFunction } from "i18next";

const HOUR = 3_600_000;

/** When a recent was played: relative within the hour, then "Today, 09:12", "Yesterday, 21:40",
 * the weekday within the week, else the date. */
export function formatPlayedAt(iso: string, t: TFunction, language: string, now = new Date()) {
  const at = new Date(iso);
  const ago = now.getTime() - at.getTime();
  if (ago >= 0 && ago < HOUR) {
    const rtf = new Intl.RelativeTimeFormat(language, { style: "short", numeric: "auto" });
    return rtf.format(-Math.floor(ago / 60_000), "minute");
  }
  const time = at.toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" });
  const days = Math.round(
    (new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / (24 * HOUR)
  );
  if (days === 0) return t("device.recentsToday", { time });
  if (days === 1) return t("device.recentsYesterday", { time });
  if (days > 1 && days < 7)
    return at.toLocaleString(language, { weekday: "short", hour: "2-digit", minute: "2-digit" });
  return at.toLocaleString(language, { dateStyle: "short", timeStyle: "short" });
}
