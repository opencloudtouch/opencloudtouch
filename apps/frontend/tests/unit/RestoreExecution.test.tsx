/**
 * Tests for RestoreExecution component — step-by-step restore progress
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { expectNoRawText } from "./helpers/translatedError";

const mockRestore = vi.fn();
let mockRestoreData: unknown = null;
let mockIsPending = false;
let mockError: Error | null = null;

vi.mock("../../src/hooks/useRestore", () => ({
  useExecuteRestore: () => ({
    mutate: mockRestore,
    data: mockRestoreData,
    isPending: mockIsPending,
    error: mockError,
  }),
}));

vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => (
      <div {...props}>{children}</div>
    ),
  },
  AnimatePresence: ({ children }: React.PropsWithChildren) => children,
}));

describe("RestoreExecution", () => {
  const defaultProps = {
    stepNumber: 3,
    deviceIp: "192.168.1.100",
    deviceId: "ABC123",
    restoreType: "clean" as const,
    backupSet: null,
    onComplete: vi.fn(),
    onPrevious: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockRestoreData = null;
    mockIsPending = false;
    mockError = null;
  });

  it("triggers restore on mount", async () => {
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    render(<RestoreExecution {...defaultProps} />);
    expect(mockRestore).toHaveBeenCalledWith(
      expect.objectContaining({
        device_ip: "192.168.1.100",
        device_id: "ABC123",
        restore_type: "clean",
        backup_set: null,
        skip_snapshot: false,
      })
    );
  });

  it("shows loading state during restore", async () => {
    mockIsPending = true;
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    render(<RestoreExecution {...defaultProps} />);
    expect(screen.getByText("Restore in progress...")).toBeInTheDocument();
  });

  it("shows error when restore fails", async () => {
    mockError = new Error("SSH timeout");
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    render(<RestoreExecution {...defaultProps} />);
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
    render(<RestoreExecution {...defaultProps} />);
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
    render(<RestoreExecution {...defaultProps} />);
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
    const { container } = render(<RestoreExecution {...defaultProps} />);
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
    render(<RestoreExecution {...defaultProps} />);
    await waitFor(() => {
      expect(screen.getByText("Failed to clean hosts")).toBeInTheDocument();
      expect(document.body.textContent).not.toContain("Permission denied"); // raw device error is not shown
    });
  });

  it("reports the running state and shows the do-not-restart warning", async () => {
    mockIsPending = true;
    const onRunningChange = vi.fn();
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    const { unmount } = render(
      <RestoreExecution {...defaultProps} onRunningChange={onRunningChange} />
    );
    expect(onRunningChange).toHaveBeenLastCalledWith(true);
    expect(screen.getByText(/do not restart the device/i)).toBeInTheDocument();
    unmount();
    expect(onRunningChange).toHaveBeenLastCalledWith(false);
  });
});
