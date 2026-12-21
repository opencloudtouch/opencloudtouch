import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { i18next } from "../i18n";
import SpeakerSettings from "./SpeakerSettings";
import * as api from "../api/speakerSettings";
import * as devicesApi from "../api/devices";
import { ApiError } from "../api/types";

vi.mock("react-router", async () => await vi.importActual("react-router"));
vi.mock("../api/speakerSettings");
vi.mock("../api/devices", async () => ({
  ...(await vi.importActual("../api/devices")),
  renameDevice: vi.fn(),
}));

const t = (key: string, options?: Record<string, unknown>) => i18next.t(key, options);
const DEVICE = { device_id: "AABB", name: "Küche", model: "SoundTouch 30" };

const NONE: api.SettingsSupport = {
  language: false,
  clock_display: false,
  clock_time: false,
  auto_standby: false,
  bass: null,
  balance: null,
  treble: null,
  tone_bass: null,
  center_level: null,
  surround_level: null,
  audio_modes: [],
  bluetooth: false,
};

function settings(
  support: Partial<api.SettingsSupport>,
  values: Partial<api.SettingsValues> = {},
  reachable = true
): api.SpeakerSettings {
  return {
    device_id: "AABB",
    reachable,
    probed_at: "2026-12-20T10:00:00+01:00",
    support: { ...NONE, ...support },
    values: {
      language: 2,
      clock_display: true,
      clock_format: "24",
      clock_time: "2026-12-20T14:05:00",
      auto_standby: true,
      bass: -3,
      balance: 0,
      treble: 0,
      tone_bass: 0,
      center_level: 0,
      surround_level: 0,
      audio_mode: "AUDIO_MODE_NORMAL",
      ...values,
    },
  };
}

const ST30 = settings({
  language: true,
  clock_display: true,
  clock_time: true,
  auto_standby: true,
  bass: { minimum: -9, maximum: 0, step: 1, default: 0 },
  bluetooth: true,
});

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/devices/AABB/settings"]}>
        <Routes>
          <Route
            path="/devices/:deviceId/settings"
            element={<SpeakerSettings devices={[DEVICE]} />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

const row = (label: string) => screen.getByText(label).closest(".ss-row") as HTMLElement;

describe("SpeakerSettings page", () => {
  beforeEach(() => {
    vi.mocked(api.getSpeakerSettings).mockReset();
  });

  it("renders only what a speaker with display supports", async () => {
    vi.mocked(api.getSpeakerSettings).mockResolvedValue(ST30);
    renderPage();
    expect(await screen.findByText(t("speakerSettings.language.label"))).toBeInTheDocument();
    expect(screen.getByText(t("speakerSettings.clock.display"))).toBeInTheDocument();
    expect(screen.getByText(t("speakerSettings.autoStandby.label"))).toBeInTheDocument();
    expect(screen.getByText(t("speakerSettings.autoStandby.hintOn"))).toBeInTheDocument();
    expect(screen.getByText(t("speakerSettings.level.bass.label"))).toBeInTheDocument();
    expect(screen.getByText(t("speakerSettings.bluetooth.clearHint"))).toBeInTheDocument();
    expect(screen.queryByText(t("speakerSettings.level.treble.label"))).toBeNull();
    expect(screen.queryByText(t("speakerSettings.audioMode.label"))).toBeNull();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(t("speakerSettings.title"));
    expect(screen.getByText("Küche · SoundTouch 30")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: t("deviceMenu.back", { name: "Küche" }) })
    ).toHaveAttribute("href", "/?device=AABB");
  });

  it("a speaker without anything extra shows only its name", async () => {
    vi.mocked(api.getSpeakerSettings).mockResolvedValue(settings({}));
    renderPage();
    expect(await screen.findByText(t("speakerSettings.name.label"))).toBeInTheDocument();
    expect(screen.queryByText(t("speakerSettings.language.label"))).toBeNull();
    expect(screen.queryByText(t("speakerSettings.group.clock"))).toBeNull();
    expect(screen.queryByText(t("speakerSettings.group.sound"))).toBeNull();
    expect(screen.queryByText(t("speakerSettings.group.bluetooth"))).toBeNull();
  });

  it("a soundbar shows its tone, level and audio mode controls", async () => {
    const range = { minimum: -100, maximum: 100, step: 25, default: null };
    vi.mocked(api.getSpeakerSettings).mockResolvedValue(
      settings({
        tone_bass: range,
        treble: range,
        center_level: range,
        surround_level: range,
        audio_modes: ["AUDIO_MODE_NORMAL", "AUDIO_MODE_DIALOG"],
      })
    );
    vi.mocked(api.setAudioMode).mockResolvedValue(
      settings(
        { tone_bass: range, audio_modes: ["AUDIO_MODE_NORMAL", "AUDIO_MODE_DIALOG"] },
        { audio_mode: "AUDIO_MODE_DIALOG" }
      )
    );
    renderPage();
    expect(await screen.findByText(t("speakerSettings.level.treble.label"))).toBeInTheDocument();
    expect(screen.getByText(t("speakerSettings.level.center_level.label"))).toBeInTheDocument();
    const dialog = screen.getByRole("button", { name: t("speakerSettings.audioMode.dialog") });
    expect(dialog).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(dialog);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: t("speakerSettings.audioMode.dialog") })
      ).toHaveAttribute("aria-pressed", "true")
    );
    expect(api.setAudioMode).toHaveBeenCalledWith("AABB", "AUDIO_MODE_DIALOG");
  });

  it("writes any language and shows the read-back value", async () => {
    vi.mocked(api.getSpeakerSettings).mockResolvedValue(ST30);
    vi.mocked(api.setSpeakerLanguage).mockResolvedValue({
      ...ST30,
      values: { ...ST30.values, language: 22 },
    });
    renderPage();
    const select = (await screen.findByRole("combobox", {
      name: t("speakerSettings.language.label"),
    })) as HTMLSelectElement;
    expect(select.value).toBe("2");
    fireEvent.change(select, { target: { value: "22" } });
    await waitFor(() => expect(select.value).toBe("22"));
    expect(api.setSpeakerLanguage).toHaveBeenCalledWith("AABB", 22);
    expect(await screen.findByText(t("speakerSettings.saved"))).toBeInTheDocument();
  });

  it("a failed switch returns to the speaker's value, says why and offers a retry", async () => {
    vi.mocked(api.getSpeakerSettings).mockResolvedValue(ST30);
    vi.mocked(api.setAutoStandby).mockRejectedValueOnce(
      new ApiError("not applied", { status: 502 })
    );
    vi.mocked(api.setAutoStandby).mockResolvedValueOnce({
      ...ST30,
      values: { ...ST30.values, auto_standby: false },
    });
    renderPage();
    const toggle = await screen.findByRole("switch", {
      name: t("speakerSettings.autoStandby.label"),
    });
    fireEvent.click(toggle);
    expect(await screen.findByText(t("speakerSettings.error.notApplied"))).toBeInTheDocument();
    expect(toggle).toHaveAttribute("aria-checked", "true");
    fireEvent.click(
      within(row(t("speakerSettings.autoStandby.label"))).getByRole("button", {
        name: t("common.retry"),
      })
    );
    await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "false"));
    expect(api.setAutoStandby).toHaveBeenLastCalledWith("AABB", false);
    expect(screen.getByText(t("speakerSettings.autoStandby.hintOff"))).toBeInTheDocument();
  });

  it("steps the bass within the speaker's range", async () => {
    vi.mocked(api.getSpeakerSettings).mockResolvedValue(
      settings({ bass: { minimum: -9, maximum: 0, step: 1, default: 0 } }, { bass: 0 })
    );
    vi.mocked(api.setSpeakerLevel).mockResolvedValue(
      settings({ bass: { minimum: -9, maximum: 0, step: 1, default: 0 } }, { bass: -1 })
    );
    renderPage();
    const label = t("speakerSettings.level.bass.label");
    const up = await screen.findByRole("button", {
      name: t("speakerSettings.increase", { label }),
    });
    expect(up).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: t("speakerSettings.decrease", { label }) }));
    await waitFor(() => expect(within(row(label)).getByText("−1")).toBeInTheDocument());
    expect(api.setSpeakerLevel).toHaveBeenCalledWith("AABB", "bass", -1);
  });

  it("clock: switch, format and sync to OCT time", async () => {
    vi.mocked(api.getSpeakerSettings).mockResolvedValue(ST30);
    vi.mocked(api.setClockDisplay).mockResolvedValue({
      ...ST30,
      values: { ...ST30.values, clock_format: "12" },
    });
    vi.mocked(api.syncClockTime).mockResolvedValue(ST30);
    renderPage();
    fireEvent.click(
      await screen.findByRole("button", { name: t("speakerSettings.clock.format12") })
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: t("speakerSettings.clock.format12") })
      ).toHaveAttribute("aria-pressed", "true")
    );
    expect(api.setClockDisplay).toHaveBeenCalledWith("AABB", { format: "12" });
    fireEvent.click(screen.getByRole("switch", { name: t("speakerSettings.clock.display") }));
    await waitFor(() =>
      expect(api.setClockDisplay).toHaveBeenLastCalledWith("AABB", { enabled: false })
    );
    fireEvent.click(screen.getByRole("button", { name: t("speakerSettings.clock.sync") }));
    await waitFor(() => expect(api.syncClockTime).toHaveBeenCalledWith("AABB"));
  });

  it("clock: sets date and time by hand, read back from the speaker", async () => {
    vi.mocked(api.getSpeakerSettings).mockResolvedValue(ST30);
    vi.mocked(api.setClockTime).mockResolvedValue({
      ...ST30,
      values: { ...ST30.values, clock_time: "2026-12-24T18:30:00" },
    });
    renderPage();
    const date = await screen.findByLabelText(t("speakerSettings.clock.date"));
    // prefilled with the speaker's own clock
    expect(date).toHaveValue("2026-12-20");
    expect(screen.getByLabelText(t("speakerSettings.clock.hour"))).toHaveValue("14");
    expect(screen.getByLabelText(t("speakerSettings.clock.minute"))).toHaveValue("05");
    fireEvent.change(date, { target: { value: "2026-12-24" } });
    fireEvent.change(screen.getByLabelText(t("speakerSettings.clock.hour")), {
      target: { value: "18" },
    });
    fireEvent.change(screen.getByLabelText(t("speakerSettings.clock.minute")), {
      target: { value: "30" },
    });
    fireEvent.click(screen.getByRole("button", { name: t("speakerSettings.clock.set") }));
    await waitFor(() =>
      expect(api.setClockTime).toHaveBeenCalledWith("AABB", "2026-12-24T18:30:00")
    );
    expect(
      await within(row(t("speakerSettings.clock.manual"))).findByRole("status")
    ).toHaveTextContent(t("speakerSettings.saved"));
  });

  it("clock: an empty or out-of-range date is refused inline, nothing is sent", async () => {
    vi.mocked(api.getSpeakerSettings).mockResolvedValue(ST30);
    vi.mocked(api.setClockTime).mockReset();
    renderPage();
    const date = await screen.findByLabelText(t("speakerSettings.clock.date"));
    for (const value of ["", "1999-12-31"]) {
      fireEvent.change(date, { target: { value } });
      fireEvent.click(screen.getByRole("button", { name: t("speakerSettings.clock.set") }));
      expect(await screen.findByText(t("speakerSettings.clock.dateInvalid"))).toBeInTheDocument();
      expect(date).toHaveAttribute("aria-invalid", "true");
    }
    expect(api.setClockTime).not.toHaveBeenCalled();
    fireEvent.change(date, { target: { value: "2026-12-24" } });
    expect(screen.queryByText(t("speakerSettings.clock.dateInvalid"))).toBeNull();
  });

  it("clock: a manual time the speaker did not take shows the error with retry", async () => {
    vi.mocked(api.getSpeakerSettings).mockResolvedValue(ST30);
    vi.mocked(api.setClockTime).mockRejectedValue(new ApiError("not applied", { status: 502 }));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: t("speakerSettings.clock.set") }));
    const manual = row(t("speakerSettings.clock.manual"));
    expect(await within(manual).findByRole("alert")).toHaveTextContent(
      t("speakerSettings.error.notApplied")
    );
    fireEvent.click(within(manual).getByRole("button", { name: t("common.retry") }));
    await waitFor(() => expect(api.setClockTime).toHaveBeenCalledTimes(2));
  });

  it("clock: no manual row when the speaker cannot set its clock", async () => {
    vi.mocked(api.getSpeakerSettings).mockResolvedValue(
      settings({ clock_display: true, clock_time: false })
    );
    renderPage();
    expect(await screen.findByText(t("speakerSettings.clock.display"))).toBeInTheDocument();
    expect(screen.queryByText(t("speakerSettings.clock.manual"))).toBeNull();
  });

  it("clearing the Bluetooth list asks inline first, never in a dialog", async () => {
    vi.mocked(api.getSpeakerSettings).mockResolvedValue(ST30);
    vi.mocked(api.clearBluetoothPaired).mockResolvedValue({});
    vi.mocked(api.enterBluetoothPairing).mockResolvedValue({});
    renderPage();
    fireEvent.click(
      await screen.findByRole("button", { name: t("speakerSettings.bluetooth.clearButton") })
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText(t("speakerSettings.bluetooth.confirmText"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("common.cancel") })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: t("common.cancel") }));
    expect(api.clearBluetoothPaired).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: t("speakerSettings.bluetooth.clearButton") })
    );
    fireEvent.click(
      screen.getByRole("button", { name: t("speakerSettings.bluetooth.confirmButton") })
    );
    expect(await screen.findByText(t("speakerSettings.bluetooth.cleared"))).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: t("speakerSettings.bluetooth.pairButton") })
    );
    expect(await screen.findByText(t("speakerSettings.bluetooth.pairStarted"))).toBeInTheDocument();
  });

  it("renames the speaker with its own save button", async () => {
    vi.mocked(api.getSpeakerSettings).mockResolvedValue(ST30);
    vi.mocked(devicesApi.renameDevice).mockResolvedValue({
      device_id: "AABB",
      name: "Bad",
      previous_name: "Küche",
    } as never);
    renderPage();
    const input = await screen.findByRole("textbox", { name: t("speakerSettings.name.label") });
    const save = screen.getByRole("button", { name: t("speakerSettings.save") });
    expect(save).toBeDisabled();
    fireEvent.change(input, { target: { value: "Bad" } });
    fireEvent.click(save);
    await waitFor(() => expect(devicesApi.renameDevice).toHaveBeenCalledWith("AABB", "Bad"));
  });

  it("an unreachable speaker keeps its rows but locks them and says why", async () => {
    vi.mocked(api.getSpeakerSettings).mockResolvedValue({
      ...ST30,
      reachable: false,
      values: settings({}, {}).values,
    });
    renderPage();
    expect(await screen.findByText(t("speakerSettings.offline.title"))).toBeInTheDocument();
    expect(
      screen.getByRole("switch", { name: t("speakerSettings.autoStandby.label") })
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: t("speakerSettings.bluetooth.clearButton") })
    ).toBeDisabled();
  });

  it("shows the reason when the settings cannot be read, with retry", async () => {
    vi.mocked(api.getSpeakerSettings).mockRejectedValueOnce(new ApiError("down", { status: 503 }));
    vi.mocked(api.getSpeakerSettings).mockResolvedValueOnce(ST30);
    renderPage();
    expect(await screen.findByText(t("speakerSettings.loadUnreachable"))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: t("common.retry") }));
    expect(await screen.findByText(t("speakerSettings.language.label"))).toBeInTheDocument();
  });

  it("checks the support again on request", async () => {
    vi.mocked(api.getSpeakerSettings).mockResolvedValue(ST30);
    vi.mocked(api.refreshSpeakerSettings).mockResolvedValue(settings({}));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: t("speakerSettings.probeAgain") }));
    await waitFor(() => expect(screen.queryByText(t("speakerSettings.language.label"))).toBeNull());
  });
});
