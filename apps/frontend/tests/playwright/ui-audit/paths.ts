import { resolve } from "node:path";

/**
 * Output of the audit, below the repository's git-ignored .out/. The config runs in apps/frontend.
 * A run of some profiles only writes to partial/, so it never replaces complete results. A run in
 * WebKit has its own folder, so that both browsers can be compared.
 */
export const BROWSER = process.env.AUDIT_BROWSER ?? "chromium";
export const OUT = resolve(
  BROWSER === "chromium" ? "../../.out/ui-audit" : `../../.out/ui-audit-${BROWSER}`,
  process.env.AUDIT_PROFILE ? "partial" : ""
);
export const RESULTS = resolve(OUT, "scenarios");
export const SCREENS = resolve(OUT, "screens");
export const CHECKS_BUNDLE = resolve(OUT, "pageChecks.js");
/** Some scenarios only: the results of the others are kept, and the report merges both. */
export const FILTERED = Boolean(process.env.AUDIT_SCENARIO || process.env.AUDIT_AREA);
