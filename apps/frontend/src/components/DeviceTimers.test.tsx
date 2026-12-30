import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import DeviceTimers from "./DeviceTimers";
import * as api from "../api/devices";

const toast = vi.hoisted(() => ({ show: vi.fn(), hide: vi.fn() }));
vi.mock("../contexts/ToastContext", () => ({ useToast: () => toast }));

const ENDS = new Date(Date.now() + 45 * 60_000).toISOString();
const server_time = new Date().toISOString();

describe("DeviceTimers", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(api, "getWakeTimer").mockResolvedValue({
      device_id: "A",
      server_time,
      wakes_at: null,
    });
    vi.spyOn(api, "getSleepTimer").mockResolvedValue({
      device_id: "A",
      server_time,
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

  it("starts a chosen preset with Start and shows the countdown", async () => {
    const set = vi.spyOn(api, "setSleepTimer").mockResolvedValue({
      device_id: "A",
      server_time,
      ends_at: ENDS,
      fading: false,
      devices: ["A"],
    });
    renderTimer();

    fireEvent.click(screen.getByRole("button", { name: "Sleep timer" }));
    fireEvent.click(screen.getByRole("button", { name: "30 min" }));
    fireEvent.click(screen.getByRole("button", { name: "Start" }));

    await waitFor(() => expect(set).toHaveBeenCalledWith("A", 30));
    expect(
      await screen.findByRole("button", { name: /^Sleep timer, 4[45] min left$/ })
    ).toBeInTheDocument();
    // a single speaker without fading: nothing below the pills
    expect(screen.queryByTestId("sleep-timer-hint")).toBeNull();
  });

  it("a late Retry of +15 min adds to what is left then, not to what was left (UA-036)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.spyOn(api, "getSleepTimer").mockResolvedValue({
      device_id: "A",
      server_time: new Date().toISOString(),
      ends_at: new Date(Date.now() + 45 * 60_000).toISOString(),
      fading: false,
      devices: ["A"],
    });
    const set = vi.spyOn(api, "setSleepTimer").mockRejectedValue(new Error("offline"));
    renderTimer();
    fireEvent.click(await screen.findByRole("button", { name: /^Sleep timer, 4[45] min left$/ }));
    fireEvent.click(screen.getByRole("button", { name: /15/ }));
    await waitFor(() => expect(toast.show).toHaveBeenCalledOnce());
    expect(set).toHaveBeenLastCalledWith("A", 60);

    act(() => void vi.advanceTimersByTime(20 * 60_000));
    await act(async () => toast.show.mock.lastCall?.[2].action.onClick());
    expect(set).toHaveBeenLastCalledWith("A", 40);
    vi.useRealTimers();
  });

  it("names the zone size and the fade below the pills, never the remaining time", async () => {
    vi.spyOn(api, "getSleepTimer").mockResolvedValue({
      device_id: "A",
      server_time,
      ends_at: ENDS,
      fading: true,
      devices: ["A", "B"],
    });
    renderTimer();

    const hint = await screen.findByTestId("sleep-timer-hint");
    expect(hint).toHaveTextContent(/2/);
    expect(hint).not.toHaveTextContent(/\d+:\d\d/);
  });

  it("shows the fade in the last minute although the timer was read before it", async () => {
    vi.spyOn(api, "getSleepTimer").mockResolvedValue({
      device_id: "A",
      server_time,
      ends_at: new Date(Date.parse(server_time) + 50_000).toISOString(),
      fading: false,
      devices: ["A"],
    });
    renderTimer();

    expect(await screen.findByTestId("sleep-timer-hint")).toBeInTheDocument();
    expect(screen.getByTestId("tm-sleep")).toHaveTextContent(/\D+ 0:\d\d/);
  });

  it("locks only the sleep pill on a zone member", () => {
    renderTimer(true);
    expect(screen.getByRole("button", { name: "Sleep timer" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Wake timer" })).toBeEnabled();
    // the reason is visible text next to the locked pill, not only a tooltip
    expect(screen.getByTestId("sleep-timer-hint")).toHaveTextContent(
      "This speaker follows the zone master's timer."
    );
  });

  it("sets the wake timer in hours and shows the time", async () => {
    const wakes = new Date(Date.now() + 4 * 3600_000).toISOString();
    const set = vi
      .spyOn(api, "setWakeTimer")
      .mockResolvedValue({ device_id: "A", server_time, wakes_at: wakes });
    renderTimer();

    fireEvent.click(screen.getByRole("button", { name: "Wake timer" }));
    fireEvent.click(screen.getByRole("button", { name: "4 h" }));
    fireEvent.click(screen.getByRole("button", { name: "Start" }));

    await waitFor(() => expect(set).toHaveBeenCalledWith("A", 4 * 3600));
    expect(await screen.findByTestId("tm-wake")).toBeInTheDocument();
  });

  it("shows a stored wake timer and deletes it", async () => {
    vi.spyOn(api, "getWakeTimer").mockResolvedValue({
      device_id: "A",
      server_time,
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
      server_time,
      ends_at: ENDS,
      fading: false,
      devices: ["A", "B"],
    });
    const cancel = vi.spyOn(api, "cancelSleepTimer").mockResolvedValue();
    renderTimer();

    expect(await screen.findByTestId("sleep-timer-hint")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: /^Sleep timer, \d+ min left$/ }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(cancel).toHaveBeenCalledWith("A"));
    await waitFor(() => expect(screen.queryByTestId("sleep-timer-hint")).toBeNull());
  });

  describe("countdown", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    /** The server's answer when its clock is `ahead` seconds ahead of the browser's. */
    const answer = (minutes: number, ahead: number): api.SleepTimer => {
      const server = Date.now() + ahead * 1000;
      return {
        device_id: "A",
        ends_at: new Date(server + minutes * 60_000).toISOString(),
        server_time: new Date(server).toISOString(),
        fading: false,
        devices: ["A"],
      };
    };
    const pass = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000));

    it.each([
      [0, 0],
      [21, 0],
      [413 * 60, 0],
      [0, 600],
      [0, -600],
      [21, 7200],
    ])(
      "starts 1 min at 1:00 when the page was open for %i s and the server is %i s ahead",
      async (openSeconds, ahead) => {
        vi.spyOn(api, "setSleepTimer").mockImplementation(async (_id, m) => answer(m, ahead));
        renderTimer();
        await pass(openSeconds);

        fireEvent.click(screen.getByTestId("tm-sleep"));
        // 30 minutes are chosen; − brings them down to 1
        for (let i = 0; i < 29; i++) fireEvent.click(screen.getByTestId("tm-minus"));
        fireEvent.click(screen.getByTestId("tm-start"));
        await pass(0);
        expect(screen.getByTestId("tm-sleep")).toHaveTextContent("1:00");

        await pass(1);
        expect(screen.getByTestId("tm-sleep")).toHaveTextContent("0:59");
        await pass(59);
        expect(screen.getByTestId("tm-sleep")).toHaveTextContent("Sleep timer");
      }
    );

    it("shows the running timer of another speaker correctly at once", async () => {
      vi.spyOn(api, "getSleepTimer").mockImplementation(async (id) =>
        id === "B" ? answer(30, 0) : { ...answer(0, 0), ends_at: null }
      );
      const { rerender } = renderTimer();
      await pass(600);
      rerender(
        <MemoryRouter>
          <DeviceTimers deviceId="B" zoneMember={false} />
        </MemoryRouter>
      );
      await pass(0);
      expect(screen.getByTestId("tm-sleep")).toHaveTextContent("30:00");
    });

    it("shows the wake time on the browser's clock", async () => {
      vi.setSystemTime(new Date(2026, 11, 13, 10, 0));
      vi.spyOn(api, "getWakeTimer").mockResolvedValue({
        device_id: "A",
        // two hours ahead of a server clock that is 10 minutes fast
        server_time: new Date(2026, 11, 13, 10, 10).toISOString(),
        wakes_at: new Date(2026, 11, 13, 12, 10).toISOString(),
      });
      renderTimer();
      await pass(0);
      expect(screen.getByTestId("tm-wake")).toHaveTextContent(/12:00/);
    });

    it("shows a wake time stored a moment before the full minute as that minute", async () => {
      vi.setSystemTime(new Date(2026, 11, 13, 10, 0));
      vi.spyOn(api, "getWakeTimer").mockResolvedValue({
        device_id: "A",
        server_time: new Date(2026, 11, 13, 10, 0).toISOString(),
        // "now + seconds" arrives a fraction of a second early
        wakes_at: new Date(2026, 11, 13, 12, 14, 59, 400).toISOString(),
      });
      renderTimer();
      await pass(0);
      expect(screen.getByTestId("tm-wake")).toHaveTextContent(/12:15/);
    });
  });
});
