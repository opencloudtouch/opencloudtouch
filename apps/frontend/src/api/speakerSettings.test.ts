import { describe, it, expect, vi, beforeEach } from "vitest";
import * as api from "./speakerSettings";

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ ok: 1 }) });
  vi.stubGlobal("fetch", fetchMock);
});

const call = () => fetchMock.mock.calls.at(-1) as [string, RequestInit | undefined];

describe("speaker settings API", () => {
  it("reads the settings", async () => {
    await api.getSpeakerSettings("A B");
    expect(call()[0]).toBe("/api/devices/A%20B/settings");
  });

  it.each([
    [() => api.refreshSpeakerSettings("A"), "/api/devices/A/settings/refresh", "POST", undefined],
    [() => api.setSpeakerLanguage("A", 5), "/api/devices/A/settings/language", "PUT", { value: 5 }],
    [
      () => api.setClockDisplay("A", { format: "12" }),
      "/api/devices/A/settings/clock-display",
      "PUT",
      { format: "12" },
    ],
    [() => api.syncClockTime("A"), "/api/devices/A/settings/clock-time/sync", "POST", undefined],
    [
      () => api.setClockTime("A", "2026-12-24T18:30:00"),
      "/api/devices/A/settings/clock-time",
      "PUT",
      { local_time: "2026-12-24T18:30:00" },
    ],
    [
      () => api.setAutoStandby("A", false),
      "/api/devices/A/settings/auto-standby",
      "PUT",
      { enabled: false },
    ],
    [
      () => api.setSpeakerLevel("A", "treble", 25),
      "/api/devices/A/settings/levels/treble",
      "PUT",
      { value: 25 },
    ],
    [
      () => api.setAudioMode("A", "AUDIO_MODE_DIALOG"),
      "/api/devices/A/settings/audio-mode",
      "PUT",
      { mode: "AUDIO_MODE_DIALOG" },
    ],
    [() => api.enterBluetoothPairing("A"), "/api/devices/A/bluetooth/pairing", "POST", undefined],
    [() => api.clearBluetoothPaired("A"), "/api/devices/A/bluetooth/clear", "POST", undefined],
  ])("%#: sends the write to its endpoint", async (run, url, method, body) => {
    await expect(run()).resolves.toEqual({ ok: 1 });
    const [sentUrl, init] = call();
    expect(sentUrl).toBe(url);
    expect(init?.method).toBe(method);
    expect(init?.body === undefined ? undefined : JSON.parse(init.body as string)).toEqual(body);
  });

  it("throws on an error answer", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 503,
      statusText: "Service Unavailable",
      json: async () => ({ detail: "down", status: 503 }),
      text: async () => "",
      headers: new Headers(),
    });
    await expect(api.setSpeakerLanguage("A", 2)).rejects.toMatchObject({ status: 503 });
  });
});
