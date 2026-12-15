/**
 * Controls and states of the alarms page: weekdays of a listed alarm told in text (SET-05), no
 * dead "Add alarm" button without speakers (SET-09), the shared switch and chip primitives
 * (SET-10), a unique name per alarm switch (SET-23) and a visible save and last-run state (SET-26).
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, act } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { i18next } from "../i18n";
import Alarms from "./Alarms";
import * as api from "../api/alarms";

const devices = vi.hoisted(() => ({
  list: [
    { device_id: "A0F6FD5B6834", name: "Bedroom" },
    { device_id: "689E194F7D2F", name: "Kitchen" },
  ] as { device_id: string; name: string }[],
}));
vi.mock("../hooks/useDevices", () => ({
  useDevices: () => ({ data: devices.list, isLoading: false }),
}));

const ALARM: api.Alarm = {
  id: 7,
  device_id: "A0F6FD5B6834",
  time: "06:45",
  days: [0, 2, 4],
  preset: 2,
  duration: 30,
  raise_volume: false,
  enabled: true,
  last_run_at: "2026-12-10T06:45:00",
  last_result: "played",
  time_zone: "Europe/Berlin",
  next_run_at: "2026-12-11T06:45:00+01:00",
};
const list = (alarms: api.Alarm[]): api.AlarmList => ({
  server_time: "2026-12-10T15:30:00Z",
  time_zone: "UTC",
  alarms,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const view = () =>
  render(
    <MemoryRouter>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <Alarms />
      </QueryClientProvider>
    </MemoryRouter>
  );

describe("Alarms controls", () => {
  beforeAll(async () => {
    await i18next.changeLanguage("en");
    // new keys of this change; the locale files get them when the batch is merged
    i18next.addResourceBundle(
      "en",
      "translation",
      {
        alarms: {
          daysSummary: "Weekdays: {{days}}",
          noDevices: "An alarm needs a speaker. Set up a speaker first.",
          setupDevice: "Set up speaker",
        },
      },
      true,
      false
    );
  });
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubEnv("TZ", "Europe/Berlin");
    devices.list = [
      { device_id: "A0F6FD5B6834", name: "Bedroom" },
      { device_id: "689E194F7D2F", name: "Kitchen" },
    ];
  });
  afterEach(() => vi.unstubAllEnvs());

  describe("weekdays of a listed alarm (SET-05)", () => {
    it("says the active days in one sentence and hides the chips from assistive tech", async () => {
      vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
      view();
      const item = await screen.findByTestId("alarm-item");
      expect(within(item).getByTestId("alarm-days-summary")).toHaveTextContent(
        "Weekdays: Monday, Wednesday, and Friday"
      );
      const chips = within(item).getByTestId("alarm-days-chips");
      expect(chips).toHaveAttribute("aria-hidden", "true");
      expect(item.querySelector("[aria-current]")).toBeNull();
    });
  });

  describe("no speakers (SET-09)", () => {
    it("explains why no alarm can be added and links to the speaker setup", async () => {
      devices.list = [];
      vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
      view();
      await screen.findByTestId("alarm-item");
      expect(screen.queryByTestId("alarm-add")).toBeNull();
      expect(screen.queryByRole("button", { name: "Add alarm" })).toBeNull();
      expect(screen.getByTestId("alarm-no-devices")).toHaveTextContent(
        "An alarm needs a speaker. Set up a speaker first."
      );
      expect(screen.getByRole("link", { name: "Set up speaker" })).toHaveAttribute(
        "href",
        "/setup-wizard"
      );
    });

    it("does the same in the empty state", async () => {
      devices.list = [];
      vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
      view();
      const empty = await screen.findByTestId("alarm-empty");
      expect(within(empty).queryByRole("button")).toBeNull();
      expect(within(empty).getByRole("link", { name: "Set up speaker" })).toBeInTheDocument();
    });
  });

  describe("shared primitives (SET-10)", () => {
    it("uses the shared switch for the alarm and the raise-volume switches", async () => {
      vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
      view();
      const item = await screen.findByTestId("alarm-item");
      const toggle = within(item).getByRole("switch");
      expect(toggle).toHaveClass("ui-switch");
      expect(toggle).toHaveAttribute("aria-checked", "true");

      fireEvent.click(within(item).getByTestId("alarm-edit"));
      const raise = screen.getByRole("switch", { name: "Raise volume slowly" });
      expect(raise).toHaveClass("ui-switch");
      expect(raise).toHaveAttribute("aria-checked", "false");
      fireEvent.click(raise);
      expect(raise).toHaveAttribute("aria-checked", "true");
    });

    it("uses the shared chip with aria-pressed for weekdays and durations", async () => {
      vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
      view();
      fireEvent.click(await screen.findByTestId("alarm-add"));
      const form = screen.getByTestId("alarm-form");
      const monday = within(form).getByTestId("alarm-day-0");
      expect(monday).toHaveClass("ui-chip");
      expect(monday).toHaveAttribute("aria-pressed", "false");
      fireEvent.click(monday);
      expect(monday).toHaveAttribute("aria-pressed", "true");

      const thirty = within(form).getByTestId("alarm-duration-30");
      expect(thirty).toHaveClass("ui-chip");
      fireEvent.click(thirty);
      expect(thirty).toHaveAttribute("aria-pressed", "true");
      expect(within(form).getByTestId("alarm-duration-none")).toHaveAttribute(
        "aria-pressed",
        "false"
      );
    });
  });

  describe("switch names (SET-23)", () => {
    it("names every alarm switch with its time and speaker", async () => {
      vi.spyOn(api, "listAlarms").mockResolvedValue(
        list([
          ALARM,
          { ...ALARM, id: 8, device_id: "689E194F7D2F" },
          { ...ALARM, id: 9, time: "07:30", next_run_at: "2026-12-11T07:30:00+01:00" },
        ])
      );
      view();
      await screen.findAllByTestId("alarm-item");
      const names = screen.getAllByRole("switch").map((s) => s.getAttribute("aria-labelledby"));
      expect(new Set(names).size).toBe(3);
      expect(
        screen.getByRole("switch", { name: "Alarm active 06:45 Bedroom" })
      ).toBeInTheDocument();
      expect(
        screen.getByRole("switch", { name: "Alarm active 06:45 Kitchen" })
      ).toBeInTheDocument();
      expect(
        screen.getByRole("switch", { name: "Alarm active 07:30 Bedroom" })
      ).toBeInTheDocument();
    });
  });

  describe("save and last run (SET-26)", () => {
    it("shows a spinner on the save button while saving and keeps the focus there", async () => {
      vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
      const pending = deferred<api.Alarm>();
      vi.spyOn(api, "createAlarm").mockReturnValue(pending.promise);
      view();
      fireEvent.click(await screen.findByTestId("alarm-add"));
      const save = screen.getByTestId("alarm-save");
      save.focus();
      fireEvent.click(save);
      await waitFor(() => expect(save).toHaveAttribute("aria-busy", "true"));
      expect(save.querySelector(".spinner-small")).not.toBeNull();
      expect(save).not.toBeDisabled();
      expect(document.activeElement).toBe(save);
      await act(async () => pending.resolve(ALARM));
    });

    it("marks a failed last run differently from a successful one", async () => {
      vi.spyOn(api, "listAlarms").mockResolvedValue(
        list([ALARM, { ...ALARM, id: 8, last_result: "failed" }])
      );
      view();
      const [ok, failed] = await screen.findAllByTestId("alarm-result");
      expect(ok).toHaveAttribute("data-result", "played");
      expect(failed).toHaveAttribute("data-result", "failed");
      expect(failed).toHaveClass("al-result--failed");
      expect(ok).not.toHaveClass("al-result--failed");
      const okIcon = ok?.querySelector("svg");
      const failedIcon = failed?.querySelector("svg");
      expect(okIcon).not.toBeNull();
      expect(failedIcon).not.toBeNull();
      expect(failedIcon?.innerHTML).not.toBe(okIcon?.innerHTML);
    });

    it("calls a run without result running, not never", async () => {
      vi.spyOn(api, "listAlarms").mockResolvedValue(list([{ ...ALARM, last_result: null }]));
      view();
      expect(await screen.findByTestId("alarm-result")).toHaveAttribute("data-result", "running");
    });
  });
});
