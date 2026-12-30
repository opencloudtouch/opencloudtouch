/**
 * UI audit: one test per scenario, all cells of its matrix in one loaded page.
 *
 *   npm run audit:ui                                    everything
 *   AUDIT_AREA=alarms,settings npm run audit:ui         some areas
 *   AUDIT_SCENARIO=dlna-play npm run audit:ui           scenarios whose id contains the text
 *   AUDIT_PROFILE=widths,axe npm run audit:ui           some profiles (see matrix.ts)
 *   AUDIT_PROFILE=screens ...                           only reach the states and take screenshots
 *   AUDIT_BROWSER=webkit npm run audit:ui               WebKit as an iPhone, in .out/ui-audit-webkit/
 *   PW_CHROMIUM_PATH=/usr/bin/google-chrome             a browser other than Playwright's own
 *   AUDIT_DPR=3                                         WebKit with the pixel ratio of the iPhone (1)
 *   AUDIT_WORKERS, AUDIT_PORT                           parallel pages (2), preview port (4183)
 *
 * A run of some scenarios or areas updates their results and keeps the others; a run of some
 * profiles writes to .out/ui-audit/partial/.
 *
 * Findings do not fail a test; a state that is not reached does. Output: .out/ui-audit/
 * (summary.md, issues.json, groups.json, scenarios/*.json, screens/*.png), written by report.ts.
 */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import type { AxeResults, RunOptions } from "axe-core";
import { localeStrings, openScenario, type OpenPage } from "./harness";
import {
  AXE_WIDTHS,
  BASE_LOCALE,
  cellName,
  heightFor,
  layoutCells,
  LOCALES,
  localeCells,
  PROFILES,
  SCREEN_WIDTHS,
  TEXT_SIZES,
} from "./matrix";
import { BROWSER, CHECKS_BUNDLE, RESULTS, SCREENS } from "./paths";
import type { FocusStop, Phrase } from "./pageChecks";
import { scenarios } from "./scenarios";
import type { Cell, Issue, RawIssue, Scenario, ScenarioResult } from "./types";

const list = (name: string) =>
  (process.env[name] ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
const wantedIds = list("AUDIT_SCENARIO");
const wantedAreas = list("AUDIT_AREA");
const wantedProfiles = list("AUDIT_PROFILE");
const wants = (profile: string) => !wantedProfiles.length || wantedProfiles.includes(profile);
for (const p of wantedProfiles)
  if (!PROFILES.some((known) => known === p))
    throw new Error(`AUDIT_PROFILE: ${p} is not one of ${PROFILES.join(", ")}`);

const selected = scenarios.filter(
  (s) =>
    (!wantedIds.length || wantedIds.some((id) => s.id.includes(id))) &&
    (!wantedAreas.length || wantedAreas.includes(s.area))
);

/** WebKit answers the media query of forced colours but keeps the author's colours. */
const hasForcedColors = BROWSER === "chromium";

const MAX_TAB_STOPS = 90;
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
const axeSource = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8"
);

/** Collects the findings of all cells; one entry per kind and element. */
class Findings {
  private readonly byKey = new Map<string, Issue & { amount: number; rank: number }>();
  cells = 0;
  constructor(private readonly scenario: Scenario) {}

  add(cell: Cell, raw: RawIssue[]) {
    const name = cellName(cell);
    // The example comes from an ordinary cell if there is one, not from the extreme text sizes.
    const rank = TEXT_SIZES[cell.profile] ? 1 : cell.profile === "zoom" ? 2 : 0;
    for (const issue of raw) {
      const key = [issue.kind, issue.selector, issue.other ?? ""].join("|");
      const amount = issue.amount ?? 0;
      let entry = this.byKey.get(key);
      if (!entry) {
        entry = {
          scenario: this.scenario.id,
          area: this.scenario.area,
          kind: issue.kind,
          selector: issue.selector,
          ...(issue.other ? { other: issue.other } : {}),
          text: issue.text ?? "",
          detail: issue.detail,
          worst: name,
          profiles: [],
          widths: [],
          locales: [],
          cells: [],
          amount,
          rank,
        };
        this.byKey.set(key, entry);
      } else if (rank < entry.rank || (rank === entry.rank && amount > entry.amount)) {
        Object.assign(entry, {
          detail: issue.detail,
          worst: name,
          text: issue.text ?? "",
          amount,
          rank,
        });
      }
      const push = <T>(values: T[], value: T) =>
        void (values.includes(value) || values.push(value));
      push(entry.profiles, cell.profile);
      push(entry.widths, cell.width);
      push(entry.locales, cell.locale);
      push(entry.cells, name);
    }
  }

  list(): Issue[] {
    return [...this.byKey.values()].map(({ amount: _amount, rank: _rank, ...issue }) => ({
      ...issue,
      widths: [...issue.widths].sort((a, b) => a - b),
    }));
  }
}

async function injectChecks(page: Page) {
  await page.evaluate(readFileSync(CHECKS_BUNDLE, "utf8"));
}

const overlayOf = (scenario: Scenario) => scenario.overlay ?? null;

async function measure(page: Page, cell: Cell, findings: Findings, overlay: string | null) {
  await page.setViewportSize({ width: cell.width, height: cell.height });
  const fontSize = TEXT_SIZES[cell.profile] ?? null;
  if (fontSize) await page.evaluate((px) => window.__checks.setBrowserFontSize(px), fontSize);
  await page.evaluate(() => window.__checks.settle());
  const options = { profile: cell.profile, overlay };
  findings.add(cell, await page.evaluate((o) => window.__checks.run(o), options));
  if (fontSize) await page.evaluate(() => window.__checks.setBrowserFontSize(null));
  findings.cells++;
}

async function layout(page: Page, scenario: Scenario, findings: Findings) {
  for (const cell of layoutCells(scenario.matrix ?? "full").filter((c) => wants(c.profile))) {
    const { profile } = cell;
    if (profile === "forced" && !hasForcedColors) continue;
    if (profile === "motion") await page.emulateMedia({ reducedMotion: "reduce" });
    if (profile === "forced") await page.emulateMedia({ forcedColors: "active" });
    await measure(page, cell, findings, overlayOf(scenario));
    if (profile === "motion" || profile === "forced")
      await page.emulateMedia({ reducedMotion: null, forcedColors: null });
  }
}

/** German sentences and their translation, for text that a state keeps in the old language. */
function leftoverPhrases(lang: string): Phrase[] {
  const found: Phrase[] = [];
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const visit = (de: ReturnType<typeof localeStrings>, other: ReturnType<typeof localeStrings>) => {
    if (typeof de === "string") {
      if (typeof other !== "string" || other === de) return;
      const parts = de.split(/\{\{\w+\}\}/);
      const part = [...parts].sort((a, b) => b.length - a.length)[0]!.trim();
      // Single words and short labels are rendered from the key and follow the language by themselves.
      if (part.length < 14 || !part.includes(" ")) return;
      const names = [...de.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]);
      found.push({
        part,
        pattern: parts.map(escape).join("(.+?)"),
        translation: other
          .replaceAll("$", "$$$$")
          .replace(/\{\{(\w+)\}\}/g, (_, name: string) => `$${names.indexOf(name) + 1}`),
      });
    } else if (typeof other === "object") {
      for (const [key, value] of Object.entries(de)) if (other[key]) visit(value, other[key]);
    }
  };
  visit(localeStrings(BASE_LOCALE), localeStrings(lang));
  // the longest first: a short sentence may be a part of a longer one
  return found.sort((a, b) => b.part.length - a.part.length);
}
const phraseCache = new Map<string, Phrase[]>();

/**
 * All other languages, switched in the loaded page so that the state stays. A page without any
 * component left (the crash screen) cannot be switched: it is opened again in each language.
 */
async function otherLocales(open: OpenPage, scenario: Scenario, findings: Findings) {
  let exchanged = 0;
  const sweep = async (page: Page, locale: string) => {
    for (const cell of localeCells(scenario.matrix ?? "full", locale))
      if (wants(cell.profile)) await measure(page, cell, findings, overlayOf(scenario));
  };
  const { page, context } = open;
  for (const locale of LOCALES) {
    if (!(await page.evaluate((l) => window.__checks.setLanguage(l), locale))) {
      const size = { width: 375, height: heightFor(375) };
      const again = await openScenario(context.browser()!, scenario, locale, size);
      await injectChecks(again.page);
      await sweep(again.page, locale);
      await again.context.close();
      continue;
    }
    const phrases = phraseCache.get(locale) ?? leftoverPhrases(locale);
    phraseCache.set(locale, phrases);
    const count = await page.evaluate((p) => window.__checks.translateLeftovers(p), phrases);
    exchanged = Math.max(exchanged, count);
    await sweep(page, locale);
    await page.evaluate(() => window.__checks.restoreGerman());
  }
  await page.evaluate((l) => window.__checks.setLanguage(l), BASE_LOCALE);
  return exchanged;
}

/** Rows of a list and generated ids share one name. */
const genericTarget = (target: string) =>
  target
    .replace(/[A-F0-9]{12}/g, "*")
    .replace(/:nth-child\(\d+\)/g, "")
    .replace(/#[^ ]*_r_[^ ]*/g, "#generated")
    .replace(/(["-])\d+(["\]])/g, "$1#$2");

async function axe(page: Page, scenario: Scenario, findings: Findings) {
  // axe waits with setTimeout, which stands still with the app's clock: give it the native one.
  await page.evaluate(
    `(function (setTimeout, clearTimeout) { ${axeSource} })(window.__audit.setTimeout, window.__audit.clearTimeout)`
  );
  const runs = [
    ...AXE_WIDTHS.map((width) => ({ width, forced: false })),
    { width: AXE_WIDTHS[0]!, forced: true },
  ];
  for (const { width, forced } of runs) {
    const cell: Cell = {
      profile: forced ? "axe-forced" : "axe",
      width,
      height: heightFor(width),
      locale: BASE_LOCALE,
    };
    if (forced && (scenario.matrix === "compact" || !hasForcedColors)) continue;
    await page.setViewportSize({ width, height: cell.height });
    if (forced) await page.emulateMedia({ forcedColors: "active" });
    await page.evaluate(() => window.__checks.settle());
    // In forced colours getComputedStyle still returns the author's colours on the system's
    // background: axe would report contrasts nobody sees. The screenshots show the real ones.
    const off = forced ? ["color-contrast"] : [];
    const results = await page.evaluate(
      async ([tags, disabled, overlay]) => {
        const { axe: engine } = window as unknown as {
          axe: { run: (context: Document | string, options: RunOptions) => Promise<AxeResults> };
        };
        const { violations } = await engine.run(overlay ?? document, {
          runOnly: { type: "tag", values: [...tags] },
          resultTypes: ["violations"],
          rules: Object.fromEntries(disabled.map((id) => [id, { enabled: false }])),
        });
        return violations.map((v) => ({
          id: v.id,
          impact: v.impact ?? "none",
          help: v.help,
          nodes: v.nodes.map((n) => ({
            target: n.target.join(" "),
            why: (n.failureSummary ?? "").split("\n").slice(1).join(" ").trim(),
            html: n.html,
          })),
        }));
      },
      [AXE_TAGS, off, overlayOf(scenario)] as const
    );
    if (forced) await page.emulateMedia({ forcedColors: null });
    findings.add(
      cell,
      results.flatMap((v) =>
        v.nodes.map((n) => ({
          kind: `axe${forced ? "-forced" : ""}:${v.id}`,
          selector: genericTarget(n.target),
          detail: `[${v.impact}] ${v.help}: ${n.why}`.slice(0, 400),
          text: n.html.slice(0, 160),
        }))
      )
    );
    findings.cells++;
  }
}

function orderIssues(stops: FocusStop[]): RawIssue[] {
  const issues: RawIssue[] = [];
  for (let i = 1; i < stops.length; i++) {
    const from = stops[i - 1]!;
    const to = stops[i]!;
    const sameColumn =
      Math.min(from.box.right, to.box.right) - Math.max(from.box.left, to.box.left) > 0;
    if (
      sameColumn &&
      to.scroller &&
      to.scroller === from.scroller &&
      to.box.bottom < from.box.top - 8
    )
      issues.push({
        kind: "focus-order",
        selector: to.selector,
        other: from.selector,
        detail: `Tab goes up by ${Math.round(from.box.top - to.box.top)}px in the same column`,
        text: `${from.text} -> ${to.text}`,
      });
  }
  return issues;
}

/** Tab through the whole view; then Escape for dialogs and menus. */
async function focusWalk(open: OpenPage, scenario: Scenario, findings: Findings) {
  const { page } = open;
  const all: string[] = [];
  // An open menu holds the focus itself; the page under it is walked in the other scenarios.
  for (const width of overlayOf(scenario) ? [] : [375, 1280]) {
    const cell: Cell = { profile: "focus", width, height: heightFor(width), locale: BASE_LOCALE };
    await page.setViewportSize({ width, height: cell.height });
    await page.evaluate(() => window.__checks.settle());
    await page.evaluate(() => window.__checks.startFocusWalk());
    const stops: FocusStop[] = [];
    const issues: RawIssue[] = [];
    let complete = false;
    let stuck = 0;
    while (stops.length < MAX_TAB_STOPS) {
      await page.keyboard.press("Tab");
      const stop = await page.evaluate(() => window.__checks.focusStop());
      if (stop.outsideDialog)
        issues.push({
          kind: "focus-leaves-dialog",
          selector: stop.selector,
          detail: "Tab reaches the page behind the modal dialog",
        });
      if (stop.repeated && stops.at(-1)?.selector === stop.selector && ++stuck > 2) {
        issues.push({
          kind: "focus-trap",
          selector: stop.selector,
          detail: "Tab does not move on",
        });
        break;
      }
      if (stop.isBody || stop.repeated) {
        complete = true;
        break;
      }
      if (stop.obscured) {
        // A toast hides whatever happens to scroll under it: one entry, not one per control.
        const toast = stop.obscured.includes("toast");
        issues.push({
          kind: toast ? "focus-obscured-by-toast" : "focus-obscured",
          selector: toast ? ".toast" : stop.selector,
          ...(toast ? {} : { other: stop.obscured }),
          detail: `the focused element is completely hidden: ${stop.selector}`,
          text: stop.text,
        });
      }
      stops.push(stop);
    }
    issues.push(
      ...orderIssues(stops),
      ...(await page.evaluate((c) => window.__checks.endFocusWalk(c), complete))
    );
    findings.add(cell, issues);
    findings.cells++;
    if (width === 375) all.push(...stops.map((s) => `${s.selector} "${s.text}"`));
  }

  const cell: Cell = { profile: "focus", width: 1280, height: 800, locale: BASE_LOCALE };
  const dialogs = () => page.locator("dialog[open]").count();
  const before = await dialogs();
  const { popup } = scenario;
  if (before === 0 && !popup) return all;
  await page.clock.resume();
  if (popup) await page.locator(popup.selector).locator("button, a, [tabindex]").first().focus();
  await page.keyboard.press("Escape");
  const closed = await expect
    .poll(
      async () => (popup ? await page.locator(popup.selector).count() : (await dialogs()) - before),
      {
        timeout: 1500,
      }
    )
    .toBeLessThan(popup ? 1 : 0)
    .then(
      () => true,
      () => false
    );
  const name = popup?.selector ?? "dialog";
  if (!closed) {
    findings.add(cell, [
      { kind: "escape-does-not-close", selector: name, detail: "still open after Escape" },
    ]);
  } else {
    await page.evaluate(() => window.__checks.settle());
    const focus = popup
      ? {
          returned: await page
            .locator(popup.trigger)
            .first()
            .evaluate((el) => el === document.activeElement),
          now: await page.evaluate(() => document.activeElement?.className ?? ""),
          opener: popup.trigger,
        }
      : await page.evaluate(() => window.__checks.focusAfterClose());
    if (!focus.returned)
      findings.add(cell, [
        {
          kind: "focus-not-returned",
          selector: name,
          detail: `focus is on ${focus.now || "body"}, the opener was ${focus.opener}`,
        },
      ]);
  }
  return all;
}

/** Does text grow with the font size set in the browser (root font size)? */
async function rootFontSize(page: Page): Promise<[Cell, RawIssue[]]> {
  const { total, fixed } = await page.evaluate(() => window.__checks.textIgnoringFontSize());
  const cell: Cell = { profile: "text200", width: 375, height: 740, locale: BASE_LOCALE };
  if (!fixed.length) return [cell, []];
  const detail =
    `${fixed.length} of ${total} text elements keep their size when the root font size is 200 %: ` +
    [...new Set(fixed)].slice(0, 5).join(", ");
  return [cell, [{ kind: "text-ignores-browser-font-size", selector: "html", detail }]];
}

async function screenshots(page: Page, scenario: Scenario) {
  await page.setViewportSize({ width: 375, height: heightFor(375) });
  if (hasForcedColors) {
    await page.emulateMedia({ forcedColors: "active" });
    await page.evaluate(() => window.__checks.settle());
    await page.screenshot({ path: join(SCREENS, `${scenario.id}-375-forced.png`) });
    await page.emulateMedia({ forcedColors: null });
  }
  for (const width of SCREEN_WIDTHS) {
    await page.setViewportSize({ width, height: heightFor(width) });
    await page.evaluate(() => window.__checks.settle());
    await page.screenshot({ path: join(SCREENS, `${scenario.id}-${width}.png`) });
  }
}

/** The app scrolls inside <main>, so a page screenshot shows one screen: this one shows it all. */
async function longScreenshot(page: Page, scenario: Scenario) {
  const height = await page.evaluate(() => {
    const main = document.querySelector("main");
    return main && !document.querySelector("dialog[open]")
      ? main.scrollHeight + main.getBoundingClientRect().top
      : 0;
  });
  if (height <= heightFor(375)) return;
  await page.setViewportSize({ width: 375, height: Math.min(Math.ceil(height), 6000) });
  await page.evaluate(() => window.__checks.settle());
  await page.screenshot({ path: join(SCREENS, `${scenario.id}-375-long.png`) });
}

for (const scenario of selected) {
  test(`${scenario.area} › ${scenario.id}`, async ({ browser }) => {
    const started = Date.now();
    const findings = new Findings(scenario);
    const result: ScenarioResult = {
      id: scenario.id,
      area: scenario.area,
      title: scenario.title,
      path: scenario.path,
      matrix: scenario.matrix ?? "full",
      status: "not-reached",
      seconds: 0,
      phases: {},
      cells: 0,
      exchangedTexts: 0,
      focusStops: [],
      unmockedRequests: [],
      issues: [],
    };
    let open: OpenPage | undefined;
    const failure = join(SCREENS, `${scenario.id}-FAILED.png`);
    rmSync(failure, { force: true });
    try {
      const phase = async (name: string, run: () => Promise<unknown>) => {
        const from = Date.now();
        await run();
        result.phases[name] = Math.round((Date.now() - from) / 100) / 10;
      };
      const viewport = { width: 375, height: heightFor(375) };
      const from = Date.now();
      open = await openScenario(browser, scenario, BASE_LOCALE, viewport);
      result.phases.open = Math.round((Date.now() - from) / 100) / 10;
      const { page } = open;
      const loaded = open;
      await injectChecks(page);
      // first of all: a screenshot makes WebKit apply all styles afresh
      const start: Cell = { profile: "open", ...viewport, locale: BASE_LOCALE };
      findings.add(start, await page.evaluate(() => window.__checks.staleStyles()));
      if (wants("screens"))
        await phase("screens", async () => {
          await screenshots(page, scenario);
          await page.setViewportSize(viewport);
          await page.evaluate(() => window.__checks.settle());
          await longScreenshot(page, scenario);
        });
      if (wants("text200")) findings.add(...(await rootFontSize(page)));
      await phase("layout", () => layout(page, scenario, findings));
      if (wants("axe")) await phase("axe", () => axe(page, scenario, findings));
      if (localeCells(scenario.matrix ?? "full", BASE_LOCALE).some((c) => wants(c.profile)))
        await phase("locales", async () => {
          result.exchangedTexts = await otherLocales(loaded, scenario, findings);
        });
      if (wants("focus"))
        await phase("focus", async () => {
          result.focusStops = await focusWalk(loaded, scenario, findings);
        });
      result.status = "audited";
    } catch (error) {
      result.error = error instanceof Error ? error.message : String(error);
      const failed =
        open ??
        (typeof error === "object" && error && "open" in error ? (error.open as OpenPage) : null);
      open = failed ?? undefined;
      await failed?.page.screenshot({ path: failure }).catch(() => undefined);
      throw error;
    } finally {
      result.unmockedRequests = [...(open?.unmocked ?? [])];
      result.issues = findings.list();
      result.cells = findings.cells;
      result.seconds = Math.round((Date.now() - started) / 100) / 10;
      writeFileSync(join(RESULTS, `${scenario.id}.json`), JSON.stringify(result, null, 1));
      await open?.context.close();
    }
  });
}
