/**
 * Tests for RestoreExecution component — step-by-step restore progress
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent, act } from "@testing-library/react";
import React from "react";
import { expectNoRawText } from "./helpers/translatedError";

import { ApiError } from "../../src/api/types";
import type { RestoreWizardResponse } from "../../src/api/restore";

let mockRestoreData: unknown = null;
let mockIsPending = false;
let mockError: Error | null = null;

vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => (
      <div {...props}>{children}</div>
    ),
  },
  AnimatePresence: ({ children }: React.PropsWithChildren) => children,
}));

describe("RestoreExecution", () => {
  const baseProps = {
    stepNumber: 3,
    onComplete: vi.fn(),
    onCheckDevice: vi.fn(),
    onRetry: vi.fn(),
    onPrevious: vi.fn(),
  };
  // getter: each test sets the mock state before rendering
  const props = () => ({
    ...baseProps,
    data: (mockRestoreData ?? undefined) as RestoreWizardResponse | undefined,
    isPending: mockIsPending,
    error: mockError,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockRestoreData = null;
    mockIsPending = false;
    mockError = null;
  });

  it("never starts a restore by itself (REC-01): it only shows the wizard's request state", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    render(<RestoreExecution {...props()} />);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("shows loading state during restore", async () => {
    mockIsPending = true;
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    render(<RestoreExecution {...props()} />);
    expect(screen.getByText("Restore in progress...")).toBeInTheDocument();
  });

  it("shows error when restore fails", async () => {
    mockError = new Error("SSH timeout");
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    render(<RestoreExecution {...props()} />);
    expectNoRawText(document, "SSH timeout");
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("shows step results when restore completes", async () => {
    mockRestoreData = {
      success: true,
      total_duration_seconds: 12.5,
      steps: [
        {
          name: "config",
          status: "completed",
          message: "Config restored",
          error: null,
          duration_seconds: 3.2,
        },
        {
          name: "presets",
          status: "completed",
          message: "Presets cleared",
          error: null,
          duration_seconds: 1.1,
        },
        {
          name: "hosts",
          status: "completed",
          message: "/etc/hosts cleaned",
          error: null,
          duration_seconds: 0.8,
        },
      ],
    };
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    render(<RestoreExecution {...props()} />);
    await waitFor(() => {
      expect(screen.getByText("Config restored")).toBeInTheDocument();
      expect(screen.getByText("Presets cleared")).toBeInTheDocument();
      expect(screen.getByText("/etc/hosts cleaned")).toBeInTheDocument();
    });
  });

  it("shows a readable label for the ntp restore step, not the raw step name", async () => {
    mockRestoreData = {
      success: true,
      total_duration_seconds: 4.0,
      steps: [
        {
          name: "ntp",
          status: "completed",
          message: "NTP servers restored from backup",
          error: null,
          duration_seconds: 0.3,
        },
      ],
    };
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    render(<RestoreExecution {...props()} />);
    await waitFor(() => {
      expect(screen.getByText("/etc/ntpservers.txt")).toBeInTheDocument();
      expect(screen.queryByText("ntp")).not.toBeInTheDocument();
    });
  });

  it("shows success message with total time", async () => {
    mockRestoreData = {
      success: true,
      total_duration_seconds: 8.3,
      steps: [
        {
          name: "config",
          status: "completed",
          message: "Done",
          error: null,
          duration_seconds: 8.3,
        },
      ],
    };
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    const { container } = render(<RestoreExecution {...props()} />);
    expect(container.textContent).toContain("8.3s");
  });

  it("shows failed step with the translated message only", async () => {
    mockRestoreData = {
      success: false,
      total_duration_seconds: 5.0,
      steps: [
        {
          name: "hosts",
          status: "failed",
          message: "Failed to clean hosts",
          error: "Permission denied",
          duration_seconds: 0.5,
        },
      ],
    };
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    render(<RestoreExecution {...props()} />);
    await waitFor(() => {
      expect(screen.getByText("Failed to clean hosts")).toBeInTheDocument();
      expect(document.body.textContent).not.toContain("Permission denied"); // raw device error is not shown
    });
  });

  it("shows the do-not-restart warning while running", async () => {
    mockIsPending = true;
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    render(<RestoreExecution {...props()} />);
    expect(screen.getByText(/do not restart the device/i)).toBeInTheDocument();
  });

  it("reports a lost connection as outcome unknown with a speaker check (REC-08)", async () => {
    mockError = new TypeError("Failed to fetch");
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    render(<RestoreExecution {...props()} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Outcome unknown");
    expect(document.body.textContent).not.toMatch(/Restore failed/);
    expectNoRawText(document, "Failed to fetch");
    fireEvent.click(screen.getByRole("button", { name: "Check the speaker" }));
    expect(baseProps.onCheckDevice).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(baseProps.onRetry).toHaveBeenCalledOnce();
  });

  it("treats a gateway timeout as outcome unknown", async () => {
    mockError = new ApiError("Gateway Timeout", { status: 504 });
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    render(<RestoreExecution {...props()} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Outcome unknown");
  });

  it("reports a server error in full sentences with one next step: Retry in place (REC-08)", async () => {
    mockError = new ApiError("boom", { status: 500 });
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    render(<RestoreExecution {...props()} />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Restore failed");
    expect(alert).toHaveTextContent(/Some steps may already have been applied/);
    expect(alert).not.toHaveTextContent(/Go back/);
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(baseProps.onRetry).toHaveBeenCalledOnce();
  });

  it("names the partial state of an incomplete restore and offers Retry", async () => {
    mockRestoreData = {
      success: false,
      total_duration_seconds: 1,
      steps: [{ name: "hosts", status: "failed", message: "x", error: null, duration_seconds: 1 }],
    };
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    render(<RestoreExecution {...props()} />);
    expect(screen.getByRole("alert")).toHaveTextContent(/may be only partly restored/);
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
  describe("long run (REC-05)", () => {
    afterEach(() => vi.useRealTimers());

    it("shows the elapsed time against the expected 8 to 9 minutes as a determinate progress", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-15T10:00:00Z"));
      mockIsPending = true;
      const { default: RestoreExecution } =
        await import("../../src/components/wizard/RestoreExecution");
      render(<RestoreExecution {...props()} startedAt={Date.now() - 65_000} />);
      const bar = screen.getByRole("progressbar", { name: /1:05 .*8 to 9 minutes/ });
      expect(bar).toHaveAttribute("max", "540");
      expect(bar).toHaveAttribute("value", "65");
      await act(async () => {
        vi.advanceTimersByTime(60_000);
      });
      expect(screen.getByRole("progressbar", { name: /2:05/ })).toHaveAttribute("value", "125");
      expect(screen.queryByText(/longer than usual/)).toBeNull();
    });

    it("says so when the run takes longer than usual", async () => {
      vi.useFakeTimers();
      mockIsPending = true;
      const { default: RestoreExecution } =
        await import("../../src/components/wizard/RestoreExecution");
      render(<RestoreExecution {...props()} startedAt={Date.now() - 600_000} />);
      expect(screen.getByText(/longer than usual/)).toBeInTheDocument();
      expect(screen.getByRole("progressbar")).toHaveAttribute("value", "540");
    });

    it("warns before the page is left or reloaded while the restore runs", async () => {
      mockIsPending = true;
      const { default: RestoreExecution } =
        await import("../../src/components/wizard/RestoreExecution");
      const { rerender } = render(<RestoreExecution {...props()} />);
      const running = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(running);
      expect(running.defaultPrevented).toBe(true);

      mockIsPending = false;
      mockError = new Error("boom");
      rerender(<RestoreExecution {...props()} />);
      const finished = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(finished);
      expect(finished.defaultPrevented).toBe(false);
    });
  });
});
