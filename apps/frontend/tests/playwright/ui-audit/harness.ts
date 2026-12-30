/** Opens the app in a scenario: mocked API, controllable live streams, a clock the audit can stop. */
import { readFileSync } from "node:fs";
import { devices, type Browser, type BrowserContext, type Page } from "@playwright/test";
import type { Ctx, Handler, Mocks, Reply, Scenario } from "./types";
import { defaultMocks, NOW } from "./fixtures";
import { BROWSER } from "./paths";

type Json = string | { [key: string]: Json };
const localeCache = new Map<string, Json>();

export function localeStrings(locale: string): Json {
  let strings = localeCache.get(locale);
  if (strings === undefined) {
    strings = JSON.parse(readFileSync(`src/i18n/locales/${locale}.json`, "utf8")) as Json;
    localeCache.set(locale, strings);
  }
  return strings;
}

function translate(locale: string, key: string, params: Record<string, string | number> = {}) {
  let node: Json | undefined = localeStrings(locale);
  for (const part of key.split(".")) node = typeof node === "object" ? node[part] : undefined;
  if (typeof node !== "string") throw new Error(`no text for ${key} in ${locale}`);
  return node.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name] ?? ""));
}

const toRegExp = (pattern: string) =>
  new RegExp(
    `^${pattern
      .split("*")
      .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .join("[^/]+")}$`
  );

/** Runs in the page before the app: keeps the native timers and replaces EventSource. */
function installPageHooks(lang: string) {
  localStorage.setItem("oct-lang", lang);
  type Handler = (event: unknown) => void;
  const streams: FakeEventSource[] = [];
  const pending: { url: string; type: string; data: string }[] = [];
  let down = false;
  class FakeEventSource {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSED = 2;
    readyState = 0;
    onopen: Handler | null = null;
    onerror: Handler | null = null;
    private readonly handlers = new Map<string, Set<Handler>>();
    constructor(readonly url: string) {
      streams.push(this);
      queueMicrotask(() => {
        if (down) return this.onerror?.(new Event("error"));
        this.readyState = 1;
        this.onopen?.(new Event("open"));
        for (const e of pending.splice(0)) this.receive(e.url, e.type, e.data);
      });
    }
    addEventListener(type: string, handler: Handler) {
      const set = this.handlers.get(type) ?? new Set<Handler>();
      this.handlers.set(type, set.add(handler));
    }
    removeEventListener(type: string, handler: Handler) {
      this.handlers.get(type)?.delete(handler);
    }
    receive(url: string, type: string, data: string) {
      if (this.readyState !== 1 || !this.url.includes(url)) return false;
      const event = new MessageEvent(type, { data });
      this.handlers.get(type)?.forEach((h) => h(event));
      if (type === "error") this.onerror?.(event);
      return true;
    }
    fail() {
      this.onerror?.(new Event("error"));
    }
    close() {
      this.readyState = 2;
    }
  }
  const openers: Element[] = [];
  const showModal = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    if (document.activeElement) openers.push(document.activeElement);
    showModal.call(this);
  };
  const audit = {
    // the app's clock is a fake one the audit stops; the checks need real time
    setTimeout: window.setTimeout.bind(window),
    clearTimeout: window.clearTimeout.bind(window),
    raf: window.requestAnimationFrame.bind(window),
    openers,
    emit(url: string, type: string, data: unknown) {
      const text = JSON.stringify(data);
      const sent = streams.map((s) => s.receive(url, type, text)).some(Boolean);
      if (!sent) pending.push({ url, type, data: text });
    },
    drop() {
      down = true;
      streams.forEach((s) => s.fail());
    },
  };
  Object.assign(window, { EventSource: FakeEventSource, __audit: audit });
}

export interface OpenPage {
  context: BrowserContext;
  page: Page;
  ctx: Ctx;
  unmocked: Set<string>;
}

async function routeRequests(page: Page, mocks: () => Mocks[], unmocked: Set<string>) {
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const local = url.hostname === "localhost";
    const path = local ? url.pathname : `${url.origin}${url.pathname}`;
    const key = `${request.method()} ${path}`;
    let handler: Handler | undefined;
    for (const set of mocks()) {
      const match = Object.keys(set).find((k) => k === key || toRegExp(k).test(key));
      if (match !== undefined) {
        handler = set[match];
        break;
      }
    }
    if (handler === undefined) {
      if (local && !/^\/(api|health|bmx)(\/|$)/.test(url.pathname)) return route.continue();
      unmocked.add(key);
      return route.fulfill({ status: 404, json: { detail: "not mocked", status: 404 } });
    }
    const reply: Reply = typeof handler === "function" ? handler(request) : handler;
    if (reply === "hang") return; // stays open until the page closes
    if (reply === "abort") return route.abort("connectionrefused");
    const status = reply.status ?? 200;
    // a request the app gave up on is already closed: nothing to answer
    if ("json" in reply) return route.fulfill({ status, json: reply.json }).catch(() => undefined);
    return route
      .fulfill({ status, body: reply.body, contentType: reply.contentType })
      .catch(() => undefined);
  });
}

/**
 * Stops the app's clock a moment from now. It runs on until the command arrives, which takes longer
 * on a busy machine: then try again with more room, but keep it short, some states end after 1.5 s.
 */
async function stopClock(page: Page) {
  for (const room of [100, 300, 800]) {
    const at = await page.evaluate((ms) => Date.now() + ms, room);
    const stopped = await page.clock.pauseAt(at).then(
      () => true,
      () => false
    );
    if (stopped) return;
  }
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 2000));
}

/**
 * WebKit is audited as an iPhone: touch and the mobile viewport. AUDIT_DPR=3 adds its pixel ratio,
 * which doubles the run time.
 */
const iPhone = () => {
  const { userAgent, isMobile, hasTouch } = devices["iPhone 14"]!;
  return {
    userAgent,
    isMobile,
    hasTouch,
    deviceScaleFactor: Number(process.env.AUDIT_DPR ?? 1),
  };
};

/** Loads the scenario in one language and brings it into its state; the app's clock is stopped. */
export async function openScenario(
  browser: Browser,
  scenario: Scenario,
  lang: string,
  size: { width: number; height: number }
): Promise<OpenPage> {
  const context = await browser.newContext({
    ...(BROWSER === "webkit" ? iPhone() : {}),
    viewport: size,
    locale: "de-DE",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const overrides: Mocks[] = [scenario.mocks ?? {}, defaultMocks];
  const unmocked = new Set<string>();
  // On the context, before the clock: WebKit runs those scripts first, and the hooks keep the native timers.
  await context.addInitScript(installPageHooks, lang);
  await page.clock.install({ time: NOW });
  await routeRequests(page, () => overrides, unmocked);

  const emit = (url: string, type: string, data: unknown) =>
    page.evaluate(([u, k, d]) => window.__audit.emit(u, k, d), [url, type, data] as const);
  const ctx: Ctx = {
    page,
    mock: (mocks) => void overrides.unshift(mocks),
    emit: (type, data) => emit("/api/events/", type, data),
    discover: (type, data) => emit("/discover/", type, data),
    dropStream: () => page.evaluate(() => window.__audit.drop()),
    advance: async (seconds) => {
      // one second at a time: each answer reaches the app before its next timer fires
      for (let i = 0; i < seconds; i++) {
        await page.clock.runFor(1000);
        if (seconds <= 30) await page.evaluate(() => undefined);
      }
    },
    t: (key, params) => translate(lang, key, params),
  };
  try {
    await page.goto(scenario.path);
    await scenario.actions?.(ctx);
    await scenario.ready(ctx);
    // Slides run on the app's clock, frame by frame: let them end, then stop toasts, polls and
    // give-up timers, so every cell measures the same state.
    await page.clock.runFor(600);
    await stopClock(page);
    await scenario.ready(ctx);
  } catch (error) {
    await context.setOffline(false);
    throw Object.assign(error instanceof Error ? error : new Error(String(error)), {
      open: { context, page, ctx, unmocked } satisfies OpenPage,
    });
  }
  return { context, page, ctx, unmocked };
}
