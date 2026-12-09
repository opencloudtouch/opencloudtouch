import { describe, expect, it } from "vitest";
import type { DlnaItem } from "../../api/dlna";
import { isUnsupportedFlac } from "./unsupportedFlac";

const flac = (extra: Partial<DlnaItem>) =>
  ({
    protocol_info: "http-get:*:audio/flac:*",
    audio_channels: 2,
    ...extra,
  }) as DlnaItem;

describe("isUnsupportedFlac", () => {
  it("allows 8-bit stereo at 44.1 kHz", () => {
    expect(isUnsupportedFlac(flac({ bits_per_sample: 8, sample_frequency: 44100 }))).toBe(false);
  });
  it("allows 16-bit stereo at 22.05 kHz", () => {
    expect(isUnsupportedFlac(flac({ bits_per_sample: 16, sample_frequency: 22050 }))).toBe(false);
  });
  it("allows missing attributes", () => {
    expect(isUnsupportedFlac(flac({}))).toBe(false);
  });
  it("refuses 8-bit at 96 kHz", () => {
    expect(isUnsupportedFlac(flac({ bits_per_sample: 8, sample_frequency: 96000 }))).toBe(true);
  });
  it("refuses 24-bit and mono", () => {
    expect(isUnsupportedFlac(flac({ bits_per_sample: 24, sample_frequency: 44100 }))).toBe(true);
    expect(isUnsupportedFlac(flac({ audio_channels: 1 }))).toBe(true);
  });
});
