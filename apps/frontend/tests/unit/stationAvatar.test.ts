import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { getStationInitials, getStationTone } from "../../src/utils/stationAvatar";

describe("stationAvatar", () => {
  describe("getStationInitials", () => {
    it("returns two initials from two-word name", () => {
      expect(getStationInitials("Radio Berlin")).toBe("RB");
    });

    it("returns two initials from multi-word name", () => {
      expect(getStationInitials("BBC World Service")).toBe("BW");
    });

    it("returns first two characters for single word", () => {
      expect(getStationInitials("SWR3")).toBe("SW");
    });

    it("returns single character for one-char name", () => {
      expect(getStationInitials("X")).toBe("X");
    });

    it("returns empty string for empty input", () => {
      expect(getStationInitials("")).toBe("");
    });

    it("handles extra whitespace", () => {
      expect(getStationInitials("  Radio   Berlin  ")).toBe("RB");
    });

    it("uppercases lowercase input", () => {
      expect(getStationInitials("jazz fm")).toBe("JF");
    });
  });

  describe("getStationTone", () => {
    it("returns a tone index of the library avatar (0..7)", () => {
      const tone = getStationTone("Test Station");
      expect(Number.isInteger(tone)).toBe(true);
      expect(tone).toBeGreaterThanOrEqual(0);
      expect(tone).toBeLessThan(8);
    });

    it("returns the same tone for the same name (deterministic, case-insensitive)", () => {
      expect(getStationTone("SWR3")).toBe(getStationTone("SWR3"));
      expect(getStationTone("SWR3")).toBe(getStationTone("swr3"));
    });

    it("spreads different names over the tones", () => {
      const tones = new Set(
        ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel", "India"].map(
          getStationTone
        )
      );
      expect(tones.size).toBeGreaterThan(2);
    });

    it("falls back gracefully for an empty name", () => {
      expect(getStationTone("")).toBe(0);
    });
  });

  it("holds no colour literal: the tones are theme tokens of the library", () => {
    const source = readFileSync(resolve(__dirname, "../../src/utils/stationAvatar.ts"), "utf-8");
    expect(source).not.toMatch(/#[0-9a-fA-F]{6}/);
  });
});
