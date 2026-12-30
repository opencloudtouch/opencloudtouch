/**
 * Tests for Toast.tsx
 *
 * User Story: "Als User möchte ich visuelles Feedback für Aktionen erhalten"
 *
 * Focus: Functional tests for toast notifications
 * - Display messages with different types (success, error, warning, info)
 * - Auto-hide after duration
 * - Manual close button
 * - Proper styling per type
 * - Visibility lifecycle
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import React from "react";
import Toast from "../../src/components/Toast";
import { AnnouncerProvider } from "../../src/contexts/AnnouncerContext";

describe("Toast Component", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe("Display & Types", () => {
    it("should display toast with success type", () => {
      render(<Toast message="Operation successful!" type="success" />);

      expect(screen.getByText("Operation successful!")).toBeInTheDocument();
      // Check toast container CSS class (use container query)
      const toastContainer = screen.getByText("Operation successful!").closest(".toast");
      expect(toastContainer).toHaveClass("toast-success");
      expect(toastContainer).toHaveClass("toast-visible");
    });

    it("should display toast with error type", () => {
      render(<Toast message="Something went wrong!" type="error" />);

      const toastContainer = screen.getByText("Something went wrong!").closest(".toast");
      expect(toastContainer).toHaveClass("toast-error");
    });

    it("should display toast with warning type", () => {
      render(<Toast message="This is a warning" type="warning" />);

      const toastContainer = screen.getByText("This is a warning").closest(".toast");
      expect(toastContainer).toHaveClass("toast-warning");
    });

    it("should default to info type when not specified", () => {
      render(<Toast message="Information" />);

      const toastContainer = screen.getByText("Information").closest(".toast");
      expect(toastContainer).toHaveClass("toast-info");
    });
  });

  describe("Auto-Hide Behavior", () => {
    it("should auto-hide after default duration (5 seconds)", async () => {
      const mockOnClose = vi.fn();
      render(<Toast message="Test message" onClose={mockOnClose} />);

      // Initially visible
      expect(screen.getByText("Test message")).toBeInTheDocument();

      // Fast-forward 5 seconds
      await act(async () => {
        vi.advanceTimersByTime(5000);
      });

      // Should be hidden (component sets visibility to false)
      // Wait for fade-out animation + onClose callback
      await act(async () => {
        vi.advanceTimersByTime(300);
      });

      expect(mockOnClose).toHaveBeenCalledTimes(1);
    });

    it("should respect custom duration", async () => {
      const mockOnClose = vi.fn();
      render(<Toast message="Test message" duration={2000} onClose={mockOnClose} />);

      // Fast-forward 2 seconds
      await act(async () => {
        vi.advanceTimersByTime(2000);
      });

      // Wait for fade-out animation
      await act(async () => {
        vi.advanceTimersByTime(300);
      });

      expect(mockOnClose).toHaveBeenCalledTimes(1);
    });

    it("should not crash when onClose is not provided, and hides the toast", async () => {
      render(<Toast message="Test message" />);
      expect(screen.getByText("Test message")).toBeInTheDocument();

      // Sole cover of the `if (onClose)` false arm inside the auto-hide timer:
      // capture any throw explicitly instead of just letting an uncaught error
      // fail the test implicitly.
      let thrown: unknown = null;
      try {
        await act(async () => {
          vi.runAllTimers();
        });
      } catch (err) {
        thrown = err;
      }
      expect(thrown).toBeNull();

      // The auto-hide path must still run to completion (isVisible -> false,
      // component renders null) even though there's no onClose to call.
      expect(screen.queryByText("Test message")).not.toBeInTheDocument();
    });
  });

  describe("Manual Close", () => {
    it("should close immediately when close button clicked", async () => {
      const mockOnClose = vi.fn();
      render(<Toast message="Test message" onClose={mockOnClose} />);

      // Click close button (use aria-label)
      fireEvent.click(screen.getByRole("button", { name: "Close" }));

      // Wait for fade-out animation
      await act(async () => {
        vi.advanceTimersByTime(300);
      });

      expect(mockOnClose).toHaveBeenCalledTimes(1);
    });
  });

  describe("Accessibility", () => {
    it("should have aria-label on close button for screen readers", () => {
      render(<Toast message="Test message" />);

      expect(screen.getByRole("button", { name: "Close" })).toHaveAttribute("aria-label", "Close");
    });
  });

  describe("screen reader announcements", () => {
    const renderAnnounced = (toast: React.ReactElement) =>
      render(<AnnouncerProvider>{toast}</AnnouncerProvider>);

    it("reads errors and warnings out at once, from a region that was there before", () => {
      const { unmount } = renderAnnounced(<Toast message="Failed!" type="error" />);
      expect(screen.getByTestId("announcer-assertive")).toHaveTextContent("Failed!");
      expect(screen.getByTestId("announcer-polite")).toBeEmptyDOMElement();
      unmount();
      renderAnnounced(<Toast message="Careful" type="warning" />);
      expect(screen.getByTestId("announcer-assertive")).toHaveTextContent("Careful");
    });

    it("reads success and info out politely", () => {
      const { unmount } = renderAnnounced(<Toast message="Saved" type="success" />);
      expect(screen.getByTestId("announcer-polite")).toHaveTextContent("Saved");
      expect(screen.getByTestId("announcer-assertive")).toBeEmptyDOMElement();
      unmount();
      renderAnnounced(<Toast message="FYI" type="info" />);
      expect(screen.getByTestId("announcer-polite")).toHaveTextContent("FYI");
    });

    it("carries no live region itself, so nothing is read twice", () => {
      render(<Toast message="Failed!" type="error" />);
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
    });
  });

  describe("countdown while the user is at the toast (UA-004)", () => {
    const tick = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

    it("stops while the pointer is over it and starts anew afterwards", () => {
      render(<Toast message="Hover me" duration={5000} />);
      const toast = screen.getByText("Hover me").closest(".toast")!;
      tick(4000);
      fireEvent.pointerEnter(toast);
      tick(20000);
      expect(screen.getByText("Hover me")).toBeInTheDocument();
      fireEvent.pointerLeave(toast);
      tick(4999);
      expect(screen.getByText("Hover me")).toBeInTheDocument();
      tick(1);
      expect(screen.queryByText("Hover me")).not.toBeInTheDocument();
    });

    it("stops while the focus is inside, also when it moves between its buttons", () => {
      render(
        <>
          <button>outside</button>
          <Toast message="Focus me" action={{ label: "Retry", onClick: vi.fn() }} />
        </>
      );
      act(() => screen.getByRole("button", { name: "Retry" }).focus());
      act(() => screen.getByRole("button", { name: "Close" }).focus());
      tick(20000);
      expect(screen.getByText("Focus me")).toBeInTheDocument();
      act(() => screen.getByRole("button", { name: "outside" }).focus());
      tick(5000);
      expect(screen.queryByText("Focus me")).not.toBeInTheDocument();
    });
  });

  it("gives the focus back to where the user came from when it is closed (UA-066)", () => {
    render(
      <>
        <button>opener</button>
        <Toast message="Done" />
      </>
    );
    const opener = screen.getByRole("button", { name: "opener" });
    const close = screen.getByRole("button", { name: "Close" });
    act(() => opener.focus());
    act(() => close.focus());
    fireEvent.click(close);
    expect(opener).toHaveFocus();
  });

  it("the close button has a tooltip (UA-074)", () => {
    render(<Toast message="Done" />);
    expect(screen.getByRole("button", { name: "Close" })).toHaveAttribute("title", "Close");
  });

  describe("persistent toast with an action", () => {
    const setup = () => {
      const onAction = vi.fn();
      const onDismiss = vi.fn();
      const onClose = vi.fn();
      render(
        <Toast
          message="AUX not reachable"
          type="error"
          duration={1000}
          persistent
          action={{ label: "Try again", onClick: onAction }}
          onDismiss={onDismiss}
          onClose={onClose}
        />
      );
      return { onAction, onDismiss, onClose };
    };
    const button = (name: string) => screen.getByRole("button", { name });

    it("stays after the duration and reports a manual close", () => {
      const { onDismiss, onClose } = setup();
      act(() => void vi.advanceTimersByTime(600_000));
      expect(screen.getByText("AUX not reachable")).toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();

      fireEvent.click(button("Close"));
      expect(onDismiss).toHaveBeenCalledTimes(1);
      expect(screen.queryByText("AUX not reachable")).not.toBeInTheDocument();
    });

    it("goes away when its action is used, which runs once (UA-036)", () => {
      const { onAction, onDismiss, onClose } = setup();
      fireEvent.click(button("Try again"));
      expect(onAction).toHaveBeenCalledTimes(1);
      expect(screen.queryByText("AUX not reachable")).not.toBeInTheDocument();
      act(() => void vi.advanceTimersByTime(300));
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(onDismiss).not.toHaveBeenCalled();
    });
  });
});
