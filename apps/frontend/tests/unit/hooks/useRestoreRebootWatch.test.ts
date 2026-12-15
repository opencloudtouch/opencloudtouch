/**
 * REC-06: the reboot that ends a restore is observed from the moment the restore request is sent,
 * not only once the verification step mounts.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

const listeners: Array<(data: { connection_state: string }) => void> = [];
const unsubscribe = vi.fn();
vi.mock("../../../src/contexts/DeviceEventContext", () => ({
  useDeviceEventContext: () => ({
    subscribe: (type: string, _id: string, cb: (data: { connection_state: string }) => void) => {
      if (type === "connection") listeners.push(cb);
      return unsubscribe;
    },
    connected: true,
  }),
}));

import { useRestoreRebootWatch } from "../../../src/hooks/useRestoreRebootWatch";

function emit(state: string) {
  act(() => listeners.at(-1)?.({ connection_state: state }));
}

describe("useRestoreRebootWatch", () => {
  beforeEach(() => {
    listeners.length = 0;
    unsubscribe.mockReset();
  });

  it("does not watch before a restore was sent", () => {
    const { result } = renderHook(() => useRestoreRebootWatch("AABBCC", 0));
    expect(listeners).toHaveLength(0);
    expect(result.current).toEqual({ offlineSeen: false, backOnline: false });
  });

  it("records offline and back online once the request is sent", () => {
    const { result } = renderHook(() => useRestoreRebootWatch("AABBCC", 1000));
    emit("connected"); // connected before any offline is not a reboot
    expect(result.current).toEqual({ offlineSeen: false, backOnline: false });
    emit("reconnecting");
    expect(result.current).toEqual({ offlineSeen: true, backOnline: false });
    emit("connected");
    expect(result.current).toEqual({ offlineSeen: true, backOnline: true });
  });

  it("starts over for a new restore run", () => {
    const { result, rerender } = renderHook(({ run }) => useRestoreRebootWatch("AABBCC", run), {
      initialProps: { run: 1000 },
    });
    emit("disconnected");
    expect(result.current.offlineSeen).toBe(true);
    rerender({ run: 2000 });
    expect(unsubscribe).toHaveBeenCalled();
    expect(result.current).toEqual({ offlineSeen: false, backOnline: false });
  });
});
