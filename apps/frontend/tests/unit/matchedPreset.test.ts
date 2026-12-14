import { describe, expect, it } from "vitest";
import { findMatchedPreset } from "../../src/utils/matchedPreset";
import type { Preset } from "../../src/components/PresetRow";
import type { NowPlayingState } from "../../src/api/devices";

const preset = (name: string): Preset =>
  ({ station_uuid: name, station_name: name, source: "LOCAL_INTERNET_RADIO" }) as Preset;
const np = (over: Partial<NowPlayingState>): NowPlayingState =>
  ({ station_name: "ABBA", ...over }) as NowPlayingState;

describe("findMatchedPreset", () => {
  it("uses the slot the backend matched", () => {
    const presets = { 1: preset("ABBA"), 2: preset("ABBA") };
    expect(findMatchedPreset(presets, np({ preset_number: 2 }), null, true)).toBe(2);
  });

  it("does not light up a slot the user just replaced", () => {
    const presets = { 2: preset("ABBA") };
    expect(findMatchedPreset(presets, np({ preset_number: 2 }), 2, true)).toBeNull();
  });

  it("falls back to the name when exactly one preset carries it", () => {
    const presets = { 1: preset("ABBA"), 3: preset("Other") };
    expect(findMatchedPreset(presets, np({ preset_number: null }), null, true)).toBe(1);
  });

  it("does not guess between two presets with the same name", () => {
    const presets = { 1: preset("ABBA"), 2: preset("ABBA") };
    expect(findMatchedPreset(presets, np({ preset_number: null }), null, true)).toBeNull();
  });

  it("ignores the name for sources that are not radio", () => {
    const presets = { 1: preset("ABBA") };
    expect(findMatchedPreset(presets, np({ preset_number: null }), null, false)).toBeNull();
  });
});
