/**
 * Feedback of the alarms page: translated errors with an icon and a next step (SET-06), status
 * announcements in regions that exist before their text (SET-07), and the alarm switch that
 * moves at once and reverts with an inline error (SET-08).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { i18next } from "../i18n";
import Alarms from "./Alarms";
import * as api from "../api/alarms";

vi.mock("../hooks/useDevices", () => ({
  useDevices: () => ({
    data: [{ device_id: "A0F6FD5B6834", name: "Bedroom" }],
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
  raise_volume: false,
  enabled: true,
  last_run_at: null,
  last_result: null,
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
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const view = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Alarms />
    </QueryClientProvider>
  );

const t = (key: string) => i18next.t(key);

describe("Alarms feedback", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubEnv("TZ", "Europe/Berlin");
  });
  afterEach(() => vi.unstubAllEnvs());

  describe("alarm switch (SET-08)", () => {
    it("moves at once, shows that it is pending and sends only one request", async () => {
      vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
      const pending = deferred<api.Alarm>();
      const update = vi.spyOn(api, "updateAlarm").mockReturnValue(pending.promise);
      view();
      const toggle = await screen.findByRole("switch", { name: "Alarm active 06:45 Bedroom" });
      expect(toggle).toBeChecked();
      fireEvent.click(toggle);

      expect(toggle).not.toBeChecked();
      expect(toggle).toHaveAttribute("aria-busy", "true");
      expect(toggle).toHaveAttribute("aria-disabled", "true");
      expect(toggle).not.toBeDisabled();
      const item = screen.getByTestId("alarm-item");
      expect(within(item).getByText(t("alarms.enabledHint.pendingOff"))).toBeInTheDocument();

      fireEvent.click(toggle);
      expect(update).toHaveBeenCalledTimes(1);

      await act(async () => pending.resolve({ ...ALARM, enabled: false }));
      await waitFor(() => expect(toggle).not.toHaveAttribute("aria-busy", "true"));
    });

    it("reverts and shows a translated inline error in the row when switching fails", async () => {
      vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
      vi.spyOn(api, "updateAlarm").mockRejectedValue(new Error("Internal Server Error xyz"));
      view();
      const toggle = await screen.findByRole("switch", { name: "Alarm active 06:45 Bedroom" });
      toggle.focus();
      fireEvent.click(toggle);

      const item = screen.getByTestId("alarm-item");
      const alert = await within(item).findByRole("alert");
      expect(alert).toHaveTextContent(t("alarms.error.switchOff"));
      expect(alert).toHaveTextContent(t("errors.unknown"));
      expect(alert).not.toHaveTextContent("xyz");
      expect(alert.querySelector("svg")).not.toBeNull();
      expect(toggle).toBeChecked();
      expect(toggle).not.toHaveAttribute("aria-busy", "true");
      expect(document.activeElement).toBe(toggle);
      // the page top stays quiet: the error is next to the switch only
      expect(screen.getAllByRole("alert")).toHaveLength(1);
    });
  });

  describe("status announcements (SET-07)", () => {
    it("announces a switched alarm in a region of its row that existed before", async () => {
      vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
      vi.spyOn(api, "updateAlarm").mockResolvedValue({ ...ALARM, enabled: false });
      view();
      const item = await screen.findByTestId("alarm-item");
      const region = within(item).getByRole("status");
      expect(region).toBeEmptyDOMElement();
      fireEvent.click(within(item).getByRole("switch"));
      await waitFor(() => expect(region).toHaveTextContent(t("alarms.switchedOff")));
      expect(region.isConnected).toBe(true);
    });

    it("announces a saved alarm in the always present page status region", async () => {
      vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
      vi.spyOn(api, "updateAlarm").mockResolvedValue(ALARM);
      view();
      await screen.findByTestId("alarm-item");
      const region = screen.getByTestId("alarm-status");
      expect(region).toHaveAttribute("role", "status");
      expect(region).toBeEmptyDOMElement();
      fireEvent.click(screen.getByTestId("alarm-edit"));
      fireEvent.click(screen.getByTestId("alarm-save"));
      await waitFor(() => expect(region).toHaveTextContent(t("alarms.saved")));
      expect(screen.getByTestId("alarm-status")).toBe(region);
    });
  });

  describe("error messages (SET-06)", () => {
    it("shows a save error as a translated sentence with an icon, not the raw text", async () => {
      vi.spyOn(api, "listAlarms").mockResolvedValue(list([]));
      vi.spyOn(api, "createAlarm").mockRejectedValue(new Error("Device not found"));
      view();
      fireEvent.click(await screen.findByTestId("alarm-add"));
      fireEvent.click(screen.getByTestId("alarm-save"));
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(t("alarms.error.save"));
      expect(alert).toHaveTextContent(t("errors.unknown"));
      expect(alert).not.toHaveTextContent("Device not found");
      expect(alert.querySelector("svg")).not.toBeNull();
    });

    it("shows a load error as a translated sentence with an icon and a retry", async () => {
      vi.spyOn(api, "listAlarms").mockRejectedValue(new TypeError("Failed to fetch"));
      view();
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(t("alarms.error.load"));
      expect(alert).toHaveTextContent(t("errors.networkFailed"));
      expect(alert.querySelector("svg")).not.toBeNull();
      expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    });

    it("shows a delete error in the row that stays", async () => {
      vi.spyOn(api, "listAlarms").mockResolvedValue(list([ALARM]));
      vi.spyOn(api, "deleteAlarm").mockRejectedValue(new Error("boom"));
      view();
      fireEvent.click(await screen.findByTestId("alarm-delete"));
      fireEvent.click(screen.getByTestId("confirm-dialog-confirm"));
      const item = screen.getByTestId("alarm-item");
      const alert = await within(item).findByRole("alert");
      expect(alert).toHaveTextContent(t("alarms.error.delete"));
      expect(alert).not.toHaveTextContent("boom");
    });
  });

  describe("switched-off alarm (SET-04)", () => {
    it("marks a switched-off alarm with a visible badge", async () => {
      vi.spyOn(api, "listAlarms").mockResolvedValue(list([{ ...ALARM, enabled: false }]));
      view();
      const item = await screen.findByTestId("alarm-item");
      expect(within(item).getByTestId("alarm-off-badge")).toHaveTextContent(t("alarms.offBadge"));
    });
  });
});
