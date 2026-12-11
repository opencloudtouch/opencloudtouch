import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Alarms from "./Alarms";
import * as api from "../api/alarms";

vi.mock("../hooks/useDevices", () => ({
  useDevices: () => ({
    data: [
      { device_id: "689E194F7D2F", name: "Kitchen" },
      { device_id: "A0F6FD5B6834", name: "Bedroom" },
    ],
    isLoading: false,
  }),
}));

const ALARM: api.Alarm = {
  id: 7,
  device_id: "A0F6FD5B6834",
  time: "06:45",
  days: [0, 1, 2, 3, 4],
  preset: 2,
  duration: 30,
  raise_volume: true,
  enabled: true,
  last_run_at: "2026-12-10T06:45:00",
  last_result: "played",
};

const list = (alarms: api.Alarm[]): api.AlarmList => ({
  server_time: "2026-12-10T16:30:00+01:00",
  time_zone: "CET",
  alarms,
});

const view = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Alarms />
    </QueryClientProvider>
  );

describe("Alarms", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("lists the alarms with speaker, time, weekdays and the last result", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    view();
    const item = await screen.findByTestId("alarm-item");
    expect(item).toHaveTextContent("06:45");
    expect(item).toHaveTextContent("Bedroom");
    expect(within(item).getByTestId("alarm-result")).toHaveAttribute("data-result", "played");
    expect(screen.getByTestId("alarm-server-time")).toHaveTextContent("CET");
  });

  it("shows the duration and the slow volume raise of an alarm", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    view();
    const item = await screen.findByTestId("alarm-item");
    expect(item).toHaveTextContent("plays 30 min");
    expect(item).toHaveTextContent("Raise volume slowly");
  });

  it("offers no volume and no fade seconds", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    view();
    fireEvent.click(await screen.findByTestId("alarm-add"));
    const form = screen.getByTestId("alarm-form");
    expect(within(form).queryByTestId("alarm-volume")).toBeNull();
    expect(within(form).queryByTestId("alarm-fade")).toBeNull();
    expect(within(form).getByTestId("alarm-duration-none")).toHaveAttribute("aria-pressed", "true");
  });

  it("sets unlimited again after a duration", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    const update = vi.spyOn(api, "updateAlarm").mockResolvedValue(ALARM);
    view();
    fireEvent.click(await screen.findByTestId("alarm-edit"));
    const form = screen.getByTestId("alarm-form");
    expect(within(form).getByTestId("alarm-duration-30")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(form).getByTestId("alarm-duration-none"));
    fireEvent.click(within(form).getByTestId("alarm-save"));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(7, expect.objectContaining({ duration: null }))
    );
  });

  it("shows an empty state", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    view();
    expect(await screen.findByTestId("alarm-empty")).toBeInTheDocument();
  });

  it("creates an alarm from the form", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    const create = vi.spyOn(api, "createAlarm").mockResolvedValue(ALARM);
    view();
    fireEvent.click(await screen.findByTestId("alarm-add"));
    const form = screen.getByTestId("alarm-form");
    fireEvent.change(within(form).getByTestId("alarm-device"), {
      target: { value: "A0F6FD5B6834" },
    });
    fireEvent.change(within(form).getByTestId("alarm-time"), { target: { value: "06:45" } });
    fireEvent.click(within(form).getByTestId("alarm-day-0"));
    fireEvent.click(within(form).getByTestId("alarm-day-4"));
    fireEvent.change(within(form).getByTestId("alarm-preset"), { target: { value: "3" } });
    fireEvent.click(within(form).getByTestId("alarm-duration-60"));
    fireEvent.click(within(form).getByTestId("alarm-raise"));
    fireEvent.click(within(form).getByTestId("alarm-save"));

    await waitFor(() =>
      expect(create).toHaveBeenCalledWith({
        device_id: "A0F6FD5B6834",
        time: "06:45",
        days: [0, 4],
        preset: 3,
        duration: 60,
        raise_volume: true,
        enabled: true,
      })
    );
    await waitFor(() => expect(screen.queryByTestId("alarm-form")).not.toBeInTheDocument());
  });

  it("switches an alarm off", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    const update = vi.spyOn(api, "updateAlarm").mockResolvedValue({ ...ALARM, enabled: false });
    view();
    fireEvent.click(await screen.findByTestId("alarm-enabled"));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(7, expect.objectContaining({ enabled: false }))
    );
  });

  it("edits an alarm with the form prefilled", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    const update = vi.spyOn(api, "updateAlarm").mockResolvedValue(ALARM);
    view();
    fireEvent.click(await screen.findByTestId("alarm-edit"));
    const form = screen.getByTestId("alarm-form");
    expect(within(form).getByTestId("alarm-time")).toHaveValue("06:45");
    expect(within(form).getByTestId("alarm-day-2")).toBeChecked();
    fireEvent.change(within(form).getByTestId("alarm-time"), { target: { value: "07:10" } });
    fireEvent.click(within(form).getByTestId("alarm-save"));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(7, expect.objectContaining({ time: "07:10" }))
    );
  });

  it("deletes only after the confirmation", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    const remove = vi.spyOn(api, "deleteAlarm").mockResolvedValue();
    view();
    fireEvent.click(await screen.findByTestId("alarm-delete"));
    expect(remove).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("confirm-dialog-confirm"));
    await waitFor(() => expect(remove).toHaveBeenCalledWith(7));
  });

  it("shows a save error as an alert and keeps the form", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    vi.spyOn(api, "createAlarm").mockRejectedValue(new Error("Device not found"));
    view();
    fireEvent.click(await screen.findByTestId("alarm-add"));
    fireEvent.click(screen.getByTestId("alarm-save"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Device not found");
    expect(screen.getByTestId("alarm-form")).toBeInTheDocument();
  });
});
