import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useRestartWait } from "../../src/hooks/useRestartWait";
import * as diagnostics from "../../src/api/diagnostics";

const report = (reachable: boolean) =>
  ({ findings: [{ code: reachable ? "reachable.ok" : "reachable.no" }] }) as Awaited<
    ReturnType<typeof diagnostics.getDeviceDiagnosis>
  >;

const seconds = async (n: number) => {
  for (let i = 0; i < n; i++) await act(() => vi.advanceTimersByTimeAsync(1000));
};

describe("useRestartWait", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("ends with done only after the speaker was gone and answers again", async () => {
    const answers = [true, true, false, false, true];
    vi.spyOn(diagnostics, "getDeviceDiagnosis").mockImplementation(async () =>
      report(answers.shift() ?? true)
    );
    const onEnd = vi.fn();
    const { result } = renderHook(() => useRestartWait(true, "D1", onEnd));

    await seconds(6); // polls at 3 s and 6 s: still answering
    expect(onEnd).not.toHaveBeenCalled();
    await seconds(3); // gone
    expect(result.current).toBe(true);
    expect(onEnd).not.toHaveBeenCalled();
    await seconds(6); // back
    expect(onEnd).toHaveBeenCalledExactlyOnceWith("done");
  });

  it("ends with timeout after 4 minutes without an outage that ended", async () => {
    vi.spyOn(diagnostics, "getDeviceDiagnosis").mockRejectedValue(new Error("OCT down"));
    const onEnd = vi.fn();
    renderHook(() => useRestartWait(true, "D1", onEnd));
    await seconds(239);
    expect(onEnd).not.toHaveBeenCalled();
    await seconds(1);
    expect(onEnd).toHaveBeenCalledExactlyOnceWith("timeout");
  });

  it("does nothing while inactive", async () => {
    const spy = vi.spyOn(diagnostics, "getDeviceDiagnosis");
    renderHook(() => useRestartWait(false, "D1", vi.fn()));
    await seconds(10);
    expect(spy).not.toHaveBeenCalled();
  });
});
