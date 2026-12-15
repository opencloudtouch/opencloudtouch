import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import TimerPills, {
  formatCountdown,
  secondsUntil,
  type TimerPillsProps,
} from "../../src/components/TimerPills";
import { addTimerPillsKeys } from "../testUtils/timerPillsI18n";

beforeAll(addTimerPillsKeys);

const base = (): TimerPillsProps => ({
  sleepRemaining: null,
  wakeAt: null,
  onSleepStart: vi.fn(),
  onSleepExtend: vi.fn(),
  onSleepCancel: vi.fn(),
  onWakeStart: vi.fn(),
  onWakeCancel: vi.fn(),
  alarmsPath: "/alarms",
});

const renderPills = (props: TimerPillsProps) =>
  render(
    <MemoryRouter>
      <TimerPills {...props} />
    </MemoryRouter>
  );

describe("TimerPills", () => {
  it("keeps both pills focusable but inert while a timer is saved", () => {
    renderPills({ ...base(), busy: "wake" });
    const sleep = screen.getByRole("button", { name: "Sleep timer" });
    const wake = screen.getByRole("button", { name: "Wake timer" });
    for (const pill of [sleep, wake]) {
      expect(pill).not.toBeDisabled();
      expect(pill).toHaveAttribute("aria-disabled", "true");
      fireEvent.click(pill);
    }
    expect(wake).toHaveAttribute("aria-busy", "true");
    expect(wake.querySelector(".ui-spin")).not.toBeNull();
    expect(sleep).not.toHaveAttribute("aria-busy");
    // the picker did not open
    expect(screen.queryByTestId("tm-close")).toBeNull();
  });

  it("shows two idle pills", () => {
    renderPills(base());
    expect(screen.getByRole("button", { name: "Sleep timer" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Wake timer" })).toBeInTheDocument();
  });

  it("starts the sleep timer with one tap on a preset and closes the picker", () => {
    const props = base();
    renderPills(props);
    fireEvent.click(screen.getByRole("button", { name: "Sleep timer" }));
    fireEvent.click(screen.getByRole("button", { name: "30 min" }));
    expect(props.onSleepStart).toHaveBeenCalledWith(30);
    expect(screen.getByRole("button", { name: "Sleep timer" })).toBeInTheDocument();
  });

  it("sets a custom sleep duration in 5-minute steps", () => {
    const props = base();
    renderPills(props);
    fireEvent.click(screen.getByRole("button", { name: "Sleep timer" }));
    fireEvent.click(screen.getByRole("button", { name: "Custom duration" }));
    fireEvent.click(screen.getByRole("button", { name: "+5 min" }));
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(props.onSleepStart).toHaveBeenCalledWith(50);
  });

  it("shows the countdown, and extends or stops a running sleep timer", () => {
    const props = { ...base(), sleepRemaining: 1792 };
    renderPills(props);
    const pill = screen.getByRole("button", { name: /29:52/ });
    expect(pill).toBeInTheDocument();
    fireEvent.click(pill);
    expect(screen.getByRole("timer")).toHaveTextContent("Off in 29:52");
    fireEvent.click(screen.getByRole("button", { name: "+15 minutes" }));
    expect(props.onSleepExtend).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(props.onSleepCancel).toHaveBeenCalled();
  });

  it("sets the wake timer in hours and links to the alarm page", () => {
    const props = base();
    renderPills(props);
    fireEvent.click(screen.getByRole("button", { name: "Wake timer" }));
    expect(screen.getByRole("link", { name: /Set up an alarm/ })).toHaveAttribute(
      "href",
      "/alarms"
    );
    fireEvent.click(screen.getByRole("button", { name: "4 h" }));
    expect(props.onWakeStart).toHaveBeenCalledWith(4 * 3600);
  });

  it("sets the wake timer for a time of day", () => {
    const props = base();
    renderPills(props);
    fireEvent.click(screen.getByRole("button", { name: "Wake timer" }));
    fireEvent.click(screen.getByRole("button", { name: "Time of day" }));
    fireEvent.click(screen.getByRole("button", { name: "+15 min" }));
    expect(screen.getByText("06:45")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(props.onWakeStart).toHaveBeenCalledTimes(1);
    const seconds = vi.mocked(props.onWakeStart!).mock.calls[0]?.[0] ?? 0;
    expect(seconds).toBeGreaterThan(0);
    expect(seconds).toBeLessThanOrEqual(24 * 3600);
  });

  it("deletes a set wake timer and hides the alarm link", () => {
    const props = { ...base(), wakeAt: new Date(2030, 0, 1, 6, 30).getTime() };
    renderPills(props);
    fireEvent.click(screen.getByRole("button", { name: /6:30|06:30/ }));
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(props.onWakeCancel).toHaveBeenCalled();
  });

  it("closes the picker with the close button", () => {
    renderPills(base());
    fireEvent.click(screen.getByRole("button", { name: "Sleep timer" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByRole("button", { name: "Wake timer" })).toBeInTheDocument();
  });

  it("disables each pill on its own flag", () => {
    renderPills({ ...base(), sleepDisabled: true, wakeDisabled: true });
    expect(screen.getByRole("button", { name: "Sleep timer" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Wake timer" })).toBeDisabled();
  });
});

describe("timer helpers", () => {
  it("formats the countdown as m:ss", () => {
    expect(formatCountdown(1792)).toBe("29:52");
    expect(formatCountdown(59)).toBe("0:59");
    expect(formatCountdown(-3)).toBe("0:00");
  });

  it("rolls over to tomorrow when the time of day has passed", () => {
    const now = new Date(2030, 0, 1, 7, 0, 0).getTime();
    expect(secondsUntil(7 * 60 + 30, now)).toBe(30 * 60);
    expect(secondsUntil(6 * 60, now)).toBe(23 * 3600);
    expect(secondsUntil(7 * 60, now)).toBe(24 * 3600);
  });

  it("renders the wake pill as a link to the alarm page when no wake handler is given", () => {
    const { onWakeStart: _a, onWakeCancel: _b, ...rest } = base();
    renderPills(rest);
    expect(screen.getByRole("link", { name: "Wake timer" })).toHaveAttribute("href", "/alarms");
  });
});

describe("TimerPills accessible names and unknown state", () => {
  it("names a running sleep timer by what it is, keeping the visible countdown in the name", () => {
    renderPills({ ...base(), sleepRemaining: 29 * 60 + 51 });
    const pill = screen.getByRole("button", { name: "Sleep timer, 29:51 left" });
    expect(pill).toHaveTextContent("29:51");
  });

  it("names a set wake timer by what it is", () => {
    const at = new Date();
    at.setHours(6, 30, 0, 0);
    renderPills({ ...base(), wakeAt: at.getTime() });
    expect(screen.getByRole("button", { name: /^Wake-up at 0?6:30/ })).toHaveClass("tm-pill--on");
  });

  it("keeps the plain label as the name of an idle pill", () => {
    renderPills(base());
    expect(screen.getByTestId("tm-sleep")).not.toHaveAttribute("aria-label");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(screen.queryByTestId("tm-retry")).toBeNull();
  });

  it("shows an unread timer as unknown, not as no timer, and offers a retry", () => {
    const onRetry = vi.fn();
    renderPills({ ...base(), sleepUnknown: true, wakeUnknown: true, onRetry });
    expect(screen.getByRole("button", { name: "Sleep timer, state unknown" })).toHaveClass(
      "tm-pill--unknown"
    );
    expect(screen.getByRole("button", { name: "Wake timer, state unknown" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Could not load the timers.");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("keeps the retry button focusable but inert while reading again", () => {
    const onRetry = vi.fn();
    renderPills({ ...base(), sleepUnknown: true, onRetry, retrying: true });
    const retry = screen.getByRole("button", { name: "Retry" });
    expect(retry).not.toBeDisabled();
    expect(retry).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(retry);
    expect(onRetry).not.toHaveBeenCalled();
  });

  it("moves focus from the retry button to the first usable pill once the timers are read", () => {
    const props = { ...base(), sleepDisabled: true, sleepUnknown: true, onRetry: vi.fn() };
    const { rerender } = renderPills(props);
    const retry = screen.getByRole("button", { name: "Retry" });
    retry.focus();
    rerender(
      <MemoryRouter>
        <TimerPills {...props} sleepUnknown={false} />
      </MemoryRouter>
    );
    expect(screen.queryByTestId("tm-retry")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Wake timer" }));
  });
});
