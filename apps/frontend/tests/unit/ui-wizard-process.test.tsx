/**
 * Component catalog, group C (process): CopyableCode, Countdown, StatusList.
 * Time is driven by fake timers (Date and intervals); the clipboard is mocked.
 */
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  CopyableCode,
  Countdown,
  StatusList,
  type CountdownState,
  type StatusListItem,
} from "../../src/ui/index-wizard";

let errorSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  expect(errorSpy).not.toHaveBeenCalled();
  errorSpy.mockRestore();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Object.defineProperty(document, "hidden", { configurable: true, value: false });
});

const copyLabels = {
  copy: "Copy",
  copied: "Copied",
  retry: "Try again",
  statusCopied: "Copied to the clipboard",
  statusFailed: "Not copied. Text selected, press Ctrl+C.",
  copyAria: "Copy path",
  failedAria: "Copy failed, try again",
};

function mockClipboard(impl: (text: string) => Promise<void>) {
  const writeText = vi.fn(impl);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  return writeText;
}

describe("CopyableCode", () => {
  afterEach(() => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
  });

  it("shows a labelled, focusable code region with a decorative prompt that is not copied", async () => {
    const writeText = mockClipboard(() => Promise.resolve());
    const { container } = render(
      <CopyableCode
        label="Terminal"
        prompt="$ "
        code={"ssh \\\n  root@192.168.1.42"}
        labels={copyLabels}
      />
    );
    const region = screen.getByRole("region", { name: "Terminal" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(container.querySelector(".ui-copycode-prompt")).toHaveAttribute("aria-hidden", "true");
    expect(region).toHaveTextContent("$ ssh");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    });
    expect(writeText).toHaveBeenCalledWith("ssh \\\n  root@192.168.1.42");
  });

  it("success: button and status switch to copied, announced politely, then reset", async () => {
    vi.useFakeTimers();
    mockClipboard(() => Promise.resolve());
    const onCopy = vi.fn();
    render(<CopyableCode label="L" code="x" labels={copyLabels} onCopy={onCopy} />);
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    });
    const btn = screen.getByRole("button", { name: "Copied" });
    expect(btn).toHaveAttribute("data-copy-state", "copied");
    expect(status).toHaveTextContent("Copied to the clipboard");
    expect(status).toHaveAttribute("data-tone", "success");
    expect(onCopy).toHaveBeenCalledWith(true);
    act(() => {
      vi.advanceTimersByTime(2100);
    });
    expect(screen.getByRole("button", { name: "Copy" })).toHaveAttribute("data-copy-state", "idle");
    expect(status).toBeEmptyDOMElement();
  });

  it("failure of the clipboard falls back to the textarea copy and then reports the failure and selects the text", async () => {
    vi.useFakeTimers();
    mockClipboard(() => Promise.reject(new Error("denied")));
    const exec = vi.fn(() => false);
    Object.defineProperty(document, "execCommand", { configurable: true, value: exec });
    const onCopy = vi.fn();
    const { container } = render(
      <CopyableCode label="L" code="remote_services" labels={copyLabels} onCopy={onCopy} />
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    });
    expect(exec).toHaveBeenCalledWith("copy");
    expect(document.querySelector("textarea")).toBeNull();
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Not copied");
    expect(status).toHaveAttribute("data-tone", "error");
    expect(screen.getByRole("button", { name: "Try again" })).toHaveAttribute(
      "data-copy-state",
      "failed"
    );
    expect(onCopy).toHaveBeenCalledWith(false);
    expect(window.getSelection()?.toString()).toBe("remote_services");
    expect(container.querySelector("code")).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(7100);
    });
    expect(screen.getByRole("button", { name: "Copy" })).toBeInTheDocument();
    Object.defineProperty(document, "execCommand", { configurable: true, value: undefined });
  });

  it("without a clipboard API the fallback copy can still succeed", async () => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    Object.defineProperty(document, "execCommand", { configurable: true, value: () => true });
    render(<CopyableCode label="L" code="abc" labels={copyLabels} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    });
    expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();
    Object.defineProperty(document, "execCommand", { configurable: true, value: undefined });
  });

  it("compact variant: icon button switches its aria-label, no head, status hidden on success but visible on failure", async () => {
    vi.useFakeTimers();
    const writeText = mockClipboard(() => Promise.resolve());
    const { container } = render(
      <CopyableCode
        compact
        regionLabel="Backup path"
        code="/media/sda1/x.tar.gz"
        labels={copyLabels}
      />
    );
    expect(container.firstElementChild).toHaveClass("ui-copycode--compact");
    expect(container.querySelector(".ui-copycode-head")).toBeNull();
    expect(screen.getByRole("region", { name: "Backup path" })).toBeInTheDocument();
    const btn = screen.getByRole("button", { name: "Copy path" });
    await act(async () => {
      fireEvent.click(btn);
    });
    expect(writeText).toHaveBeenCalledWith("/media/sda1/x.tar.gz");
    expect(screen.getByRole("button", { name: "Copied" })).toBe(btn);
    expect(screen.getByRole("status")).toHaveClass("visually-hidden");
    expect(screen.getByRole("status")).toHaveTextContent("Copied to the clipboard");

    mockClipboard(() => Promise.reject(new Error("no")));
    Object.defineProperty(document, "execCommand", { configurable: true, value: () => false });
    await act(async () => {
      fireEvent.click(btn);
    });
    expect(screen.getByRole("button", { name: "Copy failed, try again" })).toBe(btn);
    expect(screen.getByRole("status")).not.toHaveClass("visually-hidden");
    Object.defineProperty(document, "execCommand", { configurable: true, value: undefined });
  });

  it("clears its reset timer on unmount", async () => {
    vi.useFakeTimers();
    mockClipboard(() => Promise.resolve());
    const { unmount } = render(<CopyableCode label="L" code="x" labels={copyLabels} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    });
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

const cdLabels = {
  pause: "Pause",
  resume: "Resume",
  check: "Check now",
  checking: "Checking",
  retry: "Try again",
  override: "Device is back",
};
const cdAnnounce = {
  remaining: (s: number) => `${s} seconds left`,
  paused: (s: number) => `Paused at ${s}`,
  resumed: (s: number) => `Resumed at ${s}`,
  checking: "Checking now",
  notReady: "Not ready yet",
  timeout: "Timed out",
  done: "Finished",
};
const cdTexts = {
  paused: { title: "Paused", description: "Waiting for you" },
  checking: { title: "Checking the device" },
  timeout: { title: "Timed out", description: "Maybe a new IP" },
  done: { title: "Device online" },
};

function renderCountdown(props: Partial<React.ComponentProps<typeof Countdown>> = {}) {
  return render(
    <Countdown
      seconds={100}
      title="Rebooting"
      description="Do not unplug"
      labels={cdLabels}
      announcements={cdAnnounce}
      texts={cdTexts}
      barLabel="Wait time"
      barValueText={(s) => `${s} seconds left`}
      {...props}
    />
  );
}

function Parent() {
  const [s, setS] = useState<CountdownState>("running");
  return (
    <>
      <output>{s}</output>
      <Countdown
        seconds={100}
        title="Rebooting"
        labels={cdLabels}
        announcements={cdAnnounce}
        texts={cdTexts}
        barLabel="Wait time"
        state={s}
        onStateChange={setS}
      />
      <button type="button" onClick={() => setS("paused")}>
        external pause
      </button>
    </>
  );
}

const live = () => screen.getByRole("status");

describe("Countdown", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it("is a named group with a timer, a determinate bar and an empty polite status", () => {
    renderCountdown();
    expect(screen.getByRole("group", { name: "Rebooting" })).toHaveClass("ui-countdown");
    const timer = screen.getByRole("timer");
    expect(timer).toHaveTextContent("1:40");
    expect(timer).toHaveAttribute("aria-live", "off");
    const bar = screen.getByRole("progressbar", { name: "Wait time" });
    expect(bar).toHaveAttribute("aria-valuenow", "0");
    expect(bar).toHaveAttribute("aria-valuetext", "100 seconds left");
    expect(live()).toBeEmptyDOMElement();
    expect(live()).toHaveAttribute("aria-live", "polite");
    expect(screen.getByText("Do not unplug")).toBeInTheDocument();
  });

  it("computes the remaining time from the timestamp, not from the number of ticks", () => {
    const onTick = vi.fn();
    renderCountdown({ onTick });
    // one big jump (a throttled tab): 37 s pass in a single step
    act(() => {
      vi.advanceTimersByTime(37_000);
    });
    expect(screen.getByRole("timer")).toHaveTextContent("1:03");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "37");
    expect(onTick).toHaveBeenLastCalledWith(63);
  });

  it("announces every 15 s and at 10 s, but not every second", () => {
    renderCountdown();
    act(() => {
      vi.advanceTimersByTime(9000); // 91 left
    });
    expect(live()).toBeEmptyDOMElement();
    act(() => {
      vi.advanceTimersByTime(1000); // 90 left
    });
    expect(live()).toHaveTextContent("90 seconds left");
    act(() => {
      vi.advanceTimersByTime(14_000); // 76 left, next is 75
    });
    expect(live()).toHaveTextContent("90 seconds left");
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(live()).toHaveTextContent("75 seconds left");
    act(() => {
      vi.advanceTimersByTime(65_000); // 10 left
    });
    expect(live()).toHaveTextContent("10 seconds left");
  });

  it("pause freezes the time, resume continues with the paused remainder", () => {
    const onStateChange = vi.fn();
    renderCountdown({ onStateChange });
    act(() => {
      vi.advanceTimersByTime(20_000);
    });
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(screen.getByRole("group", { name: "Paused" })).toHaveClass("ui-countdown--paused");
    expect(live()).toHaveTextContent("Paused at 80");
    expect(onStateChange).toHaveBeenCalledWith("paused");
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByRole("timer")).toHaveTextContent("1:20");
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(live()).toHaveTextContent("Resumed at 80");
    expect(screen.getByRole("group", { name: "Rebooting" })).not.toHaveClass(
      "ui-countdown--paused"
    );
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByRole("timer")).toHaveTextContent("1:15");
  });

  it("does not redraw while the page is hidden and catches up when it is visible again", () => {
    renderCountdown();
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(screen.getByRole("timer")).toHaveTextContent("1:40");
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(screen.getByRole("timer")).toHaveTextContent("1:10");
  });

  it("time up with expireTo done: done state, no actions, one announcement and onDone", () => {
    const onDone = vi.fn();
    const onTimeout = vi.fn();
    renderCountdown({ seconds: 20, onDone, onTimeout });
    act(() => {
      vi.advanceTimersByTime(20_500);
    });
    expect(screen.getByRole("group", { name: "Device online" })).toHaveClass("ui-countdown--done");
    expect(screen.queryByRole("button")).toBeNull();
    expect(live()).toHaveTextContent("Finished");
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onTimeout).not.toHaveBeenCalled();
    expect(screen.getByRole("timer")).toHaveTextContent("0:00");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
  });

  it("time up with expireTo timeout: retry restarts, override confirms manually", () => {
    const onTimeout = vi.fn();
    const onRetry = vi.fn();
    const onOverride = vi.fn();
    renderCountdown({ seconds: 20, expireTo: "timeout", onTimeout, onRetry, onOverride });
    act(() => {
      vi.advanceTimersByTime(21_000);
    });
    expect(onTimeout).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("group", { name: "Timed out" })).toHaveClass("ui-countdown--timeout");
    expect(live()).toHaveTextContent("Timed out");
    expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("group", { name: "Rebooting" })).toBeInTheDocument();
    expect(screen.getByRole("timer")).toHaveTextContent("0:20");
    act(() => {
      vi.advanceTimersByTime(21_000);
    });
    fireEvent.click(screen.getByRole("button", { name: "Device is back" }));
    expect(onOverride).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("group", { name: "Device online" })).toBeInTheDocument();
  });

  it("the override button only exists when onOverride is given", () => {
    renderCountdown({ seconds: 5, expireTo: "timeout" });
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Device is back" })).toBeNull();
  });

  it("check now: shows the checking state with a busy button, then goes back to running when not ready", async () => {
    let resolve: (v: boolean) => void = () => undefined;
    const onCheck = vi.fn(() => new Promise<boolean>((r) => (resolve = r)));
    renderCountdown({ onCheck });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Check now" }));
    });
    expect(onCheck).toHaveBeenCalledTimes(1);
    const group = screen.getByRole("group", { name: "Checking the device" });
    expect(group).toHaveClass("ui-countdown--checking");
    expect(screen.getByRole("button", { name: "Pause" })).toBeDisabled();
    const busy = screen.getByRole("button", { name: "Checking" });
    expect(busy).toHaveAttribute("aria-busy", "true");
    fireEvent.click(busy);
    expect(onCheck).toHaveBeenCalledTimes(1);
    expect(live()).toHaveTextContent("Checking now");
    await act(async () => {
      resolve(false);
    });
    expect(screen.getByRole("group", { name: "Rebooting" })).toBeInTheDocument();
    expect(live()).toHaveTextContent("Not ready yet");
  });

  it("check now: a positive result finishes the countdown", async () => {
    const onDone = vi.fn();
    renderCountdown({ onCheck: () => true, onDone });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Check now" }));
    });
    expect(screen.getByRole("group", { name: "Device online" })).toBeInTheDocument();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(live()).toHaveTextContent("Finished");
  });

  it("checking while paused returns to paused with the remainder", async () => {
    renderCountdown({ onCheck: () => false });
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Check now" }));
    });
    expect(screen.getByRole("group", { name: "Paused" })).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(screen.getByRole("timer")).toHaveTextContent("1:10");
  });

  it("polls every pollSeconds while running and finishes when the poll succeeds", async () => {
    const onCheck = vi
      .fn()
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(false)
      .mockReturnValue(true);
    renderCountdown({ pollSeconds: 5, onCheck });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(onCheck).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(onCheck).toHaveBeenCalledTimes(3);
    expect(screen.getByRole("group", { name: "Device online" })).toBeInTheDocument();
  });

  it("noPause hides the pause button", () => {
    renderCountdown({ noPause: true });
    expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
  });

  it("can be controlled: the parent decides the state and the time follows", () => {
    render(<Parent />);
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    fireEvent.click(screen.getByRole("button", { name: "external pause" }));
    expect(screen.getByText("paused")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Paused" })).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(screen.getByRole("timer")).toHaveTextContent("1:30");
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(screen.getByText("running")).toBeInTheDocument();
  });

  it("removes its timers and listeners on unmount", () => {
    const { unmount } = renderCountdown();
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

const slLabels = {
  pending: "Waiting",
  running: "Running",
  done: "Done",
  skipped: "Skipped",
  failed: "Failed",
};

function Run() {
  const [step, setStep] = useState(0);
  const items = ["One", "Two"].map((label, i) => ({
    id: label,
    label,
    status: (i < step ? "done" : i === step ? "running" : "pending") as StatusListItem["status"],
  }));
  return (
    <>
      <StatusList aria-label="Run" items={items} stateLabels={slLabels} />
      <button type="button" onClick={() => setStep((s) => s + 1)}>
        next
      </button>
    </>
  );
}

describe("StatusList", () => {
  const base: StatusListItem[] = [
    { id: "a", label: "Config files", status: "done", message: "Reset", duration: "1.2 s" },
    { id: "b", label: "Presets", status: "running", message: "Writing" },
    { id: "c", label: "/etc/hosts", status: "pending" },
    { id: "d", label: "NTP", status: "skipped", message: "Nothing to do" },
    {
      id: "e",
      label: "SSH",
      status: "failed",
      message: "Could not delete",
      detail: "rm: Read-only file system",
      duration: "0.4 s",
    },
  ];

  it("is a named list with a state word, message, duration and focusable detail per row", () => {
    const { container } = render(
      <StatusList aria-label="Restore steps" items={base} stateLabels={slLabels} />
    );
    const list = screen.getByRole("list", { name: "Restore steps" });
    const rows = list.querySelectorAll("li");
    expect(rows).toHaveLength(5);
    expect(rows[0]).toHaveClass("ui-statuslist-item--done");
    expect(rows[0]).toHaveTextContent("Done");
    expect(rows[0]).toHaveTextContent("1.2 s");
    expect(rows[1]).toHaveAttribute("aria-current", "step");
    expect(rows[1]).toHaveTextContent("Running");
    expect(rows[2]).toHaveTextContent("Waiting");
    expect(rows[2].querySelector(".ui-statuslist-ring")).not.toBeNull();
    expect(rows[3]).toHaveTextContent("Skipped");
    expect(rows[4]).toHaveClass("ui-statuslist-item--failed");
    const detail = screen.getByText("rm: Read-only file system");
    expect(detail.tagName).toBe("CODE");
    expect(detail).toHaveAttribute("tabindex", "0");
    expect(container.querySelectorAll(".ui-statuslist-icon[aria-hidden='true']")).toHaveLength(5);
    expect(rows[0].getAttribute("aria-current")).toBeNull();
  });

  it("announces status transitions politely and not the initial state", () => {
    const { rerender } = render(<StatusList aria-label="S" items={base} stateLabels={slLabels} />);
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();
    expect(status).toHaveClass("visually-hidden");
    const next = base.map((i) =>
      i.id === "b"
        ? { ...i, status: "done" as const }
        : i.id === "c"
          ? { ...i, status: "running" as const }
          : i
    );
    rerender(<StatusList aria-label="S" items={next} stateLabels={slLabels} />);
    expect(status).toHaveTextContent("Presets: Done. /etc/hosts: Running");
    const failed = next.map((i) => (i.id === "c" ? { ...i, status: "failed" as const } : i));
    rerender(<StatusList aria-label="S" items={failed} stateLabels={slLabels} />);
    expect(status).toHaveTextContent("/etc/hosts: Failed");
    expect(status).not.toHaveTextContent("Presets");
  });

  it("drives a whole run: pending to running to done row by row", () => {
    vi.useFakeTimers();
    render(<Run />);
    const rows = () => screen.getByRole("list").querySelectorAll("li");
    expect(rows()[0]).toHaveAttribute("aria-current", "step");
    fireEvent.click(screen.getByRole("button", { name: "next" }));
    expect(rows()[0]).toHaveClass("ui-statuslist-item--done");
    expect(rows()[1]).toHaveAttribute("aria-current", "step");
    expect(screen.getByRole("status")).toHaveTextContent("One: Done");
    fireEvent.click(screen.getByRole("button", { name: "next" }));
    expect(rows()[1]).toHaveClass("ui-statuslist-item--done");
    expect(screen.queryByText("Running")).toBeNull();
  });

  it("can switch the live region off", () => {
    render(<StatusList aria-label="S" items={base} stateLabels={slLabels} announce={false} />);
    expect(screen.queryByRole("status")).toBeNull();
  });
});
