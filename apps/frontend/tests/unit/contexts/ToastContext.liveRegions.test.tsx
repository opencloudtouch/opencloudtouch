/**
 * SHELL-08: toast announcements go into live regions that are mounted empty with the provider,
 * inside a labelled region. No toast is a freshly mounted, pre-filled live region.
 */
import { describe, it, expect } from "vitest";
import { render, screen, act, within } from "@testing-library/react";
import {
  ToastProvider,
  useToast,
  type ToastContextValue,
} from "../../../src/contexts/ToastContext";

let api: ToastContextValue;
function Capture() {
  api = useToast();
  return null;
}

function setup() {
  return render(
    <ToastProvider>
      <Capture />
    </ToastProvider>
  );
}

const polite = () => screen.getByTestId("toast-live-polite");
const assertive = () => screen.getByTestId("toast-live-assertive");

describe("ToastProvider live regions", () => {
  it("mounts both live regions empty inside a labelled region before any toast", () => {
    setup();
    const region = polite().closest("section");
    expect(region).not.toBeNull();
    expect(region).toHaveAttribute("aria-label");
    expect(region).toContainElement(assertive());
    expect(polite()).toHaveAttribute("aria-live", "polite");
    expect(assertive()).toHaveAttribute("aria-live", "assertive");
    expect(polite()).toBeEmptyDOMElement();
    expect(assertive()).toBeEmptyDOMElement();
  });

  it.each([
    ["success", "polite"],
    ["info", "polite"],
    ["warning", "assertive"],
    ["error", "assertive"],
  ] as const)("puts a %s toast into the existing %s region", (type, regionName) => {
    setup();
    const before = { polite: polite(), assertive: assertive() };
    act(() => api.show("Hello", type));
    expect(polite()).toBe(before.polite);
    expect(assertive()).toBe(before.assertive);
    const target = regionName === "polite" ? polite() : assertive();
    const other = regionName === "polite" ? assertive() : polite();
    expect(within(target).getByText("Hello")).toBeInTheDocument();
    expect(other).toBeEmptyDOMElement();
  });

  it("moves a replacing error toast into the assertive region and empties the polite one", () => {
    setup();
    act(() => api.show("Saved", "success"));
    act(() => api.show("Failed", "error"));
    expect(polite()).toBeEmptyDOMElement();
    expect(within(assertive()).getByText("Failed")).toBeInTheDocument();
    act(() => api.hide());
    expect(assertive()).toBeEmptyDOMElement();
  });
});
