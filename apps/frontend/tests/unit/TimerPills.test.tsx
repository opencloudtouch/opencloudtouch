import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import TimerPills, {
  formatCountdown,
  secondsUntil,
  stepClock,
  type TimerPillsProps,
} from "../../src/components/TimerPills";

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

/** 23:11:30 local time: 30 minutes later is 23:41. */
const NIGHT = new Date(2030, 0, 1, 23, 11, 30);

const value = () => screen.getByTestId("tm-value");

describe("TimerPills", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows two idle pills", () => {
    renderPills(base());
    expect(screen.getByRole("button", { name: "Sleep timer" })).toHaveAttribute(
      "aria-expanded",
      "false"
    );
    expect(screen.getByRole("button", { name: "Wake timer" })).toBeInTheDocument();
  });

  it("opens the sleep panel below the pills with 30, 60 and 90 minutes, 30 chosen", () => {
    vi.useFakeTimers({ now: NIGHT });
    renderPills(base());
    fireEvent.click(screen.getByRole("button", { name: "Sleep timer" }));
    // the pills stay; the panel opens below them
    expect(screen.getByRole("button", { name: "Sleep timer" })).toHaveAttribute(
      "aria-expanded",
      "true"
    );
    const group = screen.getByRole("group", { name: "Switch off in" });
    const chips = Array.from(group.querySelectorAll("button")).map((b) => b.textContent);
    expect(chips).toEqual(["30 min", "60 min", "90 min"]);
    expect(screen.getByRole("button", { name: "30 min" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "60 min" })).toHaveAttribute("aria-pressed", "false");
    expect(value()).toHaveTextContent("11:41 PM");
    expect(value()).toHaveTextContent("Switches off at 11:41 PM, in 30 min");
  });

  it("a chip only selects the duration; Start sets the timer", () => {
    vi.useFakeTimers({ now: NIGHT });
    const props = base();
    renderPills(props);
    fireEvent.click(screen.getByRole("button", { name: "Sleep timer" }));
    fireEvent.click(screen.getByRole("button", { name: "90 min" }));
    expect(props.onSleepStart).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "90 min" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "30 min" })).toHaveAttribute("aria-pressed", "false");
    expect(value()).toHaveTextContent("Switches off at 12:41 AM, in 1 h 30 min");
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(props.onSleepStart).toHaveBeenCalledWith(90);
    // the panel closes, focus goes back to the pill
    expect(screen.queryByTestId("tm-start")).toBeNull();
    expect(screen.getByRole("button", { name: "Sleep timer" })).toHaveFocus();
  });

  it("− and + change the sleep duration by 1 minute, from 1 to 240", () => {
    vi.useFakeTimers({ now: NIGHT });
    const props = base();
    renderPills(props);
    fireEvent.click(screen.getByRole("button", { name: "Sleep timer" }));
    fireEvent.click(screen.getByRole("button", { name: "+1 min" }));
    expect(value()).toHaveTextContent("Switches off at 11:42 PM, in 31 min");
    // no chip matches 31 minutes
    expect(screen.getByRole("button", { name: "30 min" })).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(screen.getByRole("button", { name: "−1 min" }));
    expect(screen.getByRole("button", { name: "30 min" })).toHaveAttribute("aria-pressed", "true");
    for (let i = 0; i < 40; i++) fireEvent.click(screen.getByRole("button", { name: "−1 min" }));
    expect(value()).toHaveTextContent("in 1 min");
    fireEvent.click(screen.getByRole("button", { name: "90 min" }));
    for (let i = 0; i < 200; i++) fireEvent.click(screen.getByRole("button", { name: "+1 min" }));
    expect(value()).toHaveTextContent("in 4 h");
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(props.onSleepStart).toHaveBeenCalledWith(240);
  }, 30_000); // 240 clicks are slow under coverage

  it("moves the end time on when the minute changes while the panel is open", () => {
    vi.useFakeTimers({ now: NIGHT });
    renderPills(base());
    fireEvent.click(screen.getByRole("button", { name: "Sleep timer" }));
    expect(value()).toHaveTextContent("11:41 PM");
    act(() => vi.advanceTimersByTime(30_000));
    expect(value()).toHaveTextContent("11:42 PM");
    act(() => vi.advanceTimersByTime(60_000));
    expect(value()).toHaveTextContent("11:43 PM");
  });

  it("closes the panel with a second tap on the pill or with Escape", () => {
    renderPills(base());
    const pill = screen.getByRole("button", { name: "Sleep timer" });
    fireEvent.click(pill);
    fireEvent.click(pill);
    expect(screen.queryByTestId("tm-panel")).toBeNull();
    fireEvent.click(pill);
    fireEvent.keyDown(screen.getByTestId("tm-panel"), { key: "Escape" });
    expect(screen.queryByTestId("tm-panel")).toBeNull();
    expect(pill).toHaveFocus();
  });

  it("switches the panel when the other pill is tapped", () => {
    renderPills(base());
    fireEvent.click(screen.getByRole("button", { name: "Sleep timer" }));
    fireEvent.click(screen.getByRole("button", { name: "Wake timer" }));
    expect(screen.getByRole("group", { name: "Switch on in" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Switch off in" })).toBeNull();
  });

  it("shows the last minute as Quieter with a warning frame, in rest and open", () => {
    renderPills({ ...base(), sleepRemaining: 42, sleepFading: true });
    const pill = screen.getByRole("button", { name: "Quieter: sleep timer, 1 min left" });
    expect(pill).toHaveTextContent("Quieter · 0:42");
    expect(pill).toHaveClass("tm-pill--fade");
    fireEvent.click(pill);
    expect(screen.getByRole("timer")).toHaveTextContent("Quieter · 0:42");
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });

  it("shows the countdown, and extends or stops a running sleep timer", () => {
    const props = { ...base(), sleepRemaining: 1792 };
    renderPills(props);
    const pill = screen.getByRole("button", { name: "Sleep timer, 30 min left" });
    expect(pill).toHaveTextContent("29:52");
    fireEvent.click(pill);
    expect(screen.getByRole("timer")).toHaveTextContent("Asleep in 29:52");
    fireEvent.click(screen.getByRole("button", { name: "+15 minutes" }));
    expect(props.onSleepExtend).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(props.onSleepCancel).toHaveBeenCalled();
  });

  it("opens the wake panel with 1, 4 and 8 hours and the alarm link, 1 hour chosen", () => {
    vi.useFakeTimers({ now: NIGHT });
    renderPills(base());
    fireEvent.click(screen.getByRole("button", { name: "Wake timer" }));
    const group = screen.getByRole("group", { name: "Switch on in" });
    const chips = Array.from(group.querySelectorAll("button")).map((b) => b.textContent);
    expect(chips).toEqual(["1 h", "4 h", "8 h"]);
    expect(screen.getByRole("button", { name: "1 h" })).toHaveAttribute("aria-pressed", "true");
    expect(value()).toHaveTextContent("Switches on at 12:11 AM, in 1 h");
    expect(screen.getByRole("link", { name: /Set up an alarm/ })).toHaveAttribute(
      "href",
      "/alarms"
    );
  });

  it("a wake chip only selects; Start sets the wake timer in exact hours", () => {
    vi.useFakeTimers({ now: NIGHT });
    const props = base();
    renderPills(props);
    fireEvent.click(screen.getByRole("button", { name: "Wake timer" }));
    fireEvent.click(screen.getByRole("button", { name: "8 h" }));
    expect(props.onWakeStart).not.toHaveBeenCalled();
    expect(value()).toHaveTextContent("Switches on at 07:11 AM, in 8 h");
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(props.onWakeStart).toHaveBeenCalledWith(8 * 3600);
  });

  it("− and + move the wake time in 15-minute steps on the quarter hour", () => {
    vi.useFakeTimers({ now: NIGHT });
    const props = base();
    renderPills(props);
    fireEvent.click(screen.getByRole("button", { name: "Wake timer" }));
    fireEvent.click(screen.getByRole("button", { name: "8 h" }));
    fireEvent.click(screen.getByRole("button", { name: "+15 min" }));
    expect(value()).toHaveTextContent("07:15 AM");
    // a time of day: no hour chip is chosen any more
    expect(screen.getByRole("button", { name: "8 h" })).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(screen.getByRole("button", { name: "+15 min" }));
    fireEvent.click(screen.getByRole("button", { name: "−15 min" }));
    fireEvent.click(screen.getByRole("button", { name: "−15 min" }));
    expect(value()).toHaveTextContent("07:00 AM");
    expect(value()).toHaveTextContent("in 7 h 49 min");
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(props.onWakeStart).toHaveBeenCalledWith(secondsUntil(7 * 60, NIGHT.getTime()));
  });

  it("+ shows the quarter hour also when the clock stands within a second", () => {
    // whole seconds to the target round down: the time must not land just before it
    vi.useFakeTimers({ now: new Date(2030, 0, 1, 9, 54, 30, 600) });
    renderPills(base());
    fireEvent.click(screen.getByRole("button", { name: "Wake timer" }));
    fireEvent.click(screen.getByRole("button", { name: "8 h" }));
    fireEvent.click(screen.getByRole("button", { name: "+15 min" }));
    expect(value()).toHaveTextContent("06:00 PM");
  });

  it("deletes a set wake timer and hides the alarm link", () => {
    const props = { ...base(), wakeAt: new Date(2030, 0, 1, 6, 30).getTime() };
    renderPills(props);
    fireEvent.click(screen.getByRole("button", { name: /6:30|06:30/ }));
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(props.onWakeCancel).toHaveBeenCalled();
  });

  it("disables each pill on its own flag", () => {
    renderPills({ ...base(), sleepDisabled: true, wakeDisabled: true });
    expect(screen.getByRole("button", { name: "Sleep timer" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Wake timer" })).toBeDisabled();
  });

  it("renders the wake pill as a link to the alarm page when no wake handler is given", () => {
    const { onWakeStart: _a, onWakeCancel: _b, ...rest } = base();
    renderPills(rest);
    expect(screen.getByRole("link", { name: "Wake timer" })).toHaveAttribute("href", "/alarms");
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

  it("steps a time of day to the next or previous quarter hour, across midnight", () => {
    expect(stepClock(7 * 60 + 11, 1)).toBe(7 * 60 + 15);
    expect(stepClock(7 * 60 + 11, -1)).toBe(7 * 60);
    expect(stepClock(7 * 60, 1)).toBe(7 * 60 + 15);
    expect(stepClock(7 * 60, -1)).toBe(6 * 60 + 45);
    expect(stepClock(23 * 60 + 50, 1)).toBe(0);
    expect(stepClock(0, -1)).toBe(23 * 60 + 45);
  });
});
