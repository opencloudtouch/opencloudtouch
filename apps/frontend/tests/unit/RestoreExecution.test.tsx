/**
 * Tests for RestoreExecution component — step-by-step restore progress
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, act } from "@testing-library/react";
import React from "react";
import { ApiError } from "../../src/api/types";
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

let connectionCallback: ((data: { connection_state: string }) => void) | null = null;
vi.mock("../../src/contexts/DeviceEventContext", () => ({
  useDeviceEventContext: () => ({
    subscribe: (type: string, _id: string, cb: (data: { connection_state: string }) => void) => {
      if (type === "connection") connectionCallback = cb;
      return () => undefined;
    },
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
    deviceIp: "192.168.1.100",
    deviceId: "ABC123",
    restoreType: "clean" as const,
    backupSet: null,
    onComplete: vi.fn(),
    onPrevious: vi.fn(),
    onRetry: vi.fn(),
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
      }),
      expect.objectContaining({ onSuccess: expect.any(Function) })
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
    mockError = new ApiError("SSH timeout", { status: 503, code: "device_unreachable" });
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    render(<RestoreExecution {...defaultProps} />);
    expectNoRawText(document, "SSH timeout");
    expect(screen.getByRole("alert")).toHaveTextContent(/Restore failed/);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(defaultProps.onRetry).toHaveBeenCalledTimes(1);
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

  it("names the backup the restore came from", async () => {
    mockRestoreData = { success: true, total_duration_seconds: 1, steps: [] };
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    render(
      <RestoreExecution
        {...defaultProps}
        restoreType="backup"
        backupSet={{
          device_id: "ABC123",
          backup_date: "20261211-081400",
          files: [],
          is_legacy: false,
          is_match: true,
        }}
      />
    );
    expect(screen.getByText("Restore result")).toBeInTheDocument();
    expect(screen.getByText(/From the backup of 12\/11\/2026, 08:14 AM UTC/)).toBeInTheDocument();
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

  it("reports the running state to the wizard and shows the do-not-restart warning", async () => {
    mockIsPending = true;
    const reportBusy = vi.fn();
    const { WizardBusyContext } = await import("../../src/hooks/useWizardState");
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    const { unmount } = render(
      <WizardBusyContext value={reportBusy}>
        <RestoreExecution {...defaultProps} />
      </WizardBusyContext>
    );
    expect(reportBusy).toHaveBeenLastCalledWith(true);
    expect(screen.getByText(/do not restart the speaker/i)).toBeInTheDocument();
    unmount();
    expect(reportBusy).toHaveBeenLastCalledWith(false);
  });

  it("going back from the check shows the finished restore and does not start it again (plan W8)", async () => {
    const result = {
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
    // The mutation reports its result through the onSuccess option, as TanStack Query does
    mockRestore.mockImplementationOnce((_request, options?: { onSuccess?: (r: unknown) => void }) =>
      options?.onSuccess?.(result)
    );
    const onComplete = vi.fn();
    const { WizardMemoryContext } = await import("../../src/hooks/useWizardState");
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    const memory = new Map<string, unknown>();
    const ui = (
      <WizardMemoryContext value={memory}>
        <RestoreExecution {...defaultProps} onComplete={onComplete} />
      </WizardMemoryContext>
    );
    const first = render(ui);
    first.unmount();

    // A fresh mount (the user came back from the check) has no mutation data of its own
    render(ui);
    expect(mockRestore).toHaveBeenCalledTimes(1);
    // the result as it was left, with the log open and a promise that nothing runs again
    expect(screen.getByText("Restore complete")).toBeInTheDocument();
    expect(screen.getByText(/Going back does not run anything again/)).toBeInTheDocument();
    expect(screen.getByText("Log (1)").closest("details")).toHaveAttribute("open");
    fireEvent.click(screen.getByRole("button", { name: /continue/i }));
    expect(onComplete).toHaveBeenCalledWith(result.steps);
  });

  it("records the speaker's restart seen during the restore for the check step (plan W7)", async () => {
    const { WizardMemoryContext } = await import("../../src/hooks/useWizardState");
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    const memory = new Map<string, unknown>();
    render(
      <WizardMemoryContext value={memory}>
        <RestoreExecution {...defaultProps} />
      </WizardMemoryContext>
    );
    expect(memory.get("restore:restart")).toBe("none");
    await act(async () => connectionCallback?.({ connection_state: "connected" }));
    expect(memory.get("restore:restart")).toBe("none");
    await act(async () => connectionCallback?.({ connection_state: "reconnecting" }));
    expect(memory.get("restore:restart")).toBe("gone");
    await act(async () => connectionCallback?.({ connection_state: "connected" }));
    expect(memory.get("restore:restart")).toBe("back");
  });
});
