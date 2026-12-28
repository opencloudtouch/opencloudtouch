/**
 * Tests for useZoneBuilder hook
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { ApiError } from "../../src/api/types";
import type { ZoneInfo } from "../../src/api/zones";
import { useZoneBuilder } from "../../src/hooks/useZoneBuilder";

// Mock dependencies
const mockCreateZone = vi.fn().mockResolvedValue(undefined);
const mockDissolveZone = vi.fn().mockResolvedValue(undefined);
const mockAddMembers = vi.fn().mockResolvedValue(undefined);
const mockRemoveMembers = vi.fn().mockResolvedValue(undefined);
const mockChangeMaster = vi.fn().mockResolvedValue(undefined);
const mockRefetch = vi.fn().mockResolvedValue(undefined);
const mockShowToast = vi.fn();
const mockGetZoneName = vi.fn().mockReturnValue("Zone 1");
const mockSetZoneName = vi.fn();
const mockRemoveZoneName = vi.fn();

vi.mock("../../src/hooks/useZones", () => ({
  useZones: () => ({
    zones: [],
    isLoading: false,
    error: null,
    createZone: mockCreateZone,
    dissolveZone: mockDissolveZone,
    addMembers: mockAddMembers,
    removeMembers: mockRemoveMembers,
    changeMaster: mockChangeMaster,
    refetch: mockRefetch,
  }),
}));

vi.mock("../../src/hooks/useZoneNames", () => ({
  useZoneNames: () => ({
    getZoneName: mockGetZoneName,
    setZoneName: mockSetZoneName,
    removeZoneName: mockRemoveZoneName,
  }),
}));

vi.mock("../../src/contexts/ToastContext", () => ({
  useToast: () => ({ show: mockShowToast }),
}));

describe("useZoneBuilder", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("handleDeviceToggle adds a device", async () => {
    const { result } = renderHook(() => useZoneBuilder());

    act(() => {
      result.current.handleDeviceToggle("device-1");
    });

    expect(result.current.selectedDevices).toContain("device-1");
  });

  it("handleDeviceToggle removes an already-selected device", async () => {
    const { result } = renderHook(() => useZoneBuilder());

    act(() => {
      result.current.handleDeviceToggle("device-1");
    });
    act(() => {
      result.current.handleDeviceToggle("device-1");
    });

    expect(result.current.selectedDevices).not.toContain("device-1");
  });

  it("handleSetMaster places device first in selectedDevices", async () => {
    const { result } = renderHook(() => useZoneBuilder());

    act(() => {
      result.current.handleDeviceToggle("device-1");
      result.current.handleDeviceToggle("device-2");
      result.current.handleDeviceToggle("device-3");
    });
    act(() => {
      result.current.handleSetMaster("device-2");
    });

    expect(result.current.selectedDevices[0]).toBe("device-2");
  });

  it("handleCreateZone does nothing if fewer than 2 devices selected", async () => {
    const { result } = renderHook(() => useZoneBuilder());

    act(() => {
      result.current.handleDeviceToggle("device-1");
    });

    await act(async () => {
      await result.current.handleCreateZone();
    });

    expect(mockCreateZone).not.toHaveBeenCalled();
  });

  it("handleCreateZone calls createZone with master + slaves", async () => {
    const { result } = renderHook(() => useZoneBuilder());

    act(() => {
      result.current.handleDeviceToggle("device-1");
      result.current.handleDeviceToggle("device-2");
    });

    await act(async () => {
      await result.current.handleCreateZone();
    });

    expect(mockCreateZone).toHaveBeenCalledWith("device-1", ["device-2"]);
  });

  it("names the reason when the master plays the Wave console's own source", async () => {
    mockCreateZone.mockRejectedValueOnce(
      new ApiError("plays its own source", { status: 409, code: "zone_master_plays_local" })
    );
    const { result } = renderHook(() => useZoneBuilder());

    act(() => {
      result.current.handleDeviceToggle("wave");
      result.current.handleDeviceToggle("device-2");
    });
    await act(async () => {
      await result.current.handleCreateZone();
    });

    expect(mockShowToast).toHaveBeenCalledWith(
      "The console's own source cannot be shared with other speakers.",
      "error"
    );
  });

  it("keeps the general message for other failures", async () => {
    mockCreateZone.mockRejectedValueOnce(new Error("boom"));
    const { result } = renderHook(() => useZoneBuilder());

    act(() => {
      result.current.handleDeviceToggle("device-1");
      result.current.handleDeviceToggle("device-2");
    });
    await act(async () => {
      await result.current.handleCreateZone();
    });

    expect(mockShowToast).toHaveBeenCalledWith("Zone could not be created", "error");
  });

  it("handleDissolveZone calls dissolveZone and removeZoneName", async () => {
    const { result } = renderHook(() => useZoneBuilder());

    await act(async () => {
      await result.current.handleDissolveZone("master-1");
    });

    expect(mockDissolveZone).toHaveBeenCalledWith("master-1");
    expect(mockRemoveZoneName).toHaveBeenCalledWith("master-1");
  });

  describe("editing a zone (UA-029, UA-114)", () => {
    const ZONE: ZoneInfo = {
      master_id: "A",
      master_ip: "192.0.2.1",
      is_master: true,
      members: [
        { device_id: "A", ip_address: "192.0.2.1", role: "master" },
        { device_id: "B", ip_address: "192.0.2.2", role: "slave" },
        { device_id: "C", ip_address: "192.0.2.3", role: "slave" },
      ],
    };
    const calls = () =>
      [mockChangeMaster, mockRemoveMembers, mockAddMembers]
        .flatMap((mock, i) =>
          mock.mock.calls.map((args, n) => ({
            at: mock.mock.invocationCallOrder[n]!,
            call: [["master", "remove", "add"][i], ...args],
          }))
        )
        .sort((a, b) => a.at - b.at)
        .map(({ call }) => call);
    const edit = async (change: (hook: ReturnType<typeof useZoneBuilder>) => void) => {
      const { result } = renderHook(() => useZoneBuilder());
      act(() => result.current.handleEditZone(ZONE));
      act(() => change(result.current));
      await act(() => result.current.handleCreateZone());
      return result;
    };
    beforeEach(() => mockGetZoneName.mockReturnValue(""));

    it("another master is one request with the old and the new id", async () => {
      const result = await edit((hook) => hook.handleSetMaster("B"));
      expect(calls()).toEqual([["master", "A", "B"]]);
      expect(mockShowToast).toHaveBeenCalledWith("Zone updated", "success");
      expect(result.current.editingZone).toBeNull();
    });

    it("sends master, remove, add in this order, all against the new master", async () => {
      await edit((hook) => {
        hook.handleDeviceToggle("A");
        hook.handleDeviceToggle("D");
      });
      expect(calls()).toEqual([
        ["master", "A", "B"],
        ["remove", "B", ["A"]],
        ["add", "B", ["D"]],
      ]);
    });

    it("the zone keeps its own name under the new master", async () => {
      mockGetZoneName.mockImplementation((id: string, fallback: string) =>
        id === "A" ? "Party" : fallback
      );
      await edit((hook) => hook.handleSetMaster("C"));
      expect(mockSetZoneName).toHaveBeenCalledWith("C", "Party");
      expect(mockRemoveZoneName).toHaveBeenCalledWith("A");
    });

    it("no change leaves the edit without a request or a success message", async () => {
      const result = await edit(() => {});
      expect(calls()).toEqual([]);
      expect(mockShowToast).not.toHaveBeenCalled();
      expect(result.current.editingZone).toBeNull();
      expect(result.current.selectedDevices).toEqual([]);
    });

    it("says what changed when removing worked and adding failed; a second try sends the rest", async () => {
      mockAddMembers.mockRejectedValueOnce(new Error("boom"));
      const result = await edit((hook) => {
        hook.handleDeviceToggle("C");
        hook.handleDeviceToggle("D");
      });
      expect(mockShowToast).toHaveBeenCalledWith(
        "Devices were removed from the zone, but none could be added.",
        "error"
      );
      expect(mockRefetch).toHaveBeenCalled();
      vi.clearAllMocks();
      await act(() => result.current.handleCreateZone());
      expect(calls()).toEqual([["add", "A", ["D"]]]);
    });

    /** Update of zone A (C leaves, D joins) whose last request is still open. */
    const updating = () => {
      let fail = (_: Error) => {};
      mockAddMembers.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
      const { result } = renderHook(() => useZoneBuilder());
      act(() => result.current.handleEditZone(ZONE));
      act(() => {
        result.current.handleDeviceToggle("C");
        result.current.handleDeviceToggle("D");
      });
      let sent: Promise<void>;
      act(() => void (sent = result.current.handleCreateZone()));
      return {
        result,
        fail: () =>
          act(async () => {
            fail(new Error("boom"));
            await sent;
          }),
      };
    };

    it("Cancel does nothing while the update runs, so the next zone is not built from the old one", async () => {
      const { result, fail } = updating();
      act(() => result.current.cancelEdit());
      expect(result.current.editingZone?.master_id).toBe("A");
      expect(result.current.selectedDevices).toEqual(["A", "B", "D"]);
      await fail();
      expect(result.current.editingZone?.members.map((m) => m.device_id)).toEqual(["A", "B"]);

      act(() => result.current.cancelEdit());
      act(() => {
        result.current.handleDeviceToggle("D");
        result.current.handleDeviceToggle("E");
      });
      vi.clearAllMocks();
      await act(() => result.current.handleCreateZone());
      expect(calls()).toEqual([]);
      expect(mockCreateZone).toHaveBeenCalledWith("D", ["E"]);
    });

    it("a failed update does not replace the edit of another zone", async () => {
      const { result, fail } = updating();
      act(() => result.current.handleEditZone({ ...ZONE, master_id: "X" }));
      await fail();
      expect(result.current.editingZone?.master_id).toBe("X");
    });

    it("names the known cause when nothing was changed", async () => {
      mockChangeMaster.mockRejectedValueOnce(
        new ApiError("x", { status: 503, code: "device_unreachable" })
      );
      await edit((hook) => hook.handleSetMaster("B"));
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining("The device is not reachable"),
        "error"
      );
    });
  });
});
