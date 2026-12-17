/**
 * Tests for devices.ts API client
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  getDevices,
  syncDevices,
  getDeviceCapabilities,
  playPreset,
  deleteDeviceById,
  renameDevice,
  togglePlayPause,
  nextTrack,
  prevTrack,
  selectSource,
  playRecent,
  getRecents,
  playRecentItem,
} from "../../../src/api/devices";

describe("Devices API Client", () => {
  const mockFetch = vi.fn();

  beforeEach(() => {
    mockFetch.mockClear();
    vi.stubGlobal("fetch", mockFetch);
  });

  describe("getDevices", () => {
    it("fetches and maps devices successfully", async () => {
      const mockApiResponse = {
        devices: [
          {
            device_id: "device1",
            ip: "192.168.1.10",
            name: "Living Room",
            model: "SoundTouch 30",
            mac_address: "AA:BB:CC:DD:EE:FF",
            firmware_version: "1.0.0",
            last_seen: "2024-01-01T10:00:00Z",
          },
        ],
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockApiResponse),
      });

      const result = await getDevices();

      expect(mockFetch).toHaveBeenCalledWith("/api/devices");
      expect(result).toEqual([
        {
          device_id: "device1",
          name: "Living Room",
          model: "SoundTouch 30",
          ip: "192.168.1.10",
          firmware: "1.0.0",
          last_seen: "2024-01-01T10:00:00Z",
        },
      ]);
    });

    it("passes the stereo pair fields through to the device", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            devices: [
              {
                device_id: "L1",
                ip: "192.168.1.10",
                name: "Office left",
                model: "SoundTouch 10",
                mac_address: "AA:BB:CC:DD:EE:FF",
                firmware_version: "27.0.6",
                last_seen: "2024-01-01T10:00:00Z",
                stereo_capable: true,
                oct_provisioned: true,
                stereo_ineligible_reason: "in_pair",
                stereo_pair_id: 7,
                stereo_role: "LEFT",
                stereo_master: true,
              },
            ],
          }),
      });

      const [device] = await getDevices();

      expect(device).toMatchObject({
        stereo_capable: true,
        oct_provisioned: true,
        stereo_ineligible_reason: "in_pair",
        stereo_pair_id: 7,
        stereo_role: "LEFT",
        stereo_master: true,
        firmware: "27.0.6",
      });
    });

    it("returns empty array when no devices", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ devices: [] }),
      });

      const result = await getDevices();

      expect(result).toEqual([]);
    });

    it("handles missing devices field", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({}),
      });

      const result = await getDevices();

      expect(result).toEqual([]);
    });

    it("throws error on failed request", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        statusText: "Internal Server Error",
        json: () => Promise.resolve({ detail: "Database error" }),
        text: () => Promise.resolve(JSON.stringify({ detail: "Database error" })),
      });

      // getErrorMessage returns fallback for non-ApiError objects
      await expect(getDevices()).rejects.toThrow("Database error");
    });

    it("handles JSON parse failure in error response", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        statusText: "Bad Gateway",
        json: () => Promise.reject(new Error("Parse error")),
      });

      // getErrorMessage(null) returns fallback
      await expect(getDevices()).rejects.toThrow("Failed to fetch devices: Bad Gateway");
    });

    it("wraps fetch error with cause", async () => {
      const networkError = new Error("Network error");
      mockFetch.mockRejectedValueOnce(networkError);

      try {
        await getDevices();
        expect.fail("Should have thrown");
      } catch (error) {
        expect((error as Error).message).toBe("Network error");
        expect((error as Error).cause).toBe(networkError);
      }
    });
  });

  describe("syncDevices", () => {
    it("syncs devices successfully", async () => {
      const mockResult = {
        discovered: 3,
        synced: 3,
        failed: 0,
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockResult),
      });

      const result = await syncDevices();

      expect(mockFetch).toHaveBeenCalledWith("/api/devices/sync", {
        method: "POST",
      });
      expect(result).toEqual(mockResult);
    });

    it("throws error on sync failure", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        statusText: "Service Unavailable",
        json: () => Promise.resolve({ detail: "Discovery timeout" }),
        text: () => Promise.resolve(JSON.stringify({ detail: "Discovery timeout" })),
      });

      // getErrorMessage returns fallback for non-ApiError objects
      await expect(syncDevices()).rejects.toThrow(
        "An unexpected error occurred. Please try again."
      );
    });

    it("handles JSON parse failure", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        statusText: "Gateway Timeout",
        json: () => Promise.reject(new Error("Timeout")),
      });

      // getErrorMessage(null) returns fallback
      await expect(syncDevices()).rejects.toThrow(
        "An unexpected error occurred. Please try again."
      );
    });

    it("wraps network error with cause", async () => {
      const networkError = new Error("Connection refused");
      mockFetch.mockRejectedValueOnce(networkError);

      try {
        await syncDevices();
        expect.fail("Should have thrown");
      } catch (error) {
        expect((error as Error).message).toBe("Connection refused");
        expect((error as Error).cause).toBe(networkError);
      }
    });
  });

  describe("getDeviceCapabilities", () => {
    it("fetches device capabilities successfully", async () => {
      const mockCapabilities = {
        supportedCapabilities: ["airplay", "bluetooth", "aux"],
        maxPresets: 6,
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockCapabilities),
      });

      const result = await getDeviceCapabilities("device123");

      expect(mockFetch).toHaveBeenCalledWith("/api/devices/device123/capabilities");
      expect(result).toEqual(mockCapabilities);
    });

    it("throws error on failed request", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        statusText: "Not Found",
      });

      await expect(getDeviceCapabilities("unknown")).rejects.toThrow(
        "Failed to fetch device capabilities: Not Found"
      );
    });
  });

  describe("playPreset", () => {
    it("plays valid preset successfully", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ success: true }),
      });

      await expect(playPreset("device123", 1)).resolves.toBeUndefined();

      expect(mockFetch).toHaveBeenCalledWith("/api/devices/device123/key?key=PRESET_1&state=both", {
        method: "POST",
      });
    });

    it("plays preset 6 successfully", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ success: true }),
      });

      await playPreset("device123", 6);

      expect(mockFetch).toHaveBeenCalledWith("/api/devices/device123/key?key=PRESET_6&state=both", {
        method: "POST",
      });
    });

    it("throws error for preset < 1", async () => {
      await expect(playPreset("device123", 0)).rejects.toThrow(
        "Invalid preset number: 0. Must be 1-6"
      );
    });

    it("throws error for preset > 6", async () => {
      await expect(playPreset("device123", 7)).rejects.toThrow(
        "Invalid preset number: 7. Must be 1-6"
      );
    });

    it("throws error on API failure", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        statusText: "Internal Server Error",
        json: () => Promise.resolve({ detail: "Device offline" }),
        text: () => Promise.resolve(JSON.stringify({ detail: "Device offline" })),
      });

      // getErrorMessage returns fallback for non-ApiError objects
      await expect(playPreset("device123", 1)).rejects.toThrow("Device offline");
    });

    it("handles JSON parse failure in error response", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        statusText: "Service Unavailable",
        json: () => Promise.reject(new Error("Parse error")),
      });

      // getErrorMessage(null) returns fallback
      await expect(playPreset("device123", 1)).rejects.toThrow(
        "Failed to play preset: Service Unavailable"
      );
    });
  });

  describe("deleteDeviceById", () => {
    it("sends DELETE to /api/devices/{id}", async () => {
      mockFetch.mockResolvedValueOnce({ ok: true });

      await expect(deleteDeviceById("device123")).resolves.toBeUndefined();

      expect(mockFetch).toHaveBeenCalledWith("/api/devices/device123", {
        method: "DELETE",
      });
    });

    it("throws error on failed request", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        statusText: "Not Found",
      });

      await expect(deleteDeviceById("unknown")).rejects.toThrow(
        "Failed to delete device: Not Found"
      );
    });
  });

  describe("renameDevice", () => {
    it("sends PUT to /api/devices/{id}/name with the new name", async () => {
      const mockResponse = {
        device_id: "device123",
        name: "New Name",
        previous_name: "Old Name",
      };
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockResponse),
      });

      const result = await renameDevice("device123", "New Name");

      expect(mockFetch).toHaveBeenCalledWith("/api/devices/device123/name", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "New Name" }),
      });
      expect(result).toEqual(mockResponse);
    });

    it("throws error on failed request", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        statusText: "Conflict",
      });

      await expect(renameDevice("device123", "Taken")).rejects.toThrow(
        "Failed to rename device: Conflict"
      );
    });
  });

  describe("togglePlayPause", () => {
    it("sends POST with key=PLAY_PAUSE", async () => {
      mockFetch.mockResolvedValueOnce({ ok: true });

      await expect(togglePlayPause("device123")).resolves.toBeUndefined();

      expect(mockFetch).toHaveBeenCalledWith(
        "/api/devices/device123/key?key=PLAY_PAUSE&state=both",
        { method: "POST" }
      );
    });

    it("throws error on failed request", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        statusText: "Service Unavailable",
      });

      await expect(togglePlayPause("device123")).rejects.toThrow(
        "Failed to toggle play/pause: Service Unavailable"
      );
    });
  });

  describe("nextTrack", () => {
    it("sends POST with key=NEXT_TRACK", async () => {
      mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) });

      await expect(nextTrack("device123")).resolves.toBeUndefined();

      expect(mockFetch).toHaveBeenCalledWith(
        "/api/devices/device123/key?key=NEXT_TRACK&state=both",
        { method: "POST" }
      );
    });

    it("throws error on failed request", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        statusText: "Service Unavailable",
      });

      await expect(nextTrack("device123")).rejects.toThrow(
        "Failed to send key NEXT_TRACK: Service Unavailable"
      );
    });
  });

  describe("prevTrack", () => {
    it("sends POST with key=PREV_TRACK", async () => {
      mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) });

      await expect(prevTrack("device123")).resolves.toBeUndefined();

      expect(mockFetch).toHaveBeenCalledWith(
        "/api/devices/device123/key?key=PREV_TRACK&state=both",
        { method: "POST" }
      );
    });

    it("throws error on failed request", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        statusText: "Service Unavailable",
      });

      await expect(prevTrack("device123")).rejects.toThrow(
        "Failed to send key PREV_TRACK: Service Unavailable"
      );
    });
  });

  describe("selectSource", () => {
    it("sends PUT with the source in the JSON body", async () => {
      mockFetch.mockResolvedValueOnce({ ok: true });

      await expect(selectSource("device123", "BLUETOOTH")).resolves.toBeUndefined();

      expect(mockFetch).toHaveBeenCalledWith("/api/devices/device123/source", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: "BLUETOOTH" }),
      });
    });

    it("throws error on failed request", async () => {
      mockFetch.mockResolvedValueOnce({ ok: false, statusText: "Service Unavailable" });

      await expect(selectSource("device123", "AUX")).rejects.toThrow(
        "Failed to select source AUX: Service Unavailable"
      );
    });
  });

  describe("playRecent", () => {
    it("posts without a body and returns the started item", async () => {
      const item = { device_id: "device123", source: "TUNEIN", location: "/s1", name: "Radio" };
      mockFetch.mockResolvedValueOnce({ ok: true, json: async () => item });

      await expect(playRecent("device123")).resolves.toEqual(item);

      expect(mockFetch).toHaveBeenCalledWith("/api/devices/device123/play-recent", {
        method: "POST",
      });
    });
  });

  describe("getRecents", () => {
    it("returns OCT's recents of the device", async () => {
      const recents = [{ id: 1, name: "Radio" }];
      mockFetch.mockResolvedValueOnce({ ok: true, json: async () => recents });

      await expect(getRecents("device123")).resolves.toEqual(recents);
      expect(mockFetch).toHaveBeenCalledWith("/api/devices/device123/recents");
    });

    it("throws when OCT answers with an error", async () => {
      mockFetch.mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) });
      await expect(getRecents("device123")).rejects.toThrow();
    });
  });

  describe("playRecentItem", () => {
    it("posts to the chosen recent and returns the started item", async () => {
      const item = { device_id: "device123", source: "TUNEIN", location: "/s1", name: "Radio" };
      mockFetch.mockResolvedValueOnce({ ok: true, json: async () => item });

      await expect(playRecentItem("device123", 7)).resolves.toEqual(item);
      expect(mockFetch).toHaveBeenCalledWith("/api/devices/device123/recents/7/play", {
        method: "POST",
      });
    });
  });
});
