/**
 * Tests for useZoneBuilder hook
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

// Mock dependencies
const mockCreateZone = vi.fn().mockResolvedValue(undefined);
const mockDissolveZone = vi.fn().mockResolvedValue(undefined);
const mockAddMembers = vi.fn().mockResolvedValue(undefined);
const mockRemoveMembers = vi.fn().mockResolvedValue(undefined);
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
    const { useZoneBuilder } = await import("../../src/hooks/useZoneBuilder");
    const { result } = renderHook(() => useZoneBuilder());

    act(() => {
      result.current.handleDeviceToggle("device-1");
    });

    expect(result.current.selectedDevices).toContain("device-1");
  });

  it("handleDeviceToggle removes an already-selected device", async () => {
    const { useZoneBuilder } = await import("../../src/hooks/useZoneBuilder");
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
    const { useZoneBuilder } = await import("../../src/hooks/useZoneBuilder");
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
    const { useZoneBuilder } = await import("../../src/hooks/useZoneBuilder");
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
    const { useZoneBuilder } = await import("../../src/hooks/useZoneBuilder");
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

  it("handleDissolveZone calls dissolveZone and removeZoneName", async () => {
    const { useZoneBuilder } = await import("../../src/hooks/useZoneBuilder");
    const { result } = renderHook(() => useZoneBuilder());

    await act(async () => {
      await result.current.handleDissolveZone("master-1");
    });

    expect(mockDissolveZone).toHaveBeenCalledWith("master-1");
    expect(mockRemoveZoneName).toHaveBeenCalledWith("master-1");
  });

  describe("edit mode keeps the master fixed (ZONE-02)", () => {
    // Members deliberately listed slave first: the master comes from the role, not the order
    const zone = {
      master_id: "m",
      master_ip: "1",
      is_master: true,
      members: [
        { device_id: "s1", ip_address: "2", role: "slave" as const, name: "S1" },
        { device_id: "m", ip_address: "1", role: "master" as const, name: "M" },
      ],
    };
    const editHook = async () => {
      const { useZoneBuilder } = await import("../../src/hooks/useZoneBuilder");
      const hook = renderHook(() => useZoneBuilder());
      act(() => hook.result.current.handleEditZone(zone));
      return hook;
    };

    it("takes the master from the member role and puts it first", async () => {
      const { result } = await editHook();
      expect(result.current.selectedDevices[0]).toBe("m");
      expect(result.current.editMasterId).toBe("m");
    });

    it("ignores deselecting the master and set-master while editing", async () => {
      const { result } = await editHook();
      act(() => result.current.handleDeviceToggle("m"));
      act(() => result.current.handleDeviceToggle("s2"));
      act(() => result.current.handleSetMaster("s2"));
      expect(result.current.selectedDevices).toEqual(["m", "s1", "s2"]);
    });

    it("adds and removes members on the fixed master and reports the update", async () => {
      const { result } = await editHook();
      act(() => result.current.handleDeviceToggle("s1"));
      act(() => result.current.handleDeviceToggle("s2"));
      let outcome: unknown;
      await act(async () => {
        outcome = await result.current.handleCreateZone();
      });
      expect(mockRemoveMembers).toHaveBeenCalledWith("m", ["s1"]);
      expect(mockAddMembers).toHaveBeenCalledWith("m", ["s2"]);
      expect(mockShowToast).toHaveBeenCalledWith("Zone aktualisiert", "success");
      expect(outcome).toBe("updated");
    });

    it("shows no success toast when nothing changed", async () => {
      const { result } = await editHook();
      let outcome: unknown;
      await act(async () => {
        outcome = await result.current.handleCreateZone();
      });
      expect(mockAddMembers).not.toHaveBeenCalled();
      expect(mockRemoveMembers).not.toHaveBeenCalled();
      expect(mockShowToast).not.toHaveBeenCalledWith("Zone aktualisiert", "success");
      expect(outcome).toBe("unchanged");
      expect(result.current.editingZone).toBeNull();
    });

    it("ignores a second update while one is running", async () => {
      const { result } = await editHook();
      act(() => result.current.handleDeviceToggle("s2"));
      let release: () => void = () => {};
      mockAddMembers.mockImplementationOnce(() => new Promise<void>((r) => (release = r)));
      await act(async () => {
        void result.current.handleCreateZone();
        void result.current.handleCreateZone();
        release();
      });
      expect(mockAddMembers).toHaveBeenCalledTimes(1);
    });
  });
});
