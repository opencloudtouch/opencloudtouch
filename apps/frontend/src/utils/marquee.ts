import type { AnimationEvent, CSSProperties } from "react";
import "./marquee.css";

/** The one speed of all scrolling names: 60 px/s are 6 to 7 characters per second, easy to read along. */
const OUT_PX_PER_S = 60;
/** The way back is not read. */
const BACK_PX_PER_S = 120;
/** Rest before the way out and at the end of the text, in seconds. */
const HOLD_S = 1;

const seconds = (value: number) => `${Number(value.toFixed(2))}s`;

/**
 * A name that does not fit scrolls once: rest, out to its end, rest, back. Spread the result on the
 * element with the text inside a box that hides the overflow; `className` is the element's own class.
 * With reduced motion nothing moves (marquee.css); the owner wraps the text then.
 *
 * @param distance how many pixels of the text do not fit
 * @param onEnd called when the text is back at its start
 */
export function marqueeProps(distance: number, className: string, onEnd: () => void) {
  const out = distance / OUT_PX_PER_S;
  return {
    className: `${className} marquee`,
    style: {
      "--marquee-distance": `-${distance}px`,
      animationDuration: `${seconds(out)}, ${seconds(distance / BACK_PX_PER_S)}`,
      animationDelay: `${seconds(HOLD_S)}, ${seconds(HOLD_S + out + HOLD_S)}`,
    } as CSSProperties,
    onAnimationEnd: (event: AnimationEvent) => {
      if (event.animationName !== "marquee-out") onEnd();
    },
  };
}
