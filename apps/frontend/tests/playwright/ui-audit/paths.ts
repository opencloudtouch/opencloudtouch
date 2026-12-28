import { resolve } from "node:path";

/** Output of the audit, below the repository's git-ignored .out/. The config runs in apps/frontend. */
export const OUT = resolve("../../.out/ui-audit");
export const RESULTS = resolve(OUT, "scenarios");
export const SCREENS = resolve(OUT, "screens");
export const CHECKS_BUNDLE = resolve(OUT, "pageChecks.js");
/** Set by any filter: then the results of the other scenarios are kept. */
export const FILTERED = Boolean(
  process.env.AUDIT_SCENARIO || process.env.AUDIT_AREA || process.env.AUDIT_PROFILE
);
