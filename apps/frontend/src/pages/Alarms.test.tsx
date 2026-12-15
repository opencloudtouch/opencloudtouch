import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Alarms from "./Alarms";
import * as api from "../api/alarms";
import { expectNoRawText } from "../../tests/unit/helpers/translatedError";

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
  time_zone: "Europe/Berlin",
  next_run_at: "2026-12-11T06:45:00+01:00",
};
/** The server of `list` runs in UTC, the browser somewhere else. */
const BROWSER_ZONE = "Europe/Berlin";

const list = (alarms: api.Alarm[]): api.AlarmList => ({
  server_time: "2026-12-10T15:30:00Z",
  time_zone: "UTC",
  alarms,
});

const setTime = (form: HTMLElement, time: string) => {
  const [hour, minute] = time.split(":");
  fireEvent.change(within(form).getByTestId("alarm-time-hour"), { target: { value: hour } });
  fireEvent.change(within(form).getByTestId("alarm-time-minute"), { target: { value: minute } });
};
const timeOf = (form: HTMLElement) =>
  `${(within(form).getByTestId("alarm-time-hour") as HTMLSelectElement).value}:${(within(form).getByTestId("alarm-time-minute") as HTMLSelectElement).value}`;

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
    vi.stubEnv("TZ", BROWSER_ZONE);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("lists the alarms with speaker, time, weekdays and the last result", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    view();
    const item = await screen.findByTestId("alarm-item");
    expect(item).toHaveTextContent("06:45");
    expect(item).toHaveTextContent("Bedroom");
    expect(within(item).getByTestId("alarm-result")).toHaveAttribute("data-result", "played");
    expect(screen.getByTestId("alarm-time-zone")).toHaveTextContent(BROWSER_ZONE);
    expect(screen.queryByTestId("alarm-server-time")).toBeNull();
  });

  it.each([
    // [zone of the alarm, its own time, days and next run] -> [time, days] in Berlin
    ["server in UTC", null, "19:16", [0], "2026-12-14T19:16:00+00:00", "20:16", [0]],
    ["server in New York", null, "14:16", [0], "2026-12-14T14:16:00-05:00", "20:16", [0]],
    ["server in Berlin", null, "20:16", [0], "2026-12-14T20:16:00+01:00", "20:16", [0]],
    ["summer", null, "18:16", [0], "2026-07-06T18:16:00+00:00", "20:16", [0]],
    ["next day", null, "23:30", [0, 6], "2026-12-13T23:30:00+00:00", "00:30", [0, 1]],
    ["day before", "Asia/Tokyo", "07:00", [0, 1], "2026-12-14T07:00:00+09:00", "23:00", [0, 6]],
    ["half hours", "Asia/Kolkata", "07:00", [2], "2026-12-16T07:00:00+05:30", "02:30", [2]],
  ])("shows an alarm in the browser's time (%s)", async (_n, zone, time, days, next, at, on) => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(
      list([{ ...ALARM, time_zone: zone, time, days, next_run_at: next }])
    );
    view();
    const item = await screen.findByTestId("alarm-item");
    expect(within(item).getByTestId("alarm-time-of-day")).toHaveTextContent(at);
    const marked = [...item.querySelectorAll("li")].flatMap((li, day) =>
      li.dataset.on === "true" ? [day] : []
    );
    expect(marked).toEqual(on);

    // the form shows the same time and days
    fireEvent.click(within(item).getByTestId("alarm-edit"));
    expect(screen.getByTestId("alarm-form")).toBeInTheDocument();
    expect(timeOf(screen.getByTestId("alarm-form"))).toBe(at);
    for (const day of on) {
      expect(screen.getByTestId(`alarm-day-${day}`)).toHaveAttribute("aria-pressed", "true");
    }
  });

  it("says that an old alarm still follows the server's time zone", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(
      list([
        { ...ALARM, id: 1, time_zone: null },
        { ...ALARM, id: 2 },
      ])
    );
    view();
    const hints = await screen.findAllByTestId("alarm-server-time");
    expect(hints).toHaveLength(1);
    expect(hints[0]).toHaveTextContent(/UTC/);
  });

  it("gives an old alarm the browser's time zone when it is saved, not when it is switched", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(
      list([{ ...ALARM, time: "05:45", time_zone: null, next_run_at: "2026-12-11T05:45:00+00:00" }])
    );
    const update = vi.spyOn(api, "updateAlarm").mockResolvedValue(ALARM);
    view();
    fireEvent.click(await screen.findByTestId("alarm-enabled"));
    await waitFor(() =>
      expect(update).toHaveBeenLastCalledWith(
        7,
        expect.objectContaining({ time: "05:45", time_zone: null })
      )
    );
    fireEvent.click(screen.getByTestId("alarm-edit"));
    fireEvent.click(screen.getByTestId("alarm-save"));
    await waitFor(() =>
      expect(update).toHaveBeenLastCalledWith(
        7,
        expect.objectContaining({ time: "06:45", time_zone: BROWSER_ZONE })
      )
    );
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

  it("shows an empty state with the action that fixes it", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    view();
    const empty = await screen.findByTestId("alarm-empty");
    expect(empty).toHaveTextContent("No alarm yet.");
    fireEvent.click(within(empty).getByRole("button", { name: "Add alarm" }));
    expect(screen.getByTestId("alarm-form")).toBeInTheDocument();
  });

  it("offers a retry when the list cannot be loaded", async () => {
    const load = vi
      .spyOn(api, "listAlarms")
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(list([ALARM]));
    view();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The alarms could not be loaded. Saved alarms are unchanged."
    );
    expectNoRawText(document, "offline");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByTestId("alarm-item")).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("names the switch of an alarm and says what it does in both states", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(
      list([ALARM, { ...ALARM, id: 8, enabled: false }])
    );
    view();
    const items = await screen.findAllByTestId("alarm-item");
    const on = items[0] as HTMLElement;
    const off = items[1] as HTMLElement;
    expect(within(on).getByRole("switch", { name: "Alarm active" })).toBeChecked();
    expect(within(on).getByText(/Wakes the speaker at this time/)).toBeInTheDocument();
    expect(within(off).getByRole("switch", { name: "Alarm active" })).not.toBeChecked();
    expect(within(off).getByText(/Off: the speaker is not woken/)).toBeInTheDocument();
  });

  it("puts deleting at the end of the editor as the destructive action, not on the card", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    view();
    const edit = await screen.findByTestId("alarm-edit");
    expect(edit).toHaveClass("btn-secondary");
    expect(screen.queryByTestId("alarm-delete")).toBeNull();
    fireEvent.click(edit);
    const form = screen.getByTestId("alarm-form");
    const remove = within(form).getByTestId("alarm-delete");
    expect(remove).toHaveClass("btn-danger-outline");
    expect(remove).toHaveTextContent("Delete alarm");
    expect(form.lastElementChild?.lastElementChild).toBe(remove);
  });

  it("offers no delete button for a new alarm", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    view();
    fireEvent.click(await screen.findByTestId("alarm-add"));
    expect(within(screen.getByTestId("alarm-form")).queryByTestId("alarm-delete")).toBeNull();
    expect(screen.getByRole("heading", { name: "New alarm" })).toBeInTheDocument();
  });

  it("keeps the introduction to one line and states the OCT condition separately", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    view();
    await screen.findByTestId("alarm-empty");
    expect(
      screen.getByText("Wakes a speaker at the alarm time with a preset.")
    ).toBeInTheDocument();
    expect(screen.getByTestId("alarm-needs-oct")).toHaveTextContent(
      "only ring while OCT is running"
    );
  });

  it("writes the unit on the duration buttons", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    view();
    fireEvent.click(await screen.findByTestId("alarm-add"));
    expect(screen.getByTestId("alarm-duration-30")).toHaveTextContent("30 min");
  });

  it("names the raise-volume switch and describes it with its hint", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    view();
    fireEvent.click(await screen.findByTestId("alarm-add"));
    expect(screen.getByRole("switch", { name: "Raise volume slowly" })).toHaveAccessibleDescription(
      "Starts quietly and rises to the speaker's own volume."
    );
  });

  it("lists the facts of an alarm one by one without separators", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    view();
    const facts = within(await screen.findByTestId("alarm-facts")).getAllByRole("listitem");
    expect(facts.map((f) => f.textContent)).toEqual([
      "Preset 2",
      "plays 30 min",
      "Raise volume slowly",
      "Bedroom",
    ]);
  });

  it("says in the facts that the volume is not raised when the soft start is off", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([{ ...ALARM, raise_volume: false }]));
    view();
    const facts = within(await screen.findByTestId("alarm-facts")).getAllByRole("listitem");
    expect(facts.map((f) => f.textContent)).toContain("Immediately at the speaker's volume");
  });

  it("marks a one-off alarm with a tag that carries its date instead of the weekdays", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(
      list([{ ...ALARM, days: [], next_run_at: "2026-12-16T06:45:00+01:00" }])
    );
    view();
    const item = await screen.findByTestId("alarm-item");
    expect(within(item).getByTestId("alarm-once-tag")).toHaveTextContent(/^Once · .*16/);
    expect(within(item).queryByLabelText("Weekdays")).toBeNull();
  });

  it("hides the weekdays for a one-off alarm and says on which day it rings", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-15T10:00:00+01:00") });
    try {
      vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
      view();
      fireEvent.click(await screen.findByTestId("alarm-add"));
      const form = screen.getByTestId("alarm-form");
      expect(within(form).getByTestId("alarm-repeat-once")).toHaveAttribute("aria-pressed", "true");
      expect(within(form).queryByTestId("alarm-day-0")).toBeNull();
      // 07:00 has passed today: tomorrow
      expect(within(form).getByTestId("alarm-once-line")).toHaveTextContent(
        /Rings once, on .*16.* at 07:00\. After that the alarm switches itself off\./
      );
      setTime(form, "11:30");
      expect(within(form).getByTestId("alarm-once-line")).toHaveTextContent(/on .*15.* at 11:30/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the weekdays as toggles for a weekly alarm and needs at least one", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    view();
    fireEvent.click(await screen.findByTestId("alarm-add"));
    const form = screen.getByTestId("alarm-form");
    fireEvent.click(within(form).getByTestId("alarm-repeat-weekly"));
    expect(within(form).queryByTestId("alarm-once-line")).toBeNull();
    for (const day of [0, 1, 2, 3, 4]) {
      expect(within(form).getByTestId(`alarm-day-${day}`)).toHaveAttribute("aria-pressed", "true");
    }
    expect(within(form).getByTestId("alarm-day-5")).toHaveAttribute("aria-pressed", "false");
    for (const day of [0, 1, 2, 3, 4])
      fireEvent.click(within(form).getByTestId(`alarm-day-${day}`));
    expect(within(form).getByText("Choose at least one weekday.")).toBeInTheDocument();
    expect(within(form).getByTestId("alarm-save")).toBeDisabled();
    fireEvent.click(within(form).getByTestId("alarm-repeat-once"));
    expect(within(form).getByTestId("alarm-save")).toBeEnabled();
  });

  it("labels the open duration with a word and a spoken explanation", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    view();
    fireEvent.click(await screen.findByTestId("alarm-add"));
    const none = screen.getByTestId("alarm-duration-none");
    expect(none).toHaveTextContent("None");
    expect(none).toHaveAccessibleName("No duration, plays until switched off");
  });

  it("puts the add button next to the title and the OCT note at the end of the page", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    view();
    const add = await screen.findByTestId("alarm-add");
    expect(add.previousElementSibling).toBe(screen.getByRole("heading", { level: 1 }));
    const page = screen.getByTestId("alarms-page");
    expect(page.lastElementChild).toBe(screen.getByTestId("alarm-needs-oct"));
  });

  it("gives the empty list a bell icon", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    view();
    expect((await screen.findByTestId("alarm-empty")).querySelector("svg")).not.toBeNull();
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
    setTime(form, "06:45");
    fireEvent.click(within(form).getByTestId("alarm-repeat-weekly"));
    fireEvent.click(within(form).getByTestId("alarm-day-1"));
    fireEvent.click(within(form).getByTestId("alarm-day-2"));
    fireEvent.click(within(form).getByTestId("alarm-day-3"));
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
        time_zone: BROWSER_ZONE,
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
    expect(timeOf(form)).toBe("06:45");
    expect(within(form).getByTestId("alarm-day-2")).toHaveAttribute("aria-pressed", "true");
    setTime(form, "07:10");
    fireEvent.click(within(form).getByTestId("alarm-save"));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(7, expect.objectContaining({ time: "07:10" }))
    );
  });

  it("deletes only after the confirmation", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    const remove = vi.spyOn(api, "deleteAlarm").mockResolvedValue();
    view();
    fireEvent.click(await screen.findByTestId("alarm-edit"));
    expect(screen.getByRole("heading", { name: "Edit alarm" })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("alarm-delete"));
    expect(remove).not.toHaveBeenCalled();
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent("Delete alarm 06:45?");
    expect(dialog).toHaveTextContent("Mon, Tue, Wed, Thu, Fri, Preset 2 on Bedroom.");
    expect(dialog).toHaveTextContent("The alarm will not ring any more.");
    expect(screen.getByTestId("confirm-dialog-confirm")).toHaveTextContent("Delete alarm");
    fireEvent.click(screen.getByTestId("confirm-dialog-confirm"));
    await waitFor(() => expect(remove).toHaveBeenCalledWith(7));
    await waitFor(() => expect(screen.queryByTestId("alarm-form")).not.toBeInTheDocument());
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
