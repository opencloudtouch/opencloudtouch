import { expect } from "vitest";

const LIVE = '[role="alert"], [role="status"], output, [aria-live]';

/** The focus is not on a text that a live region reads as well: a screen reader would say it twice. */
export function expectReadOnce() {
  const active = document.activeElement;
  expect(active).not.toBe(document.body);
  expect(active?.matches(LIVE) || active?.querySelector(LIVE)).toBeFalsy();
}
