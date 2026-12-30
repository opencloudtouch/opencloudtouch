import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import Alarms from "./Alarms";
import { alarmSpeakers } from "./alarmUtils";
import * as api from "../api/alarms";
import * as presets from "../api/presets";
import * as devicesApi from "../api/devices";
import { _resetOfflineStore, markDeviceOffline } from "../api/offlineDeviceStore";
import { expectNoRawText } from "../../tests/unit/helpers/translatedError";

// tests/setup.ts stubs the router hooks; the editor is a route of its own, so the real ones are needed
vi.mock("react-router", async () => await vi.importActual("react-router"));

vi.mock("../hooks/useDevices", () => ({
  useDevices: () => ({
    data: [
      { device_id: "689E194F7D2F", name: "Kitchen" },
      { device_id: "A0F6FD5B6834", name: "Bedroom" },
      { device_id: "00BATH000000", name: "Bath" },
    ],
    isLoading: false,
  }),
}));

const KITCHEN = "689E194F7D2F";
const BEDROOM = "A0F6FD5B6834";
const BATH = "00BATH000000";

const ALARM: api.Alarm = {
  id: 7,
  device_ids: [BEDROOM],
  time: "06:45",
  days: [0, 1, 2, 3, 4],
  preset: 2,
  duration: 30,
  raise_volume: true,
  enabled: true,
  last_run_at: "2026-12-10T06:45:00",
  last_result: "played",
  last_results: [{ device_id: BEDROOM, result: "played" }],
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
const openRow = (form: HTMLElement, row: string) =>
  fireEvent.click(within(form).getByTestId(`alarm-row-${row}`));

function Where() {
  const location = useLocation();
  return (
    <span data-testid="where" data-state={JSON.stringify(location.state)}>
      {location.pathname + location.search}
    </span>
  );
}

const view = (path = "/alarms") =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/alarms" element={<Alarms />} />
          <Route path="/alarms/new" element={<Alarms />} />
          <Route path="/alarms/:alarmId" element={<Alarms />} />
        </Routes>
        <Where />
      </MemoryRouter>
    </QueryClientProvider>
  );

describe("Alarms", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubEnv("TZ", BROWSER_ZONE);
    vi.spyOn(presets, "getDevicePresets").mockRejectedValue(new Error("offline"));
    // OCT answers the playback state of an unreachable speaker with online: false
    vi.spyOn(devicesApi, "getNowPlaying").mockImplementation(
      async (id) => ({ source: "STANDBY", online: id !== BATH }) as devicesApi.NowPlayingState
    );
    _resetOfflineStore();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("lists the alarms with speakers, time, weekdays and the last result", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    view();
    const item = await screen.findByTestId("alarm-item");
    expect(item).toHaveTextContent("06:45");
    expect(within(item).getByTestId("alarm-speakers")).toHaveTextContent("Bedroom");
    expect(within(item).getByTestId("alarm-result")).toHaveAttribute("data-result", "played");
    expect(screen.getByTestId("alarm-time-zone")).toHaveTextContent(BROWSER_ZONE);
    expect(screen.queryByTestId("alarm-server-time")).toBeNull();
  });

  it("shows every speaker of an alarm and the preset as one per speaker", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(
      list([{ ...ALARM, device_ids: [KITCHEN, BATH] }])
    );
    view();
    const item = await screen.findByTestId("alarm-item");
    const speakers = within(within(item).getByTestId("alarm-speakers")).getAllByRole("listitem");
    expect(speakers.map((s) => s.textContent)).toEqual(["Kitchen", "Bath"]);
    expect(within(item).getByTestId("alarm-facts")).toHaveTextContent("Preset no. 2 · per speaker");
  });

  it("names the result per speaker when not every speaker played", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(
      list([
        {
          ...ALARM,
          device_ids: [KITCHEN, BATH],
          last_result: "partial",
          last_results: [
            { device_id: KITCHEN, result: "played" },
            { device_id: BATH, result: "failed" },
          ],
        },
      ])
    );
    view();
    const result = within(await screen.findByTestId("alarm-item")).getByTestId("alarm-result");
    expect(result).toHaveAttribute("data-result", "partial");
    expect(result).toHaveTextContent(/Last .*: Kitchen played, Bath not reachable/);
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
    const marked = [...item.querySelectorAll(".al-day")].flatMap((li, day) =>
      (li as HTMLElement).dataset.on === "true" ? [day] : []
    );
    expect(marked).toEqual(on);

    // the editor shows the same time and days
    fireEvent.click(within(item).getByTestId("alarm-edit"));
    const form = screen.getByTestId("alarm-form");
    expect(timeOf(form)).toBe(at);
    openRow(form, "repeat");
    expect(within(form).getByTestId("alarm-repeat-custom")).toBeChecked();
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
    fireEvent.click(await screen.findByRole("switch"));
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

  it("opens the editor as its own view: the list is hidden while editing", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    view("/alarms?device=" + KITCHEN);
    fireEvent.click(await screen.findByTestId("alarm-edit"));
    expect(screen.getByTestId("where")).toHaveTextContent(`/alarms/7?device=${KITCHEN}`);
    expect(screen.getByTestId("alarm-form")).toBeInTheDocument();
    expect(screen.queryByTestId("alarm-item")).toBeNull();
    expect(screen.queryByTestId("alarm-add")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    fireEvent.click(screen.getByTestId("alarm-cancel"));
    expect(screen.getByTestId("where")).toHaveTextContent(`/alarms?device=${KITCHEN}`);
    expect(await screen.findByTestId("alarm-item")).toBeInTheDocument();
  });

  it("goes back to the list with the back link", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    view("/alarms/new");
    fireEvent.click(await screen.findByRole("link", { name: "Alarms" }));
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/alarms$/);
  });

  it("says when the alarm in the address does not exist", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    view("/alarms/99");
    expect(await screen.findByTestId("alarm-missing")).toHaveTextContent(
      "This alarm no longer exists."
    );
  });

  it("shows the settings as summary rows that open one at a time", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    view("/alarms/7");
    const form = await screen.findByTestId("alarm-form");
    const rows = ["repeat", "speakers", "preset", "duration"].map((r) =>
      within(form).getByTestId(`alarm-row-${r}`)
    );
    expect(rows.map((r) => r.textContent)).toEqual([
      "RepeatWeekdays",
      "SpeakersBedroom",
      "PresetNo. 2",
      "Turn off after (min)30 min",
    ]);
    expect(rows.every((r) => r.getAttribute("aria-expanded") === "false")).toBe(true);
    openRow(form, "speakers");
    expect(rows[1]).toHaveAttribute("aria-expanded", "true");
    openRow(form, "duration");
    expect(rows[1]).toHaveAttribute("aria-expanded", "false");
    expect(rows[3]).toHaveAttribute("aria-expanded", "true");
  });

  it.each([
    ["once", []],
    ["workdays", [0, 1, 2, 3, 4]],
    ["weekend", [5, 6]],
    ["daily", [0, 1, 2, 3, 4, 5, 6]],
  ])("saves the repeat choice %s as its weekdays", async (choice, days) => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    const create = vi.spyOn(api, "createAlarm").mockResolvedValue(ALARM);
    view("/alarms/new");
    const form = await screen.findByTestId("alarm-form");
    openRow(form, "repeat");
    fireEvent.click(within(form).getByTestId(`alarm-repeat-${choice}`));
    expect(within(form).queryByTestId("alarm-day-0")).toBeNull();
    fireEvent.click(within(form).getByTestId("alarm-save"));
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ days })));
  });

  it("shows the weekday toggles for custom days and needs at least one", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    view("/alarms/new");
    const form = await screen.findByTestId("alarm-form");
    openRow(form, "repeat");
    fireEvent.click(within(form).getByTestId("alarm-repeat-custom"));
    for (const day of [0, 1, 2, 3, 4]) {
      expect(within(form).getByTestId(`alarm-day-${day}`)).toHaveAttribute("aria-pressed", "true");
      fireEvent.click(within(form).getByTestId(`alarm-day-${day}`));
    }
    expect(within(form).getByText("Choose at least one day.")).toBeInTheDocument();
    expect(within(form).getByTestId("alarm-save")).toBeDisabled();
    fireEvent.click(within(form).getByTestId("alarm-day-2"));
    expect(within(form).getByTestId("alarm-row-repeat")).toHaveTextContent("Wed");
    expect(within(form).getByTestId("alarm-save")).toBeEnabled();
  });

  it("says on which day a one-off alarm rings", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-15T10:00:00+01:00") });
    try {
      vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
      view("/alarms/new");
      const form = await screen.findByTestId("alarm-form");
      openRow(form, "repeat");
      // 07:00 has passed today: tomorrow
      expect(within(form).getByTestId("alarm-once-line")).toHaveTextContent(/16.*, then off/);
      setTime(form, "11:30");
      expect(within(form).getByTestId("alarm-once-line")).toHaveTextContent(/15.*, then off/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("preselects the speaker of the page and repeats on weekdays for a new alarm", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    const create = vi.spyOn(api, "createAlarm").mockResolvedValue(ALARM);
    view(`/alarms/new?device=${BEDROOM}`);
    const form = await screen.findByTestId("alarm-form");
    expect(screen.getByRole("heading", { name: "New alarm" })).toBeInTheDocument();
    expect(within(form).queryByTestId("alarm-delete")).toBeNull();
    fireEvent.click(within(form).getByTestId("alarm-save"));
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith({
        device_ids: [BEDROOM],
        time: "07:00",
        days: [0, 1, 2, 3, 4],
        preset: 1,
        duration: null,
        raise_volume: false,
        enabled: true,
        time_zone: BROWSER_ZONE,
      })
    );
    expect(await screen.findByTestId("alarm-status")).toHaveTextContent("Alarm saved.");
    // shown once: a reload or Back must not bring it back (UA-192)
    await waitFor(() => expect(screen.getByTestId("where")).toHaveAttribute("data-state", "null"));
    expect(screen.getByTestId("where")).toHaveTextContent(`/alarms?device=${BEDROOM}`);
  });

  it("creates an alarm for several speakers, an offline one included", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    const create = vi.spyOn(api, "createAlarm").mockResolvedValue(ALARM);
    view("/alarms/new");
    const form = await screen.findByTestId("alarm-form");
    setTime(form, "06:45");
    openRow(form, "speakers");
    const bath = within(form).getByTestId(`alarm-device-${BATH}`);
    const bathRow = bath.closest("label") as HTMLElement;
    expect(bathRow).toHaveTextContent("Offline");
    expect(bathRow).toHaveTextContent("Bath plays only if it can be reached at the alarm time.");
    fireEvent.click(bath);
    fireEvent.click(within(form).getByTestId(`alarm-device-${BEDROOM}`));
    expect(within(form).getByTestId("alarm-row-speakers")).toHaveTextContent(
      "SpeakersKitchen, Bedroom, Bath"
    );
    openRow(form, "preset");
    expect(within(form).getByTestId("alarm-row-preset")).toHaveTextContent("No. 1 · per speaker");
    fireEvent.click(within(form).getByTestId("alarm-preset-3"));
    // the warning stays visible with the speaker list closed
    expect(within(form).getByTestId("alarm-offline-warning")).toHaveTextContent(
      "Bath plays only if it can be reached at the alarm time."
    );
    openRow(form, "duration");
    fireEvent.click(within(form).getByTestId("alarm-duration-60"));
    fireEvent.click(within(form).getByRole("switch"));
    fireEvent.click(within(form).getByTestId("alarm-save"));
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith({
        device_ids: [KITCHEN, BEDROOM, BATH],
        time: "06:45",
        days: [0, 1, 2, 3, 4],
        preset: 3,
        duration: 60,
        raise_volume: true,
        enabled: true,
        time_zone: BROWSER_ZONE,
      })
    );
    await waitFor(() => expect(screen.queryByTestId("alarm-form")).not.toBeInTheDocument());
  });

  it("needs at least one speaker", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    view("/alarms/new");
    const form = await screen.findByTestId("alarm-form");
    openRow(form, "speakers");
    fireEvent.click(within(form).getByTestId(`alarm-device-${KITCHEN}`));
    expect(within(form).getByText("Choose at least one speaker.")).toBeInTheDocument();
    expect(within(form).getByTestId("alarm-row-speakers")).toHaveTextContent("None chosen");
    expect(within(form).getByTestId("alarm-save")).toBeDisabled();
  });

  it("lists the station of each speaker under the preset numbers", async () => {
    vi.spyOn(presets, "getDevicePresets").mockImplementation(async (id) =>
      id === KITCHEN
        ? ([{ preset_number: 2, station_name: "Radio Paradise" }] as never)
        : ([{ preset_number: 2, station_name: "FM4" }] as never)
    );
    vi.spyOn(api, "listAlarms").mockResolvedValue(
      list([{ ...ALARM, device_ids: [KITCHEN, BEDROOM] }])
    );
    view("/alarms/7");
    const form = await screen.findByTestId("alarm-form");
    openRow(form, "preset");
    expect(
      within(form).getByText("Each speaker plays its own preset with this number.")
    ).toBeVisible();
    const two = within(form).getByTestId("alarm-preset-2").closest("label") as HTMLElement;
    await waitFor(() => expect(two).toHaveTextContent("Kitchen: Radio Paradise · Bedroom: FM4"));
    const one = within(form).getByTestId("alarm-preset-1").closest("label") as HTMLElement;
    expect(one).toHaveTextContent("Kitchen: empty · Bedroom: empty");
  });

  it("names the station for an alarm with one speaker", async () => {
    vi.spyOn(presets, "getDevicePresets").mockResolvedValue([
      { preset_number: 2, station_name: "FM4" },
    ] as never);
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    view();
    const facts = within(await screen.findByTestId("alarm-facts")).getAllByRole("listitem");
    await waitFor(() => expect(facts[0]).toHaveTextContent("Preset 2 · FM4"));
  });

  it("sets Never again after a duration and explains both", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    const update = vi.spyOn(api, "updateAlarm").mockResolvedValue(ALARM);
    view("/alarms/7");
    const form = await screen.findByTestId("alarm-form");
    openRow(form, "duration");
    expect(within(form).getByTestId("alarm-duration-30")).toHaveAttribute("aria-pressed", "true");
    expect(within(form).getByTestId("alarm-duration-30")).toHaveTextContent(/^30$/);
    expect(within(form).getByText("Goes to standby after 30 min.")).toBeInTheDocument();
    fireEvent.click(within(form).getByTestId("alarm-duration-none"));
    expect(within(form).getByTestId("alarm-duration-none")).toHaveTextContent("Never");
    expect(within(form).getByText("Plays until you turn it off.")).toBeInTheDocument();
    fireEvent.click(within(form).getByTestId("alarm-save"));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(7, expect.objectContaining({ duration: null }))
    );
  });

  it("names the slow-louder switch and says what it does in both states", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    view("/alarms/new");
    const raise = await screen.findByRole("switch", { name: "Slowly louder" });
    expect(raise).not.toBeChecked();
    expect(screen.getByText("Starts right away at the speaker's own volume.")).toBeInTheDocument();
    fireEvent.click(raise);
    expect(raise).toBeChecked();
    expect(
      screen.getByText("Starts quietly, rises to the speaker's own volume.")
    ).toBeInTheDocument();
  });

  it("puts Cancel and Save side by side and Delete apart from them", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    view("/alarms/7");
    const form = await screen.findByTestId("alarm-form");
    const save = within(form).getByTestId("alarm-save");
    const cancel = within(form).getByTestId("alarm-cancel");
    expect(save.parentElement).toBe(cancel.parentElement);
    expect(cancel.nextElementSibling).toBe(save);
    const remove = within(form).getByTestId("alarm-delete");
    expect(remove.parentElement).not.toBe(save.parentElement);
    expect(remove).toHaveClass("btn-danger-outline");
    expect(remove).toHaveTextContent("Delete alarm");
    expect(form.lastElementChild).toBe(remove);
  });

  it("asks inline before deleting, without a dialog", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    const remove = vi.spyOn(api, "deleteAlarm").mockResolvedValue();
    view("/alarms/7");
    const form = await screen.findByTestId("alarm-form");
    expect(screen.getByRole("heading", { name: "Edit alarm" })).toBeInTheDocument();
    fireEvent.click(within(form).getByTestId("alarm-delete"));
    expect(remove).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    const confirm = within(form).getByTestId("alarm-delete-confirm");
    expect(confirm).toHaveTextContent("Delete alarm 06:45?");
    expect(confirm).toHaveTextContent("Mon, Tue, Wed, Thu, Fri, Preset 2 on Bedroom.");
    expect(within(confirm).getByTestId("alarm-delete-cancel")).toHaveFocus();
    expect(within(confirm).getByTestId("alarm-delete-yes")).toHaveTextContent(/^Delete$/);
    expect(confirm).toHaveTextContent("The alarm will not play any more.");

    fireEvent.click(within(confirm).getByTestId("alarm-delete-cancel"));
    expect(within(form).queryByTestId("alarm-delete-confirm")).toBeNull();
    fireEvent.click(within(form).getByTestId("alarm-delete"));
    fireEvent.click(screen.getByTestId("alarm-delete-yes"));
    await waitFor(() => expect(remove).toHaveBeenCalledWith(7));
    expect(await screen.findByTestId("alarm-status")).toHaveTextContent("Alarm deleted.");
    expect(screen.queryByTestId("alarm-form")).toBeNull();
  });

  it("keeps the editor and says so when deleting fails", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    vi.spyOn(api, "deleteAlarm").mockRejectedValue(new Error("Alarm not found"));
    view("/alarms/7");
    fireEvent.click(await screen.findByTestId("alarm-delete"));
    fireEvent.click(screen.getByTestId("alarm-delete-yes"));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The alarm could not be deleted. It is unchanged.");
    expect(alert.querySelector("svg")).not.toBeNull();
    expectNoRawText(document, "Alarm not found");
    expect(screen.getByTestId("alarm-form")).toBeInTheDocument();
  });

  it("shows an empty state with the action that fixes it", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    view();
    const empty = await screen.findByTestId("alarm-empty");
    expect(empty).toHaveTextContent("No alarm yet.");
    expect(empty.querySelector("svg")).not.toBeNull();
    fireEvent.click(within(empty).getByRole("link", { name: "Add alarm" }));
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
    expect(within(on).getByRole("switch", { name: "06:45 Alarm active" })).toBeChecked();
    expect(within(on).getByText(/Wakes the speaker at this time/)).toBeInTheDocument();
    expect(within(off).getByRole("switch", { name: "06:45 Alarm active" })).not.toBeChecked();
    expect(within(off).getByText(/Off: the speaker is not woken/)).toBeInTheDocument();
  });

  it("keeps the introduction to one line and states the OCT condition separately", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    view();
    await screen.findByTestId("alarm-empty");
    expect(
      screen.getByText("Wakes one or more speakers at the alarm time with a preset.")
    ).toBeInTheDocument();
    expect(screen.getByTestId("alarm-needs-oct")).toHaveTextContent(
      "only ring while OCT is running"
    );
  });

  it("lists the facts of an alarm one by one without separators", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    view();
    const facts = within(await screen.findByTestId("alarm-facts")).getAllByRole("listitem");
    expect(facts.map((f) => f.textContent)).toEqual(["Preset 2", "plays 30 min", "Slowly louder"]);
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

  it("puts the add button next to the title and the OCT note at the end of the page", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    view();
    const add = await screen.findByTestId("alarm-add");
    expect(add.previousElementSibling).toBe(screen.getByRole("heading", { level: 1 }));
    const page = screen.getByTestId("alarms-page");
    expect(page.lastElementChild).toBe(screen.getByTestId("alarm-needs-oct"));
  });

  it("switches an alarm off", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    const update = vi.spyOn(api, "updateAlarm").mockResolvedValue({ ...ALARM, enabled: false });
    view();
    fireEvent.click(await screen.findByRole("switch"));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(
        7,
        expect.objectContaining({ enabled: false, device_ids: [BEDROOM] })
      )
    );
  });

  it("edits an alarm with the editor prefilled", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    const update = vi.spyOn(api, "updateAlarm").mockResolvedValue(ALARM);
    view();
    fireEvent.click(await screen.findByTestId("alarm-edit"));
    const form = screen.getByTestId("alarm-form");
    expect(timeOf(form)).toBe("06:45");
    openRow(form, "repeat");
    expect(within(form).getByTestId("alarm-repeat-workdays")).toBeChecked();
    setTime(form, "07:10");
    fireEvent.click(within(form).getByTestId("alarm-save"));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(
        7,
        expect.objectContaining({ time: "07:10", device_ids: [BEDROOM] })
      )
    );
  });

  it("shows a save error as an alert and keeps the editor", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    vi.spyOn(api, "createAlarm").mockRejectedValue(new Error("Device not found"));
    view("/alarms/new");
    fireEvent.click(await screen.findByTestId("alarm-save"));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The alarm could not be saved. Your entries are still here.");
    expect(alert.querySelector("svg")).not.toBeNull();
    expectNoRawText(document, "Device not found");
    expect(screen.getByTestId("alarm-form")).toBeInTheDocument();
    expect(screen.getByTestId("alarm-save")).toHaveTextContent("Save");
  });
});

describe("Alarms: UI audit", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubEnv("TZ", BROWSER_ZONE);
    _resetOfflineStore();
    vi.spyOn(presets, "getDevicePresets").mockRejectedValue(new Error("offline"));
    vi.spyOn(devicesApi, "getNowPlaying").mockResolvedValue({
      source: "STANDBY",
      online: true,
    } as devicesApi.NowPlayingState);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  const slots = (...numbers: number[]) =>
    numbers.map((n) => ({ preset_number: n, station_name: `Station ${n}` })) as never;

  it("the time is a heading and only the active days are read, in full (UA-108)", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([{ ...ALARM, days: [0, 5] }]));
    view();
    const item = await screen.findByTestId("alarm-item");
    expect(within(item).getByRole("heading", { level: 2, name: "06:45" })).toBeInTheDocument();
    expect(within(item).getByText("Monday, Saturday")).toBeInTheDocument();
    expect(item.querySelector(".al-days")).toHaveAttribute("aria-hidden", "true");
    expect(item.querySelector("[aria-current]")).toBeNull();
  });

  it("says in the row what happened to the switch, without raw text (UA-125, UA-106)", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    const update = vi.spyOn(api, "updateAlarm").mockRejectedValueOnce(new Error("Failed to fetch"));
    view();
    const item = await screen.findByTestId("alarm-item");
    fireEvent.click(within(item).getByRole("switch"));
    expect(await within(item).findByRole("alert")).toHaveTextContent(
      "The alarm could not be switched. It is unchanged."
    );
    expectNoRawText(document, "Failed to fetch");
    await waitFor(() => expect(within(item).getByRole("switch")).not.toHaveAttribute("aria-busy"));

    update.mockResolvedValue({ ...ALARM, enabled: false });
    fireEvent.click(within(item).getByRole("switch"));
    expect(await within(item).findByTestId("alarm-status")).toHaveTextContent(
      "Alarm switched off."
    );
    expect(within(item).queryByRole("alert")).toBeNull();
  });

  it("an address of an alarm shows the load error with Retry (UA-107)", async () => {
    vi.spyOn(api, "listAlarms")
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(list([ALARM]));
    view("/alarms/7");
    expect(screen.getByRole("status")).toHaveTextContent("Loading alarms");
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    expect(await screen.findByTestId("alarm-form")).toBeInTheDocument();
  });

  it("a missing alarm is no error and offers the way back (UA-126)", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    view("/alarms/99");
    const missing = await screen.findByTestId("alarm-missing");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(missing.querySelector("svg")).not.toBeNull();
    fireEvent.click(within(missing).getByRole("link", { name: "Back to alarms" }));
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/alarms$/);
  });

  it("starts a new alarm on the first slot with a station and warns about an empty one (UA-033)", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    vi.mocked(presets.getDevicePresets).mockResolvedValue(slots(3, 5));
    const create = vi.spyOn(api, "createAlarm").mockResolvedValue(ALARM);
    view("/alarms/new");
    const form = await screen.findByTestId("alarm-form");
    const row = within(form).getByTestId("alarm-row-preset");
    await waitFor(() => expect(row).toHaveTextContent("No. 3 · Station 3"));
    expect(within(form).queryByTestId("alarm-empty-preset")).toBeNull();

    openRow(form, "preset");
    fireEvent.click(within(form).getByTestId("alarm-preset-1"));
    expect(row).toHaveTextContent("No. 1 · empty");
    expect(within(form).getByTestId("alarm-empty-preset")).toHaveTextContent(
      "Preset 1 is empty on Kitchen: nothing will play there."
    );
    fireEvent.click(within(form).getByTestId("alarm-save"));
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith(expect.objectContaining({ preset: 1 }))
    );
  });

  it("keeps the focus on Save while it runs and sends it once (UA-009)", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    const create = vi.spyOn(api, "createAlarm").mockReturnValue(new Promise(() => {}));
    view("/alarms/new");
    const save = await screen.findByTestId("alarm-save");
    save.focus();
    fireEvent.click(save);
    await waitFor(() => expect(save).toHaveAttribute("aria-busy", "true"));
    expect(save).toHaveFocus();
    fireEvent.click(save);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("shows the date of the last run without seconds, in the chosen language (UA-187)", async () => {
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
    view();
    const result = await screen.findByTestId("alarm-result");
    expect(result).toHaveTextContent(/12\/10\/26, 6:45\sAM/);
  });
});

describe("speakers of an alarm (UA-115)", () => {
  const left = {
    device_id: "L",
    name: "Left",
    stereo_role: "LEFT" as const,
    stereo_master: true,
    stereo_pair_name: "Living room",
  };
  const right = {
    ...left,
    device_id: "R",
    name: "Right",
    stereo_role: "RIGHT" as const,
    stereo_master: false,
  };
  const names = (stored: string[]) =>
    alarmSpeakers([left, right, { device_id: "K", name: "Kitchen" }], stored).map((d) => d.name);

  it("a stereo pair is listed once, with its name", () => {
    expect(names([])).toEqual(["Living room", "Kitchen"]);
  });

  it("a stored alarm on the other half or on an unknown speaker can be unticked", () => {
    expect(names(["R", "GONE"])).toEqual(["Living room", "Kitchen", "Right", "GONE"]);
  });
});

describe("Alarms: reachability", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    _resetOfflineStore();
    vi.spyOn(presets, "getDevicePresets").mockResolvedValue([]);
  });

  it("marks a speaker that this session already knows as offline", async () => {
    vi.spyOn(devicesApi, "getNowPlaying").mockReturnValue(new Promise(() => {}));
    markDeviceOffline(KITCHEN);
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    view("/alarms/new");
    const form = await screen.findByTestId("alarm-form");
    expect(within(form).getByTestId("alarm-offline-warning")).toHaveTextContent(
      "Kitchen plays only if it can be reached at the alarm time."
    );
  });

  it("shows no warning while every chosen speaker is reachable", async () => {
    vi.spyOn(devicesApi, "getNowPlaying").mockResolvedValue({
      source: "STANDBY",
      online: true,
    } as devicesApi.NowPlayingState);
    vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
    view("/alarms/new");
    const form = await screen.findByTestId("alarm-form");
    openRow(form, "speakers");
    await waitFor(() => expect(devicesApi.getNowPlaying).toHaveBeenCalledTimes(3));
    expect(within(form).queryByText("Offline")).toBeNull();
    openRow(form, "speakers");
    expect(within(form).queryByTestId("alarm-offline-warning")).toBeNull();
  });
});
