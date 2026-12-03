/** Small helpers shared by the wizard and process components (group C). Language neutral: no visible text lives here. */

/** Formats whole seconds as m:ss (for example 100 becomes "1:40"). Negative values count as 0. */
export function formatClock(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}
