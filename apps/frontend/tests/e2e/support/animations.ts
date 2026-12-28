/**
 * Which animations a test has to wait for.
 *
 * Endless ones (spinners) never end. A marquee ("np-marquee", "dne-marquee") moves a text that is too long for its
 * line once out and back: 12 s for a short name, more than a minute for a long title on a phone. It changes neither
 * colours nor the place of anything else, so it counts as ongoing movement and not as a transition to wait for.
 * tests/unit/cssTokens.test.ts checks that no other finite animation of the app runs for long.
 */
export function endsSoon(animation: Animation): boolean {
  if ("animationName" in animation && /marquee$/.test(String(animation.animationName))) {
    return false;
  }
  return animation.effect?.getComputedTiming().iterations !== Infinity;
}
