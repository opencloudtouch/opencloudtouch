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
import Toast from "../../src/components/Toast";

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
    it("should auto-hide after the default duration (at least 6 seconds)", async () => {
      const mockOnClose = vi.fn();
      render(<Toast message="Test message" onClose={mockOnClose} />);

      // Initially visible
      expect(screen.getByText("Test message")).toBeInTheDocument();

      await act(async () => {
        vi.advanceTimersByTime(5999);
      });
      expect(mockOnClose).not.toHaveBeenCalled();

      await act(async () => {
        vi.advanceTimersByTime(1);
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
    // SHELL-08: the toast is mounted into an existing live region by ToastProvider
    // (tests/unit/contexts/ToastContext.lifecycle.test.tsx); it is no live region itself.
    it.each(["error", "warning", "success", "info"] as const)(
      "is not a freshly mounted live region itself (%s)",
      (type) => {
        render(<Toast message="Message" type={type} />);
        const toast = screen.getByText("Message").closest(".toast");
        expect(toast?.tagName).toBe("DIV");
        expect(toast).not.toHaveAttribute("role");
        expect(toast).not.toHaveAttribute("aria-live");
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
        expect(screen.queryByRole("status")).not.toBeInTheDocument();
      }
    );
  });

  describe("persistent toast with an action", () => {
    it("stays after the duration, runs the action and reports a manual close", () => {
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

      act(() => {
        vi.advanceTimersByTime(10000);
      });
      expect(screen.getByText("AUX not reachable")).toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(onAction).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole("button", { name: "Close" }));
      expect(onDismiss).toHaveBeenCalledTimes(1);
    });
  });

  describe("timing is operable (WCAG 2.2.1)", () => {
    it("scales the default duration with the message length", () => {
      const onClose = vi.fn();
      const long = "x".repeat(400);
      render(<Toast message={long} onClose={onClose} />);
      act(() => {
        vi.advanceTimersByTime(6000);
      });
      expect(onClose).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(30000);
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("does not auto-dismiss a toast that carries an action, even when not persistent", () => {
      const onClose = vi.fn();
      render(
        <Toast
          message="Device offline"
          type="info"
          duration={1000}
          action={{ label: "Try again", onClick: vi.fn() }}
          onClose={onClose}
        />
      );
      act(() => {
        vi.advanceTimersByTime(60000);
      });
      expect(screen.getByText("Device offline")).toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
    });

    it("does not auto-dismiss error toasts", () => {
      const onClose = vi.fn();
      render(<Toast message="Save failed" type="error" duration={1000} onClose={onClose} />);
      act(() => {
        vi.advanceTimersByTime(60000);
      });
      expect(screen.getByText("Save failed")).toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
    });

    it("pauses while hovered and resumes with the remaining time", () => {
      const onClose = vi.fn();
      render(<Toast message="Saved" type="success" duration={2000} onClose={onClose} />);
      const toast = screen.getByText("Saved").closest(".toast") as HTMLElement;
      act(() => {
        vi.advanceTimersByTime(1500);
      });
      fireEvent.mouseEnter(toast);
      act(() => {
        vi.advanceTimersByTime(10000);
      });
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByText("Saved")).toBeInTheDocument();
      fireEvent.mouseLeave(toast);
      act(() => {
        vi.advanceTimersByTime(499);
      });
      expect(onClose).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("pauses while focus is inside the toast", () => {
      const onClose = vi.fn();
      render(<Toast message="Saved" type="success" duration={2000} onClose={onClose} />);
      const close = screen.getByRole("button", { name: "Close" });
      act(() => close.focus());
      act(() => {
        vi.advanceTimersByTime(10000);
      });
      expect(onClose).not.toHaveBeenCalled();
      act(() => close.blur());
      act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  describe("timers never outlive the toast (SHELL-07)", () => {
    it("closes synchronously on the close button and leaves no pending timer", () => {
      const onClose = vi.fn();
      const onDismiss = vi.fn();
      render(<Toast message="Saved" onClose={onClose} onDismiss={onDismiss} />);
      fireEvent.click(screen.getByRole("button", { name: "Close" }));
      expect(onDismiss).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("clears its auto-hide timer on unmount", () => {
      const onClose = vi.fn();
      const { unmount } = render(<Toast message="Saved" duration={1000} onClose={onClose} />);
      unmount();
      expect(vi.getTimerCount()).toBe(0);
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(onClose).not.toHaveBeenCalled();
    });
  });
});
