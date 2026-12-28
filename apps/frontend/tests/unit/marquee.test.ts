/**
 * The scrolling names (UA-016): one speed, readable, without an artificial minimum.
 */
import { describe, expect, it, vi } from "vitest";
import type { AnimationEvent } from "react";
import { marqueeProps } from "../../src/utils/marquee";

const numbers = (list: unknown) => String(list).split(", ").map(Number.parseFloat);

describe("marqueeProps", () => {
  it.each([
    [60, 3.5],
    [200, 7],
    [500, 14.5],
  ])("moves %i px out at 60 px/s, back at 120 px/s, with 1 s at both ends: %d s", (px, total) => {
    const { style } = marqueeProps(px, "text", vi.fn());
    const [out, back] = numbers(style.animationDuration);
    const [start, turn] = numbers(style.animationDelay);
    expect(px / out!).toBeCloseTo(60, 0);
    expect(px / back!).toBeCloseTo(120, 0);
    expect(start).toBe(1);
    expect(turn! - start! - out!).toBeCloseTo(1, 1);
    expect(turn! + back!).toBeCloseTo(total, 1);
  });

  it("ends when the text is back, not when it reached its end", () => {
    const onEnd = vi.fn();
    const { onAnimationEnd } = marqueeProps(60, "text", onEnd);
    onAnimationEnd({ animationName: "marquee-out" } as AnimationEvent);
    expect(onEnd).not.toHaveBeenCalled();
    onAnimationEnd({ animationName: "marquee-back" } as AnimationEvent);
    expect(onEnd).toHaveBeenCalledOnce();
  });
});
