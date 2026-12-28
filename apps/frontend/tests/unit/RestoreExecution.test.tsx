/**
 * Tests for RestoreExecution component — step-by-step restore progress
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, act } from "@testing-library/react";
import React from "react";
import { ApiError } from "../../src/api/types";
import type { RestoreWizardResponse } from "../../src/api/restore";
import { expectReadOnce } from "./helpers/readOnce";
import { expectNoRawText } from "./helpers/translatedError";

let mockRestoreData: unknown = null;
let mockIsPending = false;
let mockError: Error | null = null;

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
    deviceId: "ABC123",
    // the state of the request the wizard page sent
    get run() {
      return {
        data: (mockRestoreData ?? undefined) as RestoreWizardResponse | undefined,
        isPending: mockIsPending,
        error: mockError,
      };
    },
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

  it.each([
    ["refused", new ApiError("x", { status: 503 }), "Retry"],
    ["lost", new TypeError("Failed to fetch"), "Restore again"],
    [
      "second",
      new ApiError("x", { status: 409, code: "restore_already_running" }),
      "Restore again",
    ],
    ["third", new ApiError("x", { status: 409, code: "speaker_change_running" }), "Retry"],
  ])("a %s restore reads its text once: the focus goes to the button", async (_n, error, name) => {
    mockIsPending = true;
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    const { rerender } = render(<RestoreExecution {...defaultProps} />);
    (document.activeElement as HTMLElement).blur();
    mockIsPending = false;
    mockError = error;
    rerender(<RestoreExecution {...defaultProps} run={defaultProps.run} />);
    expect(screen.getByRole("button", { name })).toHaveFocus();
    expectReadOnce();
  });

  it("a restore that already runs is no failure: nothing was started, wait (UA-039)", async () => {
    mockError = new ApiError("raw", { status: 409, code: "restore_already_running" });
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    render(<RestoreExecution {...defaultProps} />);
    const box = screen.getByRole("alert");
    expect(box).toHaveTextContent(/Restore already running/);
    expect(box).toHaveTextContent(/Nothing was changed/);
    expect(box).toHaveTextContent(/Wait about 15 minutes/);
    expect(box).not.toHaveTextContent(/Wait 15 minutes/); // said once
    expect(box).toHaveTextContent(/do not cut its power/);
    expect(box).toHaveClass("wz-status--warning");
    expect(screen.queryByText(/Restore failed|Outcome unknown/)).toBeNull();
    expectNoRawText(document, "raw");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(defaultProps.onPrevious).toHaveBeenCalledTimes(1);
  });

  it("a restore refused because of another change was not started and did not fail (UA-039)", async () => {
    mockError = new ApiError("raw", { status: 409, code: "speaker_change_running" });
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    render(<RestoreExecution {...defaultProps} />);
    const box = screen.getByRole("alert");
    expect(box).toHaveTextContent(/Restore not started/);
    expect(screen.getByRole("heading", { name: "Restore result" })).toBeInTheDocument();
    expect(screen.queryByText("Restoring device")).toBeNull();
    expect(box).toHaveTextContent(/Another change to this speaker is running/);
    expect(box).toHaveTextContent(/Wait until the change is finished/);
    expect(box).toHaveClass("wz-status--warning");
    expect(
      screen.queryByText(/Restore failed|Outcome unknown|already running|restarts by/)
    ).toBeNull();
    expectNoRawText(document, "raw");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(defaultProps.onRetry).toHaveBeenCalledTimes(1);
  });

  it("another conflict is still a failed restore", async () => {
    mockError = new ApiError("raw", { status: 409, code: "device_unreachable" });
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    render(<RestoreExecution {...defaultProps} />);
    expect(screen.getByRole("alert")).toHaveTextContent(/Restore failed/);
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

  it("coming back from the check shows the finished restore as it was left (plan W8)", async () => {
    const steps = [
      { name: "config", status: "completed", message: "Done", error: null, duration_seconds: 8.3 },
    ];
    mockRestoreData = { success: true, total_duration_seconds: 8.3, steps };
    const onComplete = vi.fn();
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    render(<RestoreExecution {...defaultProps} onComplete={onComplete} />).unmount();
    render(<RestoreExecution {...defaultProps} onComplete={onComplete} />);
    expect(screen.getByText("Restore complete")).toBeInTheDocument();
    expect(screen.getByText(/Going back does not run anything again/)).toBeInTheDocument();
    expect(screen.getByText("Log (1)").closest("details")).toHaveAttribute("open");
    fireEvent.click(screen.getByRole("button", { name: /continue/i }));
    expect(onComplete).toHaveBeenCalledWith(steps);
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
