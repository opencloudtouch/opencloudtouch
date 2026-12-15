/**
 * Is OCT reachable from this browser? One small store, fed by three signals:
 *  - every API request (a transport failure, or a gateway error without an OCT error body, is the
 *    earliest sign that the server is gone; any answer proves it is there),
 *  - the browser's own `offline` / `online` events,
 *  - the probe on /health that runs while the server counts as unreachable.
 * The live event stream (useDeviceEvents) reports separately; the banner shows either problem.
 */
import { useSyncExternalStore } from "react";

/** "checking": a failure was seen, probes run. "gaveup": nothing came back for a while. */
export type ReachabilityPhase = "ok" | "checking" | "gaveup";

export interface ReachabilitySnapshot {
  phase: ReachabilityPhase;
  /** The browser itself reports no network (navigator.onLine). */
  offline: boolean;
}

/** Without any answer for this long the page offers "Connect now". */
export const GIVE_UP_AFTER_MS = 10_000;
export const PROBE_INTERVAL_MS = 3000;
const PROBE_TIMEOUT_MS = 3000;

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "";
const HEALTH_URL = "/health";

let snapshot: ReachabilitySnapshot = {
  phase: "ok",
  offline: typeof navigator !== "undefined" && navigator.onLine === false,
};
const listeners = new Set<() => void>();
const recoveredHandlers = new Set<() => void>();
let giveUpTimer: ReturnType<typeof setTimeout> | undefined;
let probeTimer: ReturnType<typeof setTimeout> | undefined;
let probing = false;
/** The browser's own fetch: the probe must not report into the store it feeds. */
let rawFetch: typeof fetch | undefined;

function update(next: Partial<ReachabilitySnapshot>) {
  const merged = { ...snapshot, ...next };
  if (merged.phase === snapshot.phase && merged.offline === snapshot.offline) return;
  snapshot = merged;
  for (const l of listeners) l();
}

export function getReachability(): ReachabilitySnapshot {
  return snapshot;
}

export function subscribeReachability(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Runs once each time the server is reachable again after a failure. */
export function onRecovered(handler: () => void): () => void {
  recoveredHandlers.add(handler);
  return () => recoveredHandlers.delete(handler);
}

export function useReachability(): ReachabilitySnapshot {
  return useSyncExternalStore(subscribeReachability, getReachability, getReachability);
}

function recover() {
  clearTimeout(giveUpTimer);
  clearTimeout(probeTimer);
  giveUpTimer = probeTimer = undefined;
  const wasDown = snapshot.phase !== "ok";
  update({ phase: "ok" });
  if (wasDown) for (const h of recoveredHandlers) h();
}

function scheduleProbe(delay: number) {
  clearTimeout(probeTimer);
  probeTimer = setTimeout(() => void probe(), delay);
}

async function probe() {
  if (probing || !rawFetch) return;
  probing = true;
  try {
    const res = await rawFetch(HEALTH_URL, {
      cache: "no-store",
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    if (isGatewayFailure(res)) throw new Error("gateway");
    probing = false;
    recover();
  } catch {
    probing = false;
    if (snapshot.phase !== "ok") scheduleProbe(PROBE_INTERVAL_MS);
  }
}

/** A request failed without an answer from OCT: start checking. */
export function reportFailure(): void {
  if (snapshot.phase === "ok") {
    update({ phase: "checking" });
    giveUpTimer = setTimeout(() => update({ phase: "gaveup" }), GIVE_UP_AFTER_MS);
    scheduleProbe(0);
  }
}

/** OCT answered a request. */
export function reportSuccess(): void {
  if (snapshot.phase !== "ok") recover();
}

/** The user asked for it ("Connect now"): probe at once. */
export function probeNow(): void {
  if (snapshot.phase !== "ok") scheduleProbe(0);
}

/** 502/504 from a proxy in front of OCT carry no OCT error body (OCT's own errors are JSON). */
export function isGatewayFailure(res: Response): boolean {
  return (
    (res.status === 502 || res.status === 504) &&
    !(res.headers.get("content-type") ?? "").includes("json")
  );
}

function isApiRequest(input: RequestInfo | URL): boolean {
  let raw: string;
  if (typeof input === "string") raw = input;
  else raw = input instanceof URL ? input.href : input.url;
  try {
    const url = new URL(raw, globalThis.location?.href);
    const here = globalThis.location?.href;
    const base = new URL(API_BASE_URL || "/", here).origin;
    return url.origin === base && (url.pathname.startsWith("/api/") || url.pathname === HEALTH_URL);
  } catch {
    return false;
  }
}

let installed = false;

/**
 * Wraps window.fetch once, so every API call reports whether OCT answered. The wrapper changes no
 * request and no response; it only observes. Remove it when all calls go through apiFetch
 * (docs/plans/plan-later.md).
 */
export function installReachability(): void {
  if (installed) return;
  installed = true;
  const original = window.fetch.bind(window);
  rawFetch = original;
  window.fetch = async (input, init) => {
    if (!isApiRequest(input)) return original(input, init);
    try {
      const res = await original(input, init);
      if (isGatewayFailure(res)) reportFailure();
      else reportSuccess();
      return res;
    } catch (err) {
      if (err instanceof TypeError) reportFailure();
      throw err;
    }
  };
  window.addEventListener("offline", () => {
    update({ offline: true });
    reportFailure();
  });
  window.addEventListener("online", () => {
    update({ offline: false });
    if (snapshot.phase !== "ok") scheduleProbe(0);
  });
}

/** For tests: forget all state and timers. */
export function resetReachabilityForTests(): void {
  clearTimeout(giveUpTimer);
  clearTimeout(probeTimer);
  giveUpTimer = probeTimer = undefined;
  probing = false;
  snapshot = { phase: "ok", offline: false };
  recoveredHandlers.clear();
}

/** For tests: the probe uses this instead of the browser's fetch. */
export function setProbeFetchForTests(f: typeof fetch): void {
  rawFetch = f;
}
