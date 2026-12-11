import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import DeviceTimers from "./DeviceTimers";
import * as api from "../api/devices";

vi.mock("../contexts/ToastContext", () => ({ useToast: () => ({ show: vi.fn(), hide: vi.fn() }) }));

const ENDS = new Date(Date.now() + 45 * 60_000).toISOString();

describe("DeviceTimers", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(api, "getWakeTimer").mockResolvedValue({ device_id: "A", wakes_at: null });
    vi.spyOn(api, "getSleepTimer").mockResolvedValue({
      device_id: "A",
      ends_at: null,
      fading: false,
      devices: [],
    });
  });

  const renderTimer = (zoneMember = false) =>
    render(
      <MemoryRouter>
        <DeviceTimers deviceId="A" zoneMember={zoneMember} />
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
    expect(await screen.findByRole("button", { name: /^4[45]:\d\d$/ })).toBeInTheDocument();
    // a single speaker without fading: nothing below the pills
    expect(screen.queryByTestId("sleep-timer-hint")).toBeNull();
  });

  it("names the zone size and the fade below the pills, never the remaining time", async () => {
    vi.spyOn(api, "getSleepTimer").mockResolvedValue({
      device_id: "A",
      ends_at: ENDS,
      fading: true,
      devices: ["A", "B"],
    });
    renderTimer();

    const hint = await screen.findByTestId("sleep-timer-hint");
    expect(hint).toHaveTextContent(/2/);
    expect(hint).not.toHaveTextContent(/\d+:\d\d/);
  });

  it("locks only the sleep pill on a zone member", () => {
    renderTimer(true);
    expect(screen.getByRole("button", { name: "Sleep timer" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Wake timer" })).toBeEnabled();
  });

  it("sets the wake timer in hours and shows the time", async () => {
    const wakes = new Date(Date.now() + 2 * 3600_000).toISOString();
    const set = vi
      .spyOn(api, "setWakeTimer")
      .mockResolvedValue({ device_id: "A", wakes_at: wakes });
    renderTimer();

    fireEvent.click(screen.getByRole("button", { name: "Wake timer" }));
    fireEvent.click(screen.getByRole("button", { name: "2 h" }));

    await waitFor(() => expect(set).toHaveBeenCalledWith("A", 7200));
    expect(await screen.findByTestId("tm-wake")).toBeInTheDocument();
  });

  it("shows a stored wake timer and deletes it", async () => {
    vi.spyOn(api, "getWakeTimer").mockResolvedValue({
      device_id: "A",
      wakes_at: new Date(Date.now() + 3600_000).toISOString(),
    });
    const cancel = vi.spyOn(api, "cancelWakeTimer").mockResolvedValue();
    renderTimer();

    const pill = await screen.findByTestId("tm-wake");
    await waitFor(() => expect(pill).toHaveClass("tm-pill--on"));
    fireEvent.click(pill);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(cancel).toHaveBeenCalledWith("A"));
  });

  it("shows a running sleep timer and cancels it", async () => {
    vi.spyOn(api, "getSleepTimer").mockResolvedValue({
      device_id: "A",
      ends_at: ENDS,
      fading: false,
      devices: ["A", "B"],
    });
    const cancel = vi.spyOn(api, "cancelSleepTimer").mockResolvedValue();
    renderTimer();

    expect(await screen.findByTestId("sleep-timer-hint")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: /^\d+:\d\d$/ }));
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));

    await waitFor(() => expect(cancel).toHaveBeenCalledWith("A"));
    await waitFor(() => expect(screen.queryByTestId("sleep-timer-hint")).toBeNull());
  });
});
