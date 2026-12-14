/**
 * Tests for useDeviceEvents hook — SSE connection and event distribution.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useDeviceEvents } from "../../../src/hooks/useDeviceEvents";

// Controllable EventSource mock that actually tracks listeners
class ControllableEventSource {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;

  static instances: ControllableEventSource[] = [];

  url: string;
  readyState = ControllableEventSource.CONNECTING;
  onopen: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  close = vi.fn(() => {
    this.readyState = ControllableEventSource.CLOSED;
  });
  dispatchEvent = vi.fn();

  private listeners: Record<string, ((e: MessageEvent) => void)[]> = {};

  constructor(url: string) {
    this.url = url;
    ControllableEventSource.instances.push(this);
  }

  addEventListener(type: string, handler: (e: MessageEvent) => void) {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(handler);
  }

  removeEventListener(type: string, handler: (e: MessageEvent) => void) {
    if (this.listeners[type]) {
      this.listeners[type] = this.listeners[type].filter((h) => h !== handler);
    }
  }

  /** Simulate an SSE event */
  emit(type: string, data: string) {
    const event = { data } as MessageEvent;
    for (const handler of this.listeners[type] || []) {
      handler(event);
    }
  }

  /** Simulate connection open */
  simulateOpen() {
    this.readyState = ControllableEventSource.OPEN;
    if (this.onopen) this.onopen(new Event("open"));
  }

  /** Simulate a broken stream the browser retries by itself (readyState CONNECTING) */
  simulateRetry() {
    this.readyState = ControllableEventSource.CONNECTING;
    if (this.onerror) this.onerror(new Event("error"));
  }

  /** Simulate a fatal error: the browser gave up (readyState CLOSED) */
  simulateError() {
    this.readyState = ControllableEventSource.CLOSED;
    if (this.onerror) this.onerror(new Event("error"));
  }
}

describe("useDeviceEvents", () => {
  let originalEventSource: typeof EventSource;

  beforeEach(() => {
    originalEventSource = global.EventSource;
    ControllableEventSource.instances = [];
    (global as Record<string, unknown>).EventSource = ControllableEventSource;
  });

  afterEach(() => {
    (global as Record<string, unknown>).EventSource = originalEventSource;
  });

  it("connects to SSE endpoint on mount", () => {
    const { unmount } = renderHook(() => useDeviceEvents());
    expect(ControllableEventSource.instances).toHaveLength(1);
    expect(ControllableEventSource.instances[0]!.url).toContain("/api/events/device-stream");
    unmount();
  });

  it("closes EventSource on unmount", () => {
    const { unmount } = renderHook(() => useDeviceEvents());
    const es = ControllableEventSource.instances[0];
    unmount();
    expect(es!.close).toHaveBeenCalled();
  });

  it("registers listeners for all event types", () => {
    const { result, unmount } = renderHook(() => useDeviceEvents());
    const es = ControllableEventSource.instances[0];

    // For each event type, subscribe an observable callback and dispatch a
    // synthetic SSE event of that type through the mock EventSource. If the
    // hook hadn't registered a listener for the type, the callback would
    // never fire and this would fail — no inspection of the mock's
    // internal listener map required.
    for (const type of ["volume", "now_playing", "presets", "zone", "connection"] as const) {
      const callback = vi.fn();
      act(() => {
        result.current.subscribe(type, "DEVICE_001", callback);
      });

      act(() => {
        es!.emit(type, JSON.stringify({ device_id: "DEVICE_001" }));
      });

      expect(callback).toHaveBeenCalledTimes(1);
      expect(callback).toHaveBeenCalledWith(expect.objectContaining({ device_id: "DEVICE_001" }));
    }
    unmount();
  });

  it("dispatches source_error to subscribers", () => {
    const { result, unmount } = renderHook(() => useDeviceEvents());
    const es = ControllableEventSource.instances[0];
    const callback = vi.fn();
    act(() => {
      result.current.subscribe("source_error", "DEVICE_001", callback);
    });
    act(() => {
      es!.emit("source_error", JSON.stringify({ device_id: "DEVICE_001", code: "1005" }));
    });
    expect(callback).toHaveBeenCalledWith(
      expect.objectContaining({ device_id: "DEVICE_001", code: "1005" })
    );
    unmount();
  });

  it("dispatches volume events to matching subscribers", () => {
    const { result, unmount } = renderHook(() => useDeviceEvents());
    const es = ControllableEventSource.instances[0];

    const callback = vi.fn();
    act(() => {
      result.current.subscribe("volume", "DEVICE_001", callback);
    });

    // Emit a volume event
    act(() => {
      es!.emit(
        "volume",
        JSON.stringify({ device_id: "DEVICE_001", actual: 42, target: 42, muted: false })
      );
    });

    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith(
      expect.objectContaining({ device_id: "DEVICE_001", actual: 42 })
    );
    unmount();
  });

  it("does not dispatch events for non-matching device", () => {
    const { result, unmount } = renderHook(() => useDeviceEvents());
    const es = ControllableEventSource.instances[0];

    const callback = vi.fn();
    act(() => {
      result.current.subscribe("volume", "DEVICE_001", callback);
    });

    // Emit event for different device
    act(() => {
      es!.emit(
        "volume",
        JSON.stringify({ device_id: "DEVICE_999", actual: 10, target: 10, muted: false })
      );
    });

    expect(callback).not.toHaveBeenCalled();
    unmount();
  });

  it("does not dispatch events for non-matching event type", () => {
    const { result, unmount } = renderHook(() => useDeviceEvents());
    const es = ControllableEventSource.instances[0];

    const callback = vi.fn();
    act(() => {
      result.current.subscribe("volume", "DEVICE_001", callback);
    });

    // Emit now_playing event (not volume)
    act(() => {
      es!.emit("now_playing", JSON.stringify({ device_id: "DEVICE_001", source: "TUNEIN" }));
    });

    expect(callback).not.toHaveBeenCalled();
    unmount();
  });

  it("unsubscribe stops receiving events", () => {
    const { result, unmount } = renderHook(() => useDeviceEvents());
    const es = ControllableEventSource.instances[0];

    const callback = vi.fn();
    let unsub: () => void;
    act(() => {
      unsub = result.current.subscribe("volume", "DEVICE_001", callback);
    });

    // First event — should receive
    act(() => {
      es!.emit(
        "volume",
        JSON.stringify({ device_id: "DEVICE_001", actual: 30, target: 30, muted: false })
      );
    });
    expect(callback).toHaveBeenCalledTimes(1);

    // Unsubscribe
    act(() => {
      unsub();
    });

    // Second event — should NOT receive
    act(() => {
      es!.emit(
        "volume",
        JSON.stringify({ device_id: "DEVICE_001", actual: 50, target: 50, muted: false })
      );
    });
    expect(callback).toHaveBeenCalledTimes(1); // still 1
    unmount();
  });

  it("supports multiple subscribers for different devices", () => {
    const { result, unmount } = renderHook(() => useDeviceEvents());
    const es = ControllableEventSource.instances[0];

    const cb1 = vi.fn();
    const cb2 = vi.fn();
    act(() => {
      result.current.subscribe("volume", "DEV_A", cb1);
      result.current.subscribe("volume", "DEV_B", cb2);
    });

    act(() => {
      es!.emit(
        "volume",
        JSON.stringify({ device_id: "DEV_A", actual: 10, target: 10, muted: false })
      );
    });

    expect(cb1).toHaveBeenCalledTimes(1);
    expect(cb2).not.toHaveBeenCalled();

    act(() => {
      es!.emit(
        "volume",
        JSON.stringify({ device_id: "DEV_B", actual: 20, target: 20, muted: true })
      );
    });

    expect(cb1).toHaveBeenCalledTimes(1);
    expect(cb2).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("handles malformed SSE data gracefully", () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { result, unmount } = renderHook(() => useDeviceEvents());
    const es = ControllableEventSource.instances[0];

    const callback = vi.fn();
    act(() => {
      result.current.subscribe("volume", "DEVICE_001", callback);
    });

    // Emit malformed JSON
    act(() => {
      es!.emit("volume", "not-json{{{");
    });

    expect(callback).not.toHaveBeenCalled();
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
    unmount();
  });

  it("re-creates the EventSource after the browser closed it", () => {
    vi.useFakeTimers();
    try {
      const { unmount } = renderHook(() => useDeviceEvents());
      act(() => ControllableEventSource.instances[0]!.simulateError());
      expect(ControllableEventSource.instances).toHaveLength(1);
      act(() => {
        vi.advanceTimersByTime(3000);
      });
      expect(ControllableEventSource.instances).toHaveLength(2);
      expect(ControllableEventSource.instances[0]!.close).toHaveBeenCalled();
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it("reconnects immediately when the tab becomes visible with a closed source", () => {
    const { unmount } = renderHook(() => useDeviceEvents());
    act(() => ControllableEventSource.instances[0]!.simulateError());
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(ControllableEventSource.instances).toHaveLength(2);
    unmount();
  });

  it("reconnects when the stream goes silent: a dead connection raises no error event", () => {
    vi.useFakeTimers();
    try {
      const { unmount } = renderHook(() => useDeviceEvents());
      act(() => ControllableEventSource.instances[0]!.simulateOpen());
      // the server sends a heartbeat every 15 s: silence for a minute means the stream is dead
      act(() => {
        vi.advanceTimersByTime(60_000);
      });
      expect(ControllableEventSource.instances.length).toBeGreaterThan(1);
      expect(ControllableEventSource.instances[0]!.close).toHaveBeenCalled();
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the connection while heartbeats arrive", () => {
    vi.useFakeTimers();
    try {
      const { unmount } = renderHook(() => useDeviceEvents());
      const source = ControllableEventSource.instances[0]!;
      act(() => source.simulateOpen());
      for (let i = 0; i < 8; i++) {
        act(() => {
          vi.advanceTimersByTime(15_000);
          source.emit("heartbeat", "{}");
        });
      }
      expect(ControllableEventSource.instances).toHaveLength(1);
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it("reconnects when the browser reports the network is back", () => {
    const { unmount } = renderHook(() => useDeviceEvents());
    act(() => ControllableEventSource.instances[0]!.simulateOpen());
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(ControllableEventSource.instances).toHaveLength(2);
    unmount();
  });

  it("reconnects when the tab becomes visible and the stream has been silent", () => {
    vi.useFakeTimers();
    try {
      const { unmount } = renderHook(() => useDeviceEvents());
      const source = ControllableEventSource.instances[0]!;
      act(() => source.simulateOpen());
      act(() => {
        vi.advanceTimersByTime(41_000);
      });
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(ControllableEventSource.instances.length).toBeGreaterThan(1);
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  describe("connection status", () => {
    const lastSource = () =>
      ControllableEventSource.instances[ControllableEventSource.instances.length - 1]!;

    it("is connecting until the stream opens, then connected", () => {
      const { result, unmount } = renderHook(() => useDeviceEvents());
      expect(result.current.status).toBe("connecting");
      act(() => lastSource().simulateOpen());
      expect(result.current.status).toBe("connected");
      unmount();
    });

    it("leaves the reconnect to the browser and reports it, without opening a stream itself", () => {
      vi.useFakeTimers();
      try {
        const { result, unmount } = renderHook(() => useDeviceEvents());
        act(() => lastSource().simulateOpen());
        act(() => lastSource().simulateRetry());
        expect(result.current.status).toBe("reconnecting");
        act(() => {
          vi.advanceTimersByTime(5000);
        });
        expect(ControllableEventSource.instances).toHaveLength(1);
        expect(ControllableEventSource.instances[0]!.close).not.toHaveBeenCalled();
        unmount();
      } finally {
        vi.useRealTimers();
      }
    });

    it("offers the button when the browser's retries have not worked for 10 s", () => {
      vi.useFakeTimers();
      try {
        const { result, unmount } = renderHook(() => useDeviceEvents());
        act(() => lastSource().simulateOpen());
        act(() => lastSource().simulateRetry());
        act(() => {
          vi.advanceTimersByTime(9000);
        });
        act(() => lastSource().simulateRetry());
        expect(result.current.status).toBe("reconnecting");
        act(() => {
          vi.advanceTimersByTime(1500);
        });
        expect(result.current.status).toBe("disconnected");
        unmount();
      } finally {
        vi.useRealTimers();
      }
    });

    it("is connected again when the browser's retry opens the stream", () => {
      vi.useFakeTimers();
      try {
        const { result, unmount } = renderHook(() => useDeviceEvents());
        act(() => lastSource().simulateOpen());
        act(() => lastSource().simulateRetry());
        act(() => {
          vi.advanceTimersByTime(12_000);
        });
        expect(result.current.status).toBe("disconnected");
        act(() => lastSource().simulateOpen());
        expect(result.current.status).toBe("connected");
        // the give-up timer of the earlier loss is gone: a later loss starts a new one
        act(() => lastSource().simulateRetry());
        expect(result.current.status).toBe("reconnecting");
        unmount();
      } finally {
        vi.useRealTimers();
      }
    });

    it("offers the button again when the connection is lost a second time", () => {
      vi.useFakeTimers();
      try {
        const { result, unmount } = renderHook(() => useDeviceEvents());
        act(() => lastSource().simulateOpen());
        act(() => lastSource().simulateRetry());
        act(() => lastSource().simulateOpen());
        act(() => lastSource().simulateRetry());
        act(() => {
          vi.advanceTimersByTime(9000);
        });
        expect(result.current.status).toBe("reconnecting");
        act(() => {
          vi.advanceTimersByTime(1500);
        });
        expect(result.current.status).toBe("disconnected");
        expect(ControllableEventSource.instances).toHaveLength(1);
        unmount();
      } finally {
        vi.useRealTimers();
      }
    });

    it("opens a new stream itself after the browser gave up, and recovers", () => {
      vi.useFakeTimers();
      try {
        const { result, unmount } = renderHook(() => useDeviceEvents());
        act(() => lastSource().simulateError());
        act(() => {
          vi.advanceTimersByTime(3000);
        });
        expect(ControllableEventSource.instances).toHaveLength(2);
        act(() => lastSource().simulateOpen());
        expect(result.current.status).toBe("connected");
        unmount();
      } finally {
        vi.useRealTimers();
      }
    });

    it("reconnect() at once starts a new connection", () => {
      vi.useFakeTimers();
      try {
        const { result, unmount } = renderHook(() => useDeviceEvents());
        act(() => lastSource().simulateRetry());
        act(() => {
          vi.advanceTimersByTime(12_000);
        });
        expect(result.current.status).toBe("disconnected");
        const before = ControllableEventSource.instances.length;
        act(() => result.current.reconnect());
        expect(ControllableEventSource.instances).toHaveLength(before + 1);
        expect(result.current.status).toBe("reconnecting");
        unmount();
      } finally {
        vi.useRealTimers();
      }
    });

    it("counts a silent stream as a lost connection", () => {
      vi.useFakeTimers();
      try {
        const { result, unmount } = renderHook(() => useDeviceEvents());
        act(() => lastSource().simulateOpen());
        act(() => {
          vi.advanceTimersByTime(60_000);
        });
        expect(["reconnecting", "connecting"]).toContain(result.current.status);
        expect(result.current.status).not.toBe("connected");
        unmount();
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
