import { describe, it, expect } from "vitest";
import { formatPlayedAt } from "../../src/utils/formatPlayedAt";
import { i18next } from "../../src/i18n";

const NOW = new Date(2026, 11, 15, 12, 0); // Tuesday
const at = (d: number, h: number, m: number) => new Date(2026, 11, d, h, m).toISOString();
const fmt = (iso: string) => formatPlayedAt(iso, i18next.t, "de", NOW);

describe("formatPlayedAt", () => {
  it("is relative within the last hour", () => {
    expect(fmt(at(15, 11, 55))).toBe("vor 5 Min.");
  });

  it("names today and yesterday with the time", () => {
    expect(fmt(at(15, 9, 12))).toBe(i18next.t("device.recentsToday", { time: "09:12" }));
    expect(fmt(at(14, 21, 40))).toBe(i18next.t("device.recentsYesterday", { time: "21:40" }));
  });

  it("names the weekday within the week, then the date", () => {
    expect(fmt(at(13, 20, 10))).toBe("So., 20:10");
    expect(fmt(at(1, 8, 0))).toBe("01.12.26, 08:00");
  });
});
