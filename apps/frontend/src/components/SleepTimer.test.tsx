import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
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

  it("offers the preset minutes and starts a typed value", async () => {
    const set = vi.spyOn(api, "setSleepTimer").mockResolvedValue({
      device_id: "A",
      ends_at: ENDS,
      fading: false,
      devices: ["A"],
    });
    const { container } = render(<SleepTimer deviceId="A" disabled={false} zoneMember={false} />);
    const options = [...container.querySelectorAll("datalist option")].map((o) =>
      o.getAttribute("value")
    );
    expect(options).toEqual(["15", "30", "60", "90"]);

    fireEvent.change(screen.getByTestId("sleep-timer-input"), { target: { value: "45" } });
    fireEvent.click(screen.getByTestId("sleep-timer-start"));

    await waitFor(() => expect(set).toHaveBeenCalledWith("A", 45));
    expect(await screen.findByTestId("sleep-timer-remaining")).toHaveTextContent(/4[45]:\d\d/);
  });

  it("refuses an invalid value", () => {
    render(<SleepTimer deviceId="A" disabled={false} zoneMember={false} />);
    fireEvent.change(screen.getByTestId("sleep-timer-input"), { target: { value: "300" } });
    expect(screen.getByTestId("sleep-timer-input")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByTestId("sleep-timer-start")).toBeDisabled();
  });

  it("is locked on a zone member", () => {
    render(<SleepTimer deviceId="A" disabled={false} zoneMember />);
    expect(screen.getByTestId("sleep-timer-input")).toBeDisabled();
  });

  it("shows a running timer and cancels it", async () => {
    vi.spyOn(api, "getSleepTimer").mockResolvedValue({
      device_id: "A",
      ends_at: ENDS,
      fading: false,
      devices: ["A", "B"],
    });
    const cancel = vi.spyOn(api, "cancelSleepTimer").mockResolvedValue();
    render(<SleepTimer deviceId="A" disabled={false} zoneMember={false} />);

    fireEvent.click(await screen.findByTestId("sleep-timer-cancel"));

    await waitFor(() => expect(cancel).toHaveBeenCalledWith("A"));
    expect(await screen.findByTestId("sleep-timer-input")).toBeInTheDocument();
  });
});
