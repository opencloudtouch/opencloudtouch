import { describe, expect, it } from "vitest";
import { displaySetupStatus } from "../../src/utils/setupStatus";

describe("displaySetupStatus (UA-055)", () => {
  it.each([
    ["configured", "configured"],
    ["pending", "pending"],
    ["offline", "offline"],
    ["restored", "unconfigured"],
    ["brand_new_state", "unknown"],
    ["constructor", "unknown"],
    ["", "unknown"],
    [undefined, "unknown"],
    [null, "unknown"],
  ])("%s -> %s", (raw, shown) => {
    expect(displaySetupStatus(raw)).toBe(shown);
  });
});
