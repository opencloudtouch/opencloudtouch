import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getReachability,
  GIVE_UP_AFTER_MS,
  installReachability,
  isGatewayFailure,
  onRecovered,
  PROBE_INTERVAL_MS,
  probeNow,
  reportFailure,
  reportSuccess,
  resetReachabilityForTests,
  setProbeFetchForTests,
} from "../../src/reachability/reachability";

const res = (status: number, type = "application/json") =>
  new Response("{}", { status, headers: { "content-type": type } });

describe("reachability store", () => {
  let probe: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    resetReachabilityForTests();
    probe = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    setProbeFetchForTests(probe as unknown as typeof fetch);
  });
  afterEach(() => {
    resetReachabilityForTests();
    vi.useRealTimers();
  });

  it("a failure starts checking and probes at once", async () => {
    reportFailure();
    expect(getReachability().phase).toBe("checking");
    await vi.advanceTimersByTimeAsync(0);
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it("gives up after 10 s without an answer and keeps probing", async () => {
    reportFailure();
    await vi.advanceTimersByTimeAsync(GIVE_UP_AFTER_MS + 100);
    expect(getReachability().phase).toBe("gaveup");
    const before = probe.mock.calls.length;
    await vi.advanceTimersByTimeAsync(PROBE_INTERVAL_MS * 2);
    expect(probe.mock.calls.length).toBeGreaterThan(before);
  });

  it("a successful probe recovers once and tells the listeners", async () => {
    const recovered = vi.fn();
    onRecovered(recovered);
    reportFailure();
    await vi.advanceTimersByTimeAsync(0);
    probe.mockResolvedValue(res(200));
    await vi.advanceTimersByTimeAsync(PROBE_INTERVAL_MS);
    expect(getReachability().phase).toBe("ok");
    expect(recovered).toHaveBeenCalledTimes(1);
    // no give-up timer is left behind
    await vi.advanceTimersByTimeAsync(GIVE_UP_AFTER_MS * 2);
    expect(getReachability().phase).toBe("ok");
  });

  it("any answered request recovers", () => {
    reportFailure();
    reportSuccess();
    expect(getReachability().phase).toBe("ok");
  });

  it("repeated failures start one probe loop, not many", async () => {
    for (let i = 0; i < 5; i++) reportFailure();
    await vi.advanceTimersByTimeAsync(0);
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it("probeNow probes at once while unreachable, and does nothing while reachable", async () => {
    probeNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(probe).not.toHaveBeenCalled();
    reportFailure();
    await vi.advanceTimersByTimeAsync(0);
    probeNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(probe).toHaveBeenCalledTimes(2);
  });

  it("a gateway error without an OCT error body counts as no answer", () => {
    expect(isGatewayFailure(res(502, "text/html"))).toBe(true);
    expect(isGatewayFailure(res(504, "text/html"))).toBe(true);
    expect(isGatewayFailure(res(502))).toBe(false);
    expect(isGatewayFailure(res(500, "text/html"))).toBe(false);
    expect(isGatewayFailure(res(503))).toBe(false);
  });
});

describe("fetch observer", () => {
  const original = vi.fn();

  beforeAll(() => {
    window.fetch = original as unknown as typeof fetch;
    installReachability();
  });
  beforeEach(() => {
    vi.useFakeTimers();
    resetReachabilityForTests();
    setProbeFetchForTests(vi.fn().mockRejectedValue(new TypeError("down")) as never);
    original.mockReset();
  });
  afterEach(() => {
    resetReachabilityForTests();
    vi.useRealTimers();
  });

  it("a network failure of an API call is reported and still thrown", async () => {
    original.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(fetch("/api/devices")).rejects.toThrow("Failed to fetch");
    expect(getReachability().phase).toBe("checking");
  });

  it("an HTTP error is an answer: reachable", async () => {
    original.mockResolvedValue(res(500));
    await fetch("/api/devices");
    expect(getReachability().phase).toBe("ok");
  });

  it("an aborted request says nothing about the server", async () => {
    original.mockRejectedValue(new DOMException("aborted", "AbortError"));
    await expect(fetch("/api/devices")).rejects.toThrow();
    expect(getReachability().phase).toBe("ok");
  });

  it("requests to other hosts are not observed", async () => {
    original.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(fetch("https://example.org/api/x")).rejects.toThrow();
    await expect(fetch("/assets/app.js")).rejects.toThrow();
    expect(getReachability().phase).toBe("ok");
  });

  it("returns the response untouched", async () => {
    const r = res(200);
    original.mockResolvedValue(r);
    await expect(fetch("/health")).resolves.toBe(r);
  });
});
