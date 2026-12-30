/** Bundles the in-page checks (they import the layout audit of the Cypress suites) and clears old output. */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { build, type Rollup } from "vite";
import { CHECKS_BUNDLE, FILTERED, OUT, RESULTS, SCREENS } from "./paths";

export default async function globalSetup() {
  if (!FILTERED) rmSync(OUT, { recursive: true, force: true });
  mkdirSync(RESULTS, { recursive: true });
  mkdirSync(SCREENS, { recursive: true });
  const result = await build({
    configFile: false,
    logLevel: "error",
    build: {
      write: false,
      minify: false,
      lib: {
        entry: "tests/playwright/ui-audit/pageChecks.ts",
        formats: ["iife"],
        name: "uiAuditChecks",
      },
    },
  });
  const output = (Array.isArray(result) ? result[0] : result) as Rollup.RollupOutput;
  writeFileSync(CHECKS_BUNDLE, output.output[0].code);
}
