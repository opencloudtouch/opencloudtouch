/** The day of an ISO timestamp in the user's language (e.g. 29.11.2026), "" when missing. */
export const formatDay = (iso: string | null | undefined, language: string): string =>
  iso ? new Date(iso).toLocaleDateString(language, { dateStyle: "medium" }) : "";
