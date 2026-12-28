/**
 * Findings of the UI audit in the device card, its lists and timers, the speaker settings and the
 * restart page (package W1). The page level is covered in Devices.test.tsx, layout in
 * tests/playwright/uiAudit.W1.spec.ts.
 */
import { readFileSync } from "node:fs";
import { expectReadOnce } from "./helpers/readOnce";
import { resolve } from "node:path";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DeviceGearMenu from "../../src/components/DeviceGearMenu";
import DeviceTimers from "../../src/components/DeviceTimers";
import NowPlaying from "../../src/components/NowPlaying";
import PresetRow, { type PresetRowState } from "../../src/components/PresetRow";
import RecentsSection from "../../src/components/RecentsSection";
import RemoveDevice from "../../src/components/RemoveDevice";
import SourceSwitch from "../../src/components/SourceSwitch";
import SourceErrorAlert from "../../src/components/dlna/SourceErrorAlert";
import TransportKeys, { type TransportKey } from "../../src/components/TransportKeys";
import { START_TIMEOUT_MS, useSettledPresetState } from "../../src/hooks/useSettledPresetState";
import DeviceRestart from "../../src/pages/DeviceRestart";
import SpeakerSettings from "../../src/pages/SpeakerSettings";
import * as devicesApi from "../../src/api/devices";
import type { RecentItem } from "../../src/api/devices";
import * as settingsApi from "../../src/api/speakerSettings";

vi.mock("react-router", async () => await vi.importActual("react-router"));
const toast = vi.hoisted(() => ({ show: vi.fn(), hide: vi.fn() }));
vi.mock("../../src/contexts/ToastContext", () => ({ useToast: () => toast }));
vi.mock("../../src/api/speakerSettings");
const restart = vi.hoisted(() => ({
  end: (_result: "done" | "timeout") => {},
  answers: vi.fn<() => Promise<boolean | null>>(),
}));
vi.mock("../../src/hooks/useRestartWait", () => ({
  speakerAnswers: restart.answers,
  useRestartWait: (_a: boolean, _id: string, onEnd: (r: "done" | "timeout") => void) => {
    restart.end = onEnd;
    return false;
  },
}));

const css = (file: string) =>
  readFileSync(resolve(__dirname, "../../src", file), "utf-8").replace(/\/\*[\s\S]*?\*\//g, "");
const never = () => new Promise<never>(() => {});
const button = (name: string | RegExp) => screen.getByRole("button", { name });

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("transport keys", () => {
  const base = {
    playing: true,
    showModes: true,
    canPrev: true,
    canNext: true,
    inert: null,
    disabled: false,
    shuffle: "SHUFFLE_OFF",
    repeat: "REPEAT_OFF",
  };

  it("the pressed key keeps the focus and sends nothing twice (UA-009)", () => {
    const onKey = vi.fn();
    const at = (busyKey: TransportKey | null) => (
      <TransportKeys {...base} busyKey={busyKey} onKey={onKey} />
    );
    const { rerender } = render(at(null));
    const next = button("Next track");
    next.focus();
    fireEvent.click(next);
    rerender(at("NEXT_TRACK"));
    expect(next).toHaveFocus();
    fireEvent.click(next);
    rerender(at(null));
    expect(next).toHaveFocus();
    expect(onKey).toHaveBeenCalledTimes(1);
  });

  it("radio says why its keys are locked; each key has a tooltip (UA-073, UA-074)", () => {
    render(
      <TransportKeys
        {...base}
        radio
        showModes={false}
        canPrev={false}
        canNext={false}
        busyKey={null}
        onKey={vi.fn()}
      />
    );
    for (const name of ["Previous track", "Next track", "Shuffle", /^Repeat/])
      expect(button(name)).toHaveAccessibleDescription("Radio has no previous or next track.");
    for (const key of screen.getAllByRole("button"))
      expect(key).toHaveAttribute("title", key.getAttribute("aria-label"));
  });
});

describe("preset and recent rows", () => {
  const row = (state: PresetRowState, failReason?: string) => (
    <PresetRow
      number={1}
      preset={{ station_name: "SWR3", station_artist: "Artist" }}
      state={state}
      failReason={failReason}
      onToggle={vi.fn()}
      onChange={vi.fn()}
    />
  );

  it("the description names state and artist (UA-015)", () => {
    const { rerender } = render(row("paused"));
    expect(screen.getByTestId("preset-play-1")).toHaveAccessibleDescription("Artist Paused");
    rerender(row("starting"));
    expect(screen.getByTestId("preset-play-1")).toHaveAccessibleDescription("Artist Starting…");
  });

  it("a failed row shows the reason (UA-059)", () => {
    const { rerender } = render(row("failed", "The speaker is off."));
    expect(screen.getByText("The speaker is off.")).toBeVisible();
    expect(screen.getByTestId("preset-play-1")).toHaveAccessibleDescription(
      "Artist Could not start The speaker is off."
    );
    rerender(row("idle", "The speaker is off."));
    expect(screen.queryByText("The speaker is off.")).toBeNull();
  });

  it("a start that times out is reported, a preset that plays by then is not (UA-075)", () => {
    vi.useFakeTimers();
    const onTimeout = vi.fn();
    const { result, rerender } = renderHook(
      ({ matched, state }: { matched: number | null; state: string }) =>
        useSettledPresetState("A", matched, state, null, onTimeout),
      { initialProps: { matched: null, state: "STOP_STATE" } as never }
    );
    act(() => result.current.start(2));
    act(() => vi.advanceTimersByTime(START_TIMEOUT_MS));
    expect(onTimeout).toHaveBeenCalledExactlyOnceWith(2);
    act(() => result.current.start(2));
    rerender({ matched: 2, state: "PLAY_STATE" });
    act(() => vi.advanceTimersByTime(START_TIMEOUT_MS));
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  const recents = Array.from({ length: 12 }, (_, i) => ({
    id: i,
    name: `Station ${i}`,
    source: "LOCAL_INTERNET_RADIO",
    stream_url: "http://x",
    playable: true,
    played_at: "2026-12-20T10:00:00Z",
  })) as unknown as RecentItem[];
  const list = () =>
    render(
      <RecentsSection
        deviceId="A"
        playingSource="LOCAL_INTERNET_RADIO"
        playingName="Station 0"
        presets={{}}
        onPlay={vi.fn()}
        onSave={vi.fn()}
      />
    );

  it("a recent row describes source and state; Show more moves to the first new row (UA-015, UA-066)", async () => {
    vi.spyOn(devicesApi, "getRecents").mockResolvedValue(recents);
    list();
    expect(await screen.findByRole("button", { name: /Station 0$/ })).toHaveAccessibleDescription(
      /Playing.*Internet radio/
    );
    fireEvent.click(button("Show more"));
    expect(button(/^Play Station 10$/)).toHaveFocus();
  });

  it("recents that could not be read offer Retry, which hands the focus on (UA-066, UA-153)", async () => {
    vi.spyOn(devicesApi, "getRecents").mockRejectedValueOnce(new Error("down"));
    const { container } = list();
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    // the error keeps the focus until the list replaces it
    await waitFor(() => expect(container.querySelector('[data-test="dv-recents"]')).toHaveFocus());
  });
});

describe("now playing", () => {
  it("names other sources and keeps the empty card for none (UA-172)", () => {
    const { rerender } = render(<NowPlaying nowPlaying={{ source: "UPNP" }} />);
    expect(screen.getByText("Other source")).toBeInTheDocument();
    expect(document.querySelector(".np-art img")).toBeNull();
    rerender(<NowPlaying nowPlaying={{ source: "INVALID_SOURCE" }} />);
    expect(screen.getByText("No playback")).toBeInTheDocument();
    rerender(<NowPlaying nowPlaying={{ source: "TUNEIN" }} />);
    expect(screen.getByText("No station")).toBeInTheDocument();
  });

  it("a long title scrolls once out and back, then rests until a tap (UA-016)", async () => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(400);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(200);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly measure: () => void) {}
        observe() {
          queueMicrotask(this.measure); // like the browser: after the first render
        }
        disconnect() {}
      }
    );
    render(<NowPlaying nowPlaying={{ source: "TUNEIN", track: "Track", artist: "Artist" }} />);
    await act(async () => {});
    // jsdom knows no AnimationEvent, so React listens to the prefixed name
    const endOfRun = (el: Element) =>
      fireEvent(el, new Event("webkitAnimationEnd", { bubbles: true }));
    const scrolling = () => document.querySelector(".np-marquee-inner--scrolling");
    expect(scrolling()).toHaveTextContent("Track");
    endOfRun(scrolling()!);
    expect(scrolling()).toHaveTextContent("Artist");
    endOfRun(scrolling()!);
    expect(scrolling()).toBeNull();
    fireEvent.pointerDown(screen.getByText("Track"));
    expect(scrolling()).toHaveTextContent("Track");
    vi.unstubAllGlobals();
    expect(css("components/NowPlaying.css")).not.toMatch(/marquee[^;]*infinite/);
  });
});

describe("card controls", () => {
  it("the tab stop of the source keys follows the arrow keys (UA-169)", () => {
    render(<SourceSwitch current="presets" switching={null} disabled={false} onSelect={vi.fn()} />);
    fireEvent.keyDown(screen.getByTestId("source-presets"), { key: "ArrowRight" });
    const bluetooth = screen.getByTestId("source-bluetooth");
    expect(bluetooth).toHaveFocus();
    expect(bluetooth).toHaveAttribute("tabindex", "0");
    expect(screen.getByTestId("source-presets")).toHaveAttribute("tabindex", "-1");
    act(() => bluetooth.blur());
    expect(screen.getByTestId("source-presets")).toHaveAttribute("tabindex", "0");
  });

  it("a restored speaker needs setup; the menu is described by that sentence (UA-055, UA-168)", () => {
    render(
      <MemoryRouter>
        <DeviceGearMenu deviceId="A" deviceName="Küche" setupStatus="restored" />
      </MemoryRouter>
    );
    fireEvent.click(button("Settings – Setup needed"));
    expect(screen.getByRole("menu")).toHaveAccessibleDescription(
      "The speaker does not use OCT yet."
    );
  });

  it("removing keeps the dialog open and sends one request (UA-048)", async () => {
    let done: () => void = () => {};
    const remove = vi
      .spyOn(devicesApi, "deleteDeviceById")
      .mockReturnValue(new Promise((r) => (done = () => r())));
    const onRemoved = vi.fn();
    render(
      <RemoveDevice
        deviceId="A"
        name="Küche"
        ip="192.0.2.1"
        offline={false}
        onRemoved={onRemoved}
      />
    );
    fireEvent.click(button("Remove device"));
    const confirm = screen.getByTestId("confirm-dialog-confirm");
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveTextContent("Removing …");
    await act(async () => done());
    expect(onRemoved).toHaveBeenCalledWith("A");
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("closing a playback error hands the focus to the card (UA-066, UA-074)", () => {
    const onDismiss = vi.fn();
    const { container } = render(
      <div className="dv-main">
        <SourceErrorAlert code={1604} onDismiss={onDismiss} />
      </div>
    );
    expect(button("Close")).toHaveAttribute("title", "Close");
    fireEvent.click(button("Close"));
    expect(container.querySelector(".dv-main")).toHaveFocus();
    expect(onDismiss).toHaveBeenCalled();
  });
});

describe("timers", () => {
  const server_time = new Date().toISOString();
  const sleep = (minutes: number | null) => ({
    device_id: "A",
    server_time,
    ends_at:
      minutes === null ? null : new Date(Date.parse(server_time) + minutes * 60_000).toISOString(),
    fading: false,
    devices: ["A"],
  });
  const show = () =>
    render(
      <MemoryRouter>
        <DeviceTimers deviceId="A" zoneMember={false} />
      </MemoryRouter>
    );
  beforeEach(() => {
    vi.spyOn(devicesApi, "getSleepTimer").mockResolvedValue(sleep(null));
    vi.spyOn(devicesApi, "getWakeTimer").mockResolvedValue({
      device_id: "A",
      server_time,
      wakes_at: null,
    });
  });

  it("after Start the pill has the focus, shows the progress and gets the name with minutes (UA-065, UA-067, UA-093)", async () => {
    let answer: (timer: devicesApi.SleepTimer) => void = () => {};
    vi.spyOn(devicesApi, "setSleepTimer").mockReturnValue(new Promise((r) => (answer = r)));
    show();
    const pill = screen.getByTestId("tm-sleep");
    fireEvent.click(pill);
    const start = button("Start");
    expect(start).toHaveClass("btn-outline"); // UA-117
    fireEvent.click(start);
    expect(pill).toHaveFocus();
    expect(pill).toHaveTextContent("Setting …");
    expect(pill.querySelectorAll(".spinner-small")).toHaveLength(1);
    await act(async () => answer(sleep(30)));
    expect(pill).toHaveFocus();
    expect(pill).toHaveAccessibleName("Sleep timer, 30 min left");
  });

  it("a timer that was not set says so and offers Retry (UA-059, UA-076)", async () => {
    const set = vi.spyOn(devicesApi, "setSleepTimer").mockRejectedValue(new Error("down"));
    show();
    fireEvent.click(screen.getByTestId("tm-sleep"));
    fireEvent.click(button("Start"));
    await waitFor(() =>
      expect(toast.show).toHaveBeenCalledWith(
        "The timer was not set. Try again.",
        "error",
        expect.objectContaining({ action: expect.objectContaining({ label: "Retry" }) })
      )
    );
    await act(async () => toast.show.mock.calls[0]![2].action.onClick());
    expect(set).toHaveBeenCalledTimes(2);
  });

  it("timers that could not be read say so; Retry reads again (UA-071)", async () => {
    vi.mocked(devicesApi.getSleepTimer).mockRejectedValueOnce(new Error("down"));
    show();
    expect(await screen.findByText("The timers could not be read.")).toBeInTheDocument();
    fireEvent.click(button("Retry"));
    expect(screen.queryByText("The timers could not be read.")).toBeNull();
    expect(screen.getByTestId("timer-pills")).toHaveFocus();
    await waitFor(() => expect(devicesApi.getSleepTimer).toHaveBeenCalledTimes(2));
  });

  it("the wake panel says what will play (UA-174)", () => {
    show();
    fireEvent.click(screen.getByTestId("tm-wake"));
    expect(
      screen.getByText("Continues with the last source at its own volume.")
    ).toBeInTheDocument();
  });
});

describe("speaker settings", () => {
  const settings = (values: Partial<settingsApi.SettingsValues>) =>
    ({
      device_id: "A",
      reachable: true,
      probed_at: "2026-12-20T10:00:00+01:00",
      support: {
        language: true,
        auto_standby: true,
        bass: { minimum: -9, maximum: 9, step: 1, default: 0 },
        audio_modes: [],
        bluetooth: true,
      },
      values: { language: 2, auto_standby: true, bass: 2, ...values },
    }) as unknown as settingsApi.SpeakerSettings;
  const open = async (values: Partial<settingsApi.SettingsValues> = {}) => {
    vi.mocked(settingsApi.getSpeakerSettings).mockResolvedValue(settings(values));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={["/devices/A/settings"]}>
          <Routes>
            <Route
              path="/devices/:deviceId/settings"
              element={<SpeakerSettings devices={[{ device_id: "A", name: "Küche" }]} />}
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
    await screen.findByText("Bass");
  };

  it("a step keeps the focus and the old value, then says the new one once with its label (UA-009, UA-167)", async () => {
    let answer: (s: settingsApi.SpeakerSettings) => void = () => {};
    vi.mocked(settingsApi.setSpeakerLevel).mockReturnValue(new Promise((r) => (answer = r)));
    await open();
    const up = button("Increase Bass");
    up.focus();
    fireEvent.click(up);
    await waitFor(() => expect(up).toHaveAttribute("aria-disabled", "true"));
    expect(up).toHaveFocus();
    expect(screen.getByText("Bass +2")).toBeInTheDocument();
    fireEvent.click(up);
    await act(async () => answer(settings({ bass: 3 })));
    expect(await screen.findByText("Bass +3")).toHaveRole("status");
    expect(up).toHaveFocus();
    expect(settingsApi.setSpeakerLevel).toHaveBeenCalledTimes(1);
    expect((await screen.findByText("Saved")).closest("[aria-hidden='true']")).not.toBeNull();
  });

  it("three quick changes of the language send one write with the last value (UA-068)", async () => {
    vi.mocked(settingsApi.setSpeakerLanguage).mockResolvedValue(settings({ language: 6 }));
    await open();
    const select = screen.getByRole("combobox", { name: "Language" });
    vi.useFakeTimers();
    select.focus();
    for (const value of ["4", "5", "6"]) fireEvent.change(select, { target: { value } });
    expect(settingsApi.setSpeakerLanguage).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(600));
    expect(settingsApi.setSpeakerLanguage).toHaveBeenCalledExactlyOnceWith("A", 6);
    expect(select).toHaveFocus();
    expect(select).toBeEnabled();
    expect(select).toHaveValue("6");
  });

  it("leaving the list writes at once (UA-068)", async () => {
    vi.mocked(settingsApi.setSpeakerLanguage).mockImplementation(never);
    await open();
    const select = screen.getByRole("combobox", { name: "Language" });
    fireEvent.change(select, { target: { value: "4" } });
    fireEvent.blur(select);
    await waitFor(() => expect(settingsApi.setSpeakerLanguage).toHaveBeenCalledWith("A", 4));
    expect(select).toHaveValue("4");
  });

  it("a value that cannot be read is the visible reason of its locked control (UA-073)", async () => {
    await open({ bass: null, auto_standby: null });
    expect(button("Increase Bass")).toHaveAccessibleDescription("Cannot be read");
    const standby = screen.getByRole("switch", { name: "Switch off automatically" });
    expect(standby).toBeDisabled();
    expect(standby).toHaveAccessibleDescription(/\S.* Cannot be read$/);
  });

  it("the inline confirmation returns the focus to its trigger (UA-066)", async () => {
    await open();
    fireEvent.click(button("Clear list"));
    fireEvent.click(button("Cancel"));
    expect(button("Clear list")).toHaveFocus();
  });

  it("pairing is worded as an event, in a region that was there before (UA-045, UA-173)", async () => {
    vi.mocked(settingsApi.enterBluetoothPairing).mockResolvedValue({});
    await open();
    const regions = [...document.querySelectorAll("output.ss-result")];
    fireEvent.click(button("Start pairing"));
    const note = await screen.findByText("Pairing started. Now choose the speaker on your phone.");
    expect(regions).toContain(note.closest("output"));
  });
});

describe("restart page", () => {
  const open = async () => {
    vi.spyOn(devicesApi, "rebootDevice").mockResolvedValue();
    render(
      <MemoryRouter initialEntries={["/devices/A/restart"]}>
        <Routes>
          <Route
            path="/devices/:deviceId/restart"
            element={<DeviceRestart devices={[{ device_id: "A", name: "Küche" }]} />}
          />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByText("This takes about one to two minutes.")).toBeInTheDocument();
    fireEvent.click(button("Restart"));
    await screen.findByText("Restarting …");
  };

  it("each phase takes the focus; the end goes to the way back (UA-019)", async () => {
    await open();
    expect(document.activeElement).toHaveTextContent("Restarting …");
    expectReadOnce();
    expect(screen.getByText("This takes about one to two minutes.")).toBeInTheDocument();
    act(() => restart.end("timeout"));
    // the message is a live region: the focus goes to its button, not to the text (it would be read twice)
    expect(screen.getByText("Result unknown").closest("output")).not.toBeNull();
    expect(button("Check again")).toHaveFocus();
    act(() => restart.end("done"));
    expect(screen.getByText("Back again")).toBeInTheDocument();
    expect(document.activeElement).toHaveClass("btn-primary");
  });

  it("after the timeout the user can check again (UA-072)", async () => {
    await open();
    act(() => restart.end("timeout"));
    restart.answers.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    fireEvent.click(button("Check again"));
    await waitFor(() => expect(button("Check again")).not.toHaveAttribute("aria-busy"));
    expect(screen.getByText("Result unknown")).toBeInTheDocument();
    fireEvent.click(button("Check again"));
    expect(await screen.findByText("Back again")).toBeInTheDocument();
  });
});

describe("styles", () => {
  it("the swipe area allows pinch zoom (UA-006)", () => {
    expect(css("components/DeviceSwiper.css")).toMatch(/touch-action: pan-y pinch-zoom;/);
  });

  it("the chosen timer chip has the tint and the 2 px edge of every chip (UA-112)", () => {
    expect(css("components/TimerPills.css")).toMatch(
      /\.tm-chip\[aria-pressed="true"\] \{\s*background: rgba\(var\(--primary-rgb\), 0\.2\);\s*border-color: var\(--primary-color\);\s*box-shadow: inset 0 0 0 1px var\(--primary-color\);/
    );
  });
});
