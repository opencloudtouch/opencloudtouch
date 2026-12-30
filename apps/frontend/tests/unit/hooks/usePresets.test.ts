/**
 * Tests for usePresets hook — debounced load, auto-sync-if-empty, assign/remove.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { usePresets } from "../../../src/hooks/usePresets";

const mockGetDevicePresets = vi.fn();
const mockSyncPresetsFromDevice = vi.fn();
const mockSetPresetAPI = vi.fn();
const mockClearPresetAPI = vi.fn();

vi.mock("../../../src/api/presets", () => ({
  getDevicePresets: (...args: unknown[]) => mockGetDevicePresets(...args),
  syncPresetsFromDevice: (...args: unknown[]) => mockSyncPresetsFromDevice(...args),
  setPreset: (...args: unknown[]) => mockSetPresetAPI(...args),
  clearPreset: (...args: unknown[]) => mockClearPresetAPI(...args),
}));

type Cb = (d: Record<string, unknown> & { device_id: string }) => void;
const subs: Record<string, Set<Cb>> = {};
const emit = (type: string, data: Record<string, unknown> & { device_id: string }) =>
  subs[type]?.forEach((cb) => cb(data));
// stable like the real context value, otherwise the hook's effect re-runs on every render
const ctx = {
  subscribe: (type: string, _id: string, cb: Cb) => {
    (subs[type] ??= new Set()).add(cb);
    return () => subs[type]!.delete(cb);
  },
  connected: true,
};
vi.mock("../../../src/contexts/DeviceEventContext", () => ({ useDeviceEventContext: () => ctx }));

const mockIsDeviceOffline = vi.fn();
vi.mock("../../../src/api/offlineDeviceStore", () => ({
  isDeviceOffline: (...args: unknown[]) => mockIsDeviceOffline(...args),
}));

const MOCK_PRESET = {
  preset_number: 1,
  station_name: "Radio X",
  station_url: "http://stream.example/x",
  station_favicon: "http://favicon.example/x.png",
  source: "LOCAL_INTERNET_RADIO",
};

describe("usePresets", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    mockIsDeviceOffline.mockReturnValue(false);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does nothing when deviceId is undefined", () => {
    const { result } = renderHook(() => usePresets(undefined));
    expect(result.current.presets).toEqual({});
    expect(mockGetDevicePresets).not.toHaveBeenCalled();
  });

  it("skips fetching for an offline device", async () => {
    mockIsDeviceOffline.mockReturnValue(true);

    const { result } = renderHook(() => usePresets("ST10-001"));
    await act(async () => {
      vi.advanceTimersByTime(500);
      await vi.runAllTimersAsync();
    });

    expect(mockGetDevicePresets).not.toHaveBeenCalled();
    expect(result.current.presets).toEqual({});
    expect(result.current.loading).toBe(false);
  });

  it("loads presets after the 500ms debounce", async () => {
    mockGetDevicePresets.mockResolvedValue([MOCK_PRESET]);

    const { result } = renderHook(() => usePresets("ST10-001"));

    expect(mockGetDevicePresets).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(500);
      await vi.runAllTimersAsync();
    });

    expect(result.current.loading).toBe(false);
    expect(mockGetDevicePresets).toHaveBeenCalledWith("ST10-001");
    expect(result.current.presets[1]).toEqual({
      station_name: "Radio X",
      station_url: "http://stream.example/x",
      station_favicon: "http://favicon.example/x.png",
      source: "LOCAL_INTERNET_RADIO",
    });
  });

  it("reports loading from the first render until the first answer (no empty slots)", async () => {
    let answer: (v: unknown) => void = () => {};
    mockGetDevicePresets.mockReturnValue(new Promise((resolve) => (answer = resolve)));

    const { result } = renderHook(() => usePresets("ST10-FIRST-LOAD"));
    expect(result.current.loading).toBe(true);
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(result.current.loading).toBe(true);

    await act(async () => {
      answer([MOCK_PRESET]);
    });
    expect(result.current.loading).toBe(false);
  });

  it("auto-syncs from device when no presets exist in DB", async () => {
    mockGetDevicePresets.mockResolvedValueOnce([]); // initial: empty
    mockSyncPresetsFromDevice.mockResolvedValue({ message: "synced 1" });
    mockGetDevicePresets.mockResolvedValueOnce([MOCK_PRESET]); // after sync

    const { result } = renderHook(() => usePresets("ST10-001"));
    await act(async () => {
      vi.advanceTimersByTime(500);
      await vi.runAllTimersAsync();
    });

    expect(result.current.loading).toBe(false);
    expect(mockSyncPresetsFromDevice).toHaveBeenCalledWith("ST10-001");
    expect(result.current.presets[1]!.station_name).toBe("Radio X");
  });

  it("sets the load error and clears loading when the initial fetch fails; reload reads again", async () => {
    mockGetDevicePresets.mockRejectedValue(new Error("boom"));

    const { result } = renderHook(() => usePresets("ST10-001"));
    await act(async () => {
      vi.advanceTimersByTime(500);
      await vi.runAllTimersAsync();
    });

    expect(result.current.loading).toBe(false);
    expect(result.current.loadError).not.toBeNull();
    expect(result.current.error).toBeNull();

    mockGetDevicePresets.mockResolvedValue([MOCK_PRESET]);
    await act(async () => {
      result.current.reload();
      await vi.runAllTimersAsync();
    });
    expect(result.current.loadError).toBeNull();
    expect(result.current.presets[1]?.station_name).toBe(MOCK_PRESET.station_name);
  });

  it("clearError resets the error to null", async () => {
    mockClearPresetAPI.mockRejectedValue(new Error("boom"));
    mockGetDevicePresets.mockResolvedValue([MOCK_PRESET]);
    const { result } = renderHook(() => usePresets("ST10-001"));
    await act(async () => {
      vi.advanceTimersByTime(500);
      await vi.runAllTimersAsync();
      expect(await result.current.removePreset(1, "ST10-001")).toBe(false);
    });

    expect(result.current.error).not.toBeNull();

    act(() => result.current.clearError());

    expect(result.current.error).toBeNull();
  });

  it("a failed save before the first answer keeps its error when the presets arrive", async () => {
    mockGetDevicePresets.mockResolvedValue([MOCK_PRESET]);
    mockClearPresetAPI.mockRejectedValue(new Error("boom"));
    const { result } = renderHook(() => usePresets("ST10-001"));
    await act(async () => {
      await result.current.removePreset(1, "ST10-001");
      vi.advanceTimersByTime(500);
      await vi.runAllTimersAsync();
    });
    expect(result.current.presets[1]?.station_name).toBe("Radio X");
    expect(result.current.error).not.toBeNull();
  });

  it("syncPresets re-fetches presets manually", async () => {
    mockGetDevicePresets.mockResolvedValue([]); // initial load, no auto-sync trigger race
    const { result } = renderHook(() => usePresets("ST10-001"));
    await act(async () => {
      vi.advanceTimersByTime(500);
      await vi.runAllTimersAsync();
    });

    expect(result.current.loading).toBe(false);

    mockSyncPresetsFromDevice.mockResolvedValue({ message: "synced" });
    mockGetDevicePresets.mockResolvedValue([MOCK_PRESET]);

    await act(async () => {
      await result.current.syncPresets();
    });

    expect(mockSyncPresetsFromDevice).toHaveBeenCalledWith("ST10-001");
    expect(result.current.presets[1]!.station_name).toBe("Radio X");
  });

  it("assignStation calls the API, updates state, and rethrows on failure", async () => {
    mockGetDevicePresets.mockResolvedValue([]);
    const { result } = renderHook(() => usePresets("ST10-001"));
    await act(async () => {
      vi.advanceTimersByTime(500);
      await vi.runAllTimersAsync();
    });

    expect(result.current.loading).toBe(false);

    const station = {
      stationuuid: "uuid-1",
      name: "Radio Y",
      country: "DE",
      url: "http://stream.example/y",
      homepage: "http://example.com",
      favicon: "http://favicon.example/y.png",
    };
    mockSetPresetAPI.mockResolvedValueOnce(undefined);

    await act(async () => {
      await result.current.assignStation(2, station, "ST10-001", "radiobrowser");
    });

    expect(mockSetPresetAPI).toHaveBeenCalledWith({
      device_id: "ST10-001",
      preset_number: 2,
      station_uuid: "uuid-1",
      station_name: "Radio Y",
      station_url: "http://stream.example/y",
      station_homepage: "http://example.com",
      station_favicon: "http://favicon.example/y.png",
      source_tab: "radiobrowser",
    });
    expect(result.current.presets[2]).toMatchObject({
      station_name: "Radio Y",
      source_tab: "radiobrowser",
    });

    mockSetPresetAPI.mockRejectedValueOnce(new Error("save failed"));
    await act(async () => {
      await expect(result.current.assignStation(3, station, "ST10-001", "stream")).rejects.toThrow(
        "save failed"
      );
    });
    expect(result.current.error).not.toBeNull();
  });

  it("removePreset calls the API and deletes the slot locally", async () => {
    mockGetDevicePresets.mockResolvedValue([MOCK_PRESET]);
    const { result } = renderHook(() => usePresets("ST10-001"));
    await act(async () => {
      vi.advanceTimersByTime(500);
      await vi.runAllTimersAsync();
    });

    expect(result.current.presets[1]).toBeDefined();

    mockClearPresetAPI.mockResolvedValue(undefined);

    await act(async () => {
      await result.current.removePreset(1, "ST10-001");
    });

    expect(mockClearPresetAPI).toHaveBeenCalledWith("ST10-001", 1);
    expect(result.current.presets[1]).toBeUndefined();
  });

  it("replaces the presets with the list of a presets event, without a reload", async () => {
    mockGetDevicePresets.mockResolvedValue([MOCK_PRESET]);
    const { result } = renderHook(() => usePresets("ST10-001"));
    await act(async () => {
      vi.advanceTimersByTime(500);
      await vi.runAllTimersAsync();
    });

    act(() =>
      emit("presets", {
        device_id: "ST10-001",
        presets: [{ ...MOCK_PRESET, preset_number: 3, station_name: "Changed elsewhere" }],
      })
    );

    expect(result.current.presets[1]).toBeUndefined();
    expect(result.current.presets[3]?.station_name).toBe("Changed elsewhere");
    expect(mockGetDevicePresets).toHaveBeenCalledTimes(1);
  });

  it("applies a presets event in a second hook instance (another tab) for its device", async () => {
    mockGetDevicePresets.mockResolvedValue([MOCK_PRESET]);
    const first = renderHook(() => usePresets("ST10-001"));
    const second = renderHook(() => usePresets("ST10-001"));
    await act(async () => {
      vi.advanceTimersByTime(500);
      await vi.runAllTimersAsync();
    });

    act(() =>
      emit("presets", {
        device_id: "ST10-001",
        presets: [{ ...MOCK_PRESET, preset_number: 4, station_name: "DLNA track" }],
      })
    );

    for (const { result } of [first, second]) {
      expect(result.current.presets[1]).toBeUndefined();
      expect(result.current.presets[4]?.station_name).toBe("DLNA track");
    }
  });

  it("ignores a presets event without a list", async () => {
    mockGetDevicePresets.mockResolvedValue([MOCK_PRESET]);
    const { result } = renderHook(() => usePresets("ST10-001"));
    await act(async () => {
      vi.advanceTimersByTime(500);
      await vi.runAllTimersAsync();
    });

    act(() => emit("presets", { device_id: "ST10-001" }));

    expect(result.current.presets[1]?.station_name).toBe("Radio X");
  });
});
