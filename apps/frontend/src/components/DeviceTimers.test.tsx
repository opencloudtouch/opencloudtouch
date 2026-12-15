import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import DeviceTimers from "./DeviceTimers";
import * as api from "../api/devices";
import { addTimerPillsKeys } from "../../tests/testUtils/timerPillsI18n";

beforeAll(addTimerPillsKeys);

vi.mock("../contexts/ToastContext", () => ({ useToast: () => ({ show: vi.fn(), hide: vi.fn() }) }));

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

  it("starts a preset with one tap and shows the countdown", async () => {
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

    await waitFor(() => expect(set).toHaveBeenCalledWith("A", 30));
    expect(
      await screen.findByRole("button", { name: /^Sleep timer, 4[45]:\d\d left$/ })
    ).toBeInTheDocument();
    // a single speaker without fading: nothing below the pills
    expect(screen.queryByTestId("sleep-timer-hint")).toBeNull();
  });

  it.each([
    ["sets the sleep timer", "Sleep timer", "30 min", "tm-sleep"],
    ["sets the wake timer", "Wake timer", "2 h", "tm-wake"],
  ])("keeps focus on the pill while it %s", async (_case, pillName, choice, testId) => {
    let finish: () => void = () => undefined;
    const sleepAnswer = {
      device_id: "A",
      server_time,
      ends_at: ENDS,
      fading: false,
      devices: ["A"],
    };
    const wakeAnswer = {
      device_id: "A",
      server_time,
      wakes_at: new Date(Date.now() + 2 * 3600_000).toISOString(),
    };
    const setSleep = vi
      .spyOn(api, "setSleepTimer")
      .mockImplementation(() => new Promise((resolve) => (finish = () => resolve(sleepAnswer))));
    const setWake = vi
      .spyOn(api, "setWakeTimer")
      .mockImplementation(() => new Promise((resolve) => (finish = () => resolve(wakeAnswer))));
    renderTimer();

    fireEvent.click(screen.getByRole("button", { name: pillName }));
    fireEvent.click(screen.getByRole("button", { name: choice }));

    const pill = screen.getByTestId(testId);
    await waitFor(() => expect(pill).toHaveAttribute("aria-busy", "true"));
    expect(pill).not.toBeDisabled();
    expect(document.activeElement).toBe(pill);
    // a second tap while saving neither opens the picker nor sends again
    fireEvent.click(pill);
    expect(screen.queryByTestId("tm-close")).toBeNull();

    await act(async () => finish());
    await waitFor(() => expect(pill).not.toHaveAttribute("aria-busy"));
    expect(document.activeElement).toBe(screen.getByTestId(testId));
    expect(setSleep.mock.calls.length + setWake.mock.calls.length).toBe(1);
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

  it("locks only the sleep pill on a zone member", () => {
    renderTimer(true);
    expect(screen.getByRole("button", { name: "Sleep timer" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Wake timer" })).toBeEnabled();
    // the reason is visible text next to the locked pill, not only a tooltip
    expect(screen.getByTestId("sleep-timer-hint")).toHaveTextContent(
      "This speaker follows the timer of the zone's main speaker."
    );
  });

  it("sets the wake timer in hours and shows the time", async () => {
    const wakes = new Date(Date.now() + 2 * 3600_000).toISOString();
    const set = vi
      .spyOn(api, "setWakeTimer")
      .mockResolvedValue({ device_id: "A", server_time, wakes_at: wakes });
    renderTimer();

    fireEvent.click(screen.getByRole("button", { name: "Wake timer" }));
    fireEvent.click(screen.getByRole("button", { name: "2 h" }));

    await waitFor(() => expect(set).toHaveBeenCalledWith("A", 7200));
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
    fireEvent.click(await screen.findByRole("button", { name: /^Sleep timer, \d+:\d\d left$/ }));
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));

    await waitFor(() => expect(cancel).toHaveBeenCalledWith("A"));
    await waitFor(() => expect(screen.queryByTestId("sleep-timer-hint")).toBeNull());
  });

  it("shows a timer it could not read as unknown and reads it again on retry", async () => {
    const read = vi.spyOn(api, "getSleepTimer").mockRejectedValueOnce(new Error("offline"));
    renderTimer();

    const pill = await screen.findByRole("button", { name: "Sleep timer, state unknown" });
    expect(screen.getByRole("button", { name: "Wake timer" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Could not load the timers.");

    const retry = screen.getByRole("button", { name: "Retry" });
    retry.focus();
    fireEvent.click(retry);

    await waitFor(() => expect(screen.queryByTestId("tm-retry")).toBeNull());
    expect(read).toHaveBeenCalledTimes(2);
    expect(pill).toHaveAccessibleName("Sleep timer");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    // the retry button went away: focus lands on the sleep pill, not on the page
    expect(document.activeElement).toBe(pill);
  });

  it("clears the unknown state once a new timer is set", async () => {
    vi.spyOn(api, "getWakeTimer").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "setWakeTimer").mockResolvedValue({
      device_id: "A",
      server_time,
      wakes_at: new Date(Date.now() + 2 * 3600_000).toISOString(),
    });
    renderTimer();

    fireEvent.click(await screen.findByRole("button", { name: "Wake timer, state unknown" }));
    fireEvent.click(screen.getByRole("button", { name: "2 h" }));

    expect(await screen.findByRole("button", { name: /^Wake-up at / })).toBeInTheDocument();
    expect(screen.queryByTestId("tm-retry")).toBeNull();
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
        fireEvent.click(screen.getByTestId("tm-sleep-custom"));
        for (let i = 0; i < 9; i++) fireEvent.click(screen.getByRole("button", { name: "−5 min" }));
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
  });
});
