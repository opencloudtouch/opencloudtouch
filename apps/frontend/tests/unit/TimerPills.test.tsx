import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import TimerPills, {
  formatCountdown,
  secondsUntil,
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

describe("TimerPills", () => {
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

  it("sets a custom sleep duration in 1-minute steps or typed, from 1 to 240", () => {
    const props = base();
    renderPills(props);
    fireEvent.click(screen.getByRole("button", { name: "Sleep timer" }));
    fireEvent.click(screen.getByRole("button", { name: "Custom duration" }));
    const field = screen.getByRole("spinbutton", { name: "Custom duration: 1 to 240 minutes" });
    expect(field).toHaveAttribute("min", "1");
    expect(field).toHaveAttribute("max", "240");
    expect(field).toHaveAccessibleDescription(
      "Type the number or change it with − and + (1 minute)."
    );
    fireEvent.click(screen.getByRole("button", { name: "+1 min" }));
    expect(field).toHaveValue(46);
    fireEvent.change(field, { target: { value: "500" } });
    expect(field).toHaveValue(240);
    fireEvent.change(field, { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(props.onSleepStart).toHaveBeenCalledWith(7);
  });

  it("shows the last minute as Quieter with a warning frame, in rest and open", () => {
    renderPills({ ...base(), sleepRemaining: 42, sleepFading: true });
    const pill = screen.getByRole("button", { name: "Quieter · 0:42" });
    expect(pill).toHaveClass("tm-pill--fade");
    fireEvent.click(pill);
    expect(screen.getByRole("timer")).toHaveTextContent("Quieter · 0:42");
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });

  it("shows the countdown, and extends or stops a running sleep timer", () => {
    const props = { ...base(), sleepRemaining: 1792 };
    renderPills(props);
    const pill = screen.getByRole("button", { name: /29:52/ });
    expect(pill).toBeInTheDocument();
    fireEvent.click(pill);
    expect(screen.getByRole("timer")).toHaveTextContent("Asleep in 29:52");
    fireEvent.click(screen.getByRole("button", { name: "+15 minutes" }));
    expect(props.onSleepExtend).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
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
