/**
 * ToastContext with the real Toast: every toast is a fresh instance (SHELL-07)
 * and timing stays operable (SHELL-06).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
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

describe("ToastProvider lifecycle", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives a new toast its full duration instead of the previous toast's running timer", () => {
    setup();
    act(() => api.show("First", "success", 2000));
    act(() => {
      vi.advanceTimersByTime(1900);
    });
    act(() => api.show("Second", "success", 2000));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText("Second")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByText("Second")).not.toBeInTheDocument();
  });

  it("shows a new toast right after the previous one was closed", () => {
    setup();
    act(() => api.show("Saved", "success"));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    act(() => api.show("Device failed", "error"));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText("Device failed")).toBeInTheDocument();
  });

  it("shows a toast with the same text again after it was closed", () => {
    setup();
    act(() => api.show("Saved", "success", 1000));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByText("Saved")).not.toBeInTheDocument();
    act(() => api.show("Saved", "success", 1000));
    expect(screen.getByText("Saved")).toBeInTheDocument();
  });

  it("keeps an action toast until the user acts on it", () => {
    setup();
    const onClick = vi.fn();
    act(() => api.show("Offline", "warning", { action: { label: "Retry", onClick } }));
    act(() => {
      vi.advanceTimersByTime(60000);
    });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("leaves no timer behind when the provider unmounts", () => {
    const { unmount } = setup();
    act(() => api.show("Saved", "success", 1000));
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
