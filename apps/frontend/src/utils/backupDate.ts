/** "YYYYMMDD[-HHMMSS]" from a backup's name (UTC) as "11/12/2026, 08:14 UTC"; a date-only name shows no invented time. */
export function formatBackupDate(value: string | null, language: string): string {
  const m = /^(\d{4})(\d{2})(\d{2})(?:-(\d{2})(\d{2})\d{2})?$/.exec(value ?? "");
  if (!m) return value ?? "";
  const [, y, mo, d, h, min] = m;
  const at = new Date(
    Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h ?? 0), Number(min ?? 0))
  );
  return new Intl.DateTimeFormat(language, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "UTC",
    ...(h ? { hour: "2-digit", minute: "2-digit", timeZoneName: "short" as const } : {}),
  }).format(at);
}

/** True when the name carries a time ("YYYYMMDD-HHMMSS"). */
export const hasBackupTime = (value: string | null) => /^\d{8}-\d{6}$/.test(value ?? "");
