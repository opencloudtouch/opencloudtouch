/**
 * Tests for ToastContext: the global toast API (show, hide) on top of the library queue and region.
 *
 * Covers what the former Toast component tests covered: types and announcements, auto-hide, manual close,
 * persistent toasts with an action; plus the queue (at most three visible) and the onDismiss contract.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, render, screen, fireEvent, act } from "@testing-library/react";
import {
  ToastProvider,
  useToast,
  type ToastContextValue,
} from "../../../src/contexts/ToastContext";

let ctx: ToastContextValue;

function Capture() {
  ctx = useToast();
  return null;
}

function setup() {
  return render(
    <ToastProvider>
      <Capture />
    </ToastProvider>
  );
}

/** the leave move of a closing toast takes 0 ms with reduced motion and 220 ms otherwise */
const settle = () => act(() => void vi.advanceTimersByTime(300));

describe("ToastContext", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders a labelled, empty region and no toast before show() is called", () => {
    setup();
    expect(screen.getByRole("region", { name: "Notifications" })).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows an info toast by default and hide() closes it again", () => {
    setup();
    act(() => ctx.show("Hello"));
    expect(screen.getByRole("status")).toHaveTextContent("Hello");

    act(() => ctx.hide());
    settle();
    expect(screen.queryByText("Hello")).toBeNull();
  });

  it("announces errors assertively (alert) and the other types politely (status)", () => {
    setup();
    act(() => ctx.show("Failed!", "error"));
    expect(screen.getByRole("alert")).toHaveTextContent("Failed!");
    act(() => ctx.show("Careful", "warning"));
    act(() => ctx.show("Saved", "success"));
    act(() => ctx.show("FYI", "info"));
    expect(screen.getAllByRole("status").map((el) => el.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining("Saved")])
    );
  });

  it("closes itself after 5 s (info) and after a custom duration given as a number", () => {
    setup();
    act(() => ctx.show("Default"));
    act(() => void vi.advanceTimersByTime(4900));
    expect(screen.getByText("Default")).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(200));
    settle();
    expect(screen.queryByText("Default")).toBeNull();

    act(() => ctx.show("Short", "info", 2000));
    act(() => void vi.advanceTimersByTime(2100));
    settle();
    expect(screen.queryByText("Short")).toBeNull();
  });

  it("closes with the close button", () => {
    setup();
    act(() => ctx.show("Test message"));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    settle();
    expect(screen.queryByText("Test message")).toBeNull();
  });

  it("shows at most three toasts at once, the rest waits for a free place", () => {
    setup();
    act(() => {
      for (const n of [1, 2, 3, 4]) ctx.show(`Message ${n}`, "info", { persistent: true });
    });
    expect(screen.getAllByRole("status")).toHaveLength(3);
    expect(screen.queryByText("Message 4")).toBeNull();

    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]!);
    settle();
    expect(screen.getByText("Message 4")).toBeInTheDocument();
  });

  it("keeps a persistent toast with an action: the action runs and closes it without onDismiss; the close button reports onDismiss", () => {
    setup();
    const onAction = vi.fn();
    const onDismiss = vi.fn();
    act(() =>
      ctx.show("AUX not reachable", "error", {
        persistent: true,
        action: { label: "Try again", onClick: onAction },
        onDismiss,
      })
    );

    act(() => void vi.advanceTimersByTime(60_000));
    expect(screen.getByText("AUX not reachable")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onAction).toHaveBeenCalledTimes(1);
    settle();
    expect(screen.queryByText("AUX not reachable")).toBeNull();
    expect(onDismiss).not.toHaveBeenCalled();

    act(() => ctx.show("Again", "error", { persistent: true, onDismiss }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("does not call onDismiss when the toast closes by itself or through hide()", () => {
    setup();
    const onDismiss = vi.fn();
    act(() => ctx.show("Auto", "info", { duration: 1000, onDismiss }));
    act(() => void vi.advanceTimersByTime(1100));
    settle();
    act(() => ctx.show("Hidden", "info", { persistent: true, onDismiss }));
    act(() => ctx.hide());
    settle();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("throws when used outside a ToastProvider", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(() => renderHook(() => useToast())).toThrow(
      "useToast must be used within ToastProvider"
    );

    errorSpy.mockRestore();
  });
});
