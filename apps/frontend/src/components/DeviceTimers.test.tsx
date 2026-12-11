import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import SleepTimer, { parseMinutes } from "./SleepTimer";
import * as api from "../api/devices";

vi.mock("../contexts/ToastContext", () => ({ useToast: () => ({ show: vi.fn(), hide: vi.fn() }) }));

const ENDS = new Date(Date.now() + 45 * 60_000).toISOString();

describe("SleepTimer", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(api, "getSleepTimer").mockResolvedValue({
      device_id: "A",
      ends_at: null,
      fading: false,
      devices: [],
    });
  });

  it("accepts whole minutes 1-240 and nothing else", () => {
    expect(parseMinutes("45")).toBe(45);
    expect(parseMinutes(" 240 ")).toBe(240);
    for (const bad of ["0", "241", "abc", "1.5", "-5", ""]) expect(parseMinutes(bad)).toBeNull();
  });

  const renderTimer = (zoneMember = false, disabled = false) =>
    render(
      <MemoryRouter>
        <SleepTimer deviceId="A" disabled={disabled} zoneMember={zoneMember} />
      </MemoryRouter>
    );

  it("starts a preset with one tap and shows the countdown", async () => {
    const set = vi.spyOn(api, "setSleepTimer").mockResolvedValue({
      device_id: "A",
      ends_at: ENDS,
      fading: false,
      devices: ["A"],
    });
    renderTimer();

    fireEvent.click(screen.getByRole("button", { name: "Sleep timer" }));
    fireEvent.click(screen.getByRole("button", { name: "30 min" }));

    await waitFor(() => expect(set).toHaveBeenCalledWith("A", 30));
    expect(await screen.findByTestId("sleep-timer-remaining")).toHaveTextContent(/4[45]:\d\d/);
  });

  it("is locked on a zone member", () => {
    renderTimer(true);
    expect(screen.getByRole("button", { name: "Sleep timer" })).toBeDisabled();
  });

  it("links the wake pill to the alarm page", () => {
    renderTimer();
    expect(screen.getByRole("link", { name: "Wake timer" })).toHaveAttribute("href", "/alarms");
  });

  it("shows a running timer and cancels it", async () => {
    vi.spyOn(api, "getSleepTimer").mockResolvedValue({
      device_id: "A",
      ends_at: ENDS,
      fading: false,
      devices: ["A", "B"],
    });
    const cancel = vi.spyOn(api, "cancelSleepTimer").mockResolvedValue();
    renderTimer();

    expect(await screen.findByTestId("sleep-timer-remaining")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: /^\d+:\d\d$/ }));
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));

    await waitFor(() => expect(cancel).toHaveBeenCalledWith("A"));
    await waitFor(() => expect(screen.queryByTestId("sleep-timer-remaining")).toBeNull());
  });
});
