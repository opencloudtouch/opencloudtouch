import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import RadioSearch from "../../src/components/RadioSearch";
import type { NowPlayingState } from "../../src/api/devices";
import { START_TIMEOUT_MS } from "../../src/hooks/useSettledPresetState";
import { i18next } from "../../src/i18n";

const DEVICE = "AABBCC123456";
const STREAM = "https://radio.example/live.mp3";

describe("RadioSearch play mode (play now without a preset)", () => {
  const onStationSelect = vi.fn();
  const onClose = vi.fn();
  let playAnswer: () => Promise<Response>;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    onStationSelect.mockClear();
    onClose.mockClear();
    onPlayStarted.mockClear();
    playAnswer = async () =>
      ({
        ok: true,
        status: 202,
        json: async () => ({
          device_id: DEVICE,
          source: "LOCAL_INTERNET_RADIO",
          location: "x",
          name: "radio.example",
        }),
      }) as Response;
    fetchMock = vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith(`/api/devices/${DEVICE}/play`)
        ? playAnswer()
        : ({ ok: true, status: 200, json: async () => ({ stations: [] }) } as Response)
    );
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const onPlayStarted = vi.fn();
  const view = (nowPlaying: NowPlayingState | null = null, sourceError: unknown = null) => (
    <RadioSearch
      isOpen
      onClose={onClose}
      onStationSelect={onStationSelect}
      deviceId={DEVICE}
      playOn="Living Room"
      nowPlaying={nowPlaying}
      sourceError={sourceError}
      onPlayStarted={onPlayStarted}
    />
  );
  const renderPlay = () => render(view());
  const playingReport = (station_name: string): NowPlayingState => ({
    source: "LOCAL_INTERNET_RADIO",
    state: "PLAY_STATE",
    station_name,
  });
  const starting = () => i18next.t("browse.starting", { device: "Living Room" });
  const playingOn = () => i18next.t("browse.nowPlayingOn", { device: "Living Room" });

  const urlInput = () =>
    screen.getByRole("textbox", { name: i18next.t("presets.manualStreamUrlPlaceholder") });
  const playButton = () => screen.getByRole("button", { name: i18next.t("browse.play") });

  it("names the speaker and says that no preset changes", () => {
    renderPlay();

    expect(
      screen.getByRole("heading", {
        name: i18next.t("presets.browseTitle", { device: "Living Room" }),
      })
    ).toBeInTheDocument();
    expect(screen.getByText(i18next.t("presets.browseSub"))).toBeInTheDocument();
    expect(screen.getByText(i18next.t("browse.idleHint"))).toBeInTheDocument();
    // No preset fields: the station name and the save button belong to the preset mode
    expect(screen.queryByText(i18next.t("presets.manualUseStation"))).not.toBeInTheDocument();
  });

  it("enables Play only for an http(s) stream URL", () => {
    renderPlay();

    expect(playButton()).toBeDisabled();
    fireEvent.change(urlInput(), { target: { value: "ftp://radio.example/x" } });
    expect(playButton()).toBeDisabled();
    fireEvent.change(urlInput(), { target: { value: STREAM } });
    expect(playButton()).toBeEnabled();
  });

  it("plays the stream on the speaker without saving a preset and keeps the dialog open", async () => {
    let answer: (r: Response) => void = () => {};
    playAnswer = () => new Promise((resolve) => (answer = resolve));
    renderPlay();

    fireEvent.change(urlInput(), { target: { value: STREAM } });
    fireEvent.click(playButton());

    expect(
      await screen.findByText(i18next.t("browse.starting", { device: "Living Room" }))
    ).toBeInTheDocument();
    expect(playButton()).toBeDisabled();
    const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/play"));
    expect(call?.[1]?.method).toBe("POST");
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      kind: "radio",
      name: "radio.example",
      stream_url: STREAM,
    });

    answer({
      ok: true,
      status: 202,
      json: async () => ({ device_id: DEVICE, source: "S", location: "x", name: "radio.example" }),
    } as Response);

    await waitFor(() => expect(onPlayStarted).toHaveBeenCalled());
    expect(onStationSelect).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("shows playing only once the speaker reports PLAY_STATE for the requested item", async () => {
    const { rerender } = renderPlay();
    fireEvent.change(urlInput(), { target: { value: STREAM } });
    fireEvent.click(playButton());
    await waitFor(() => expect(onPlayStarted).toHaveBeenCalled());

    // Accepted (202) is not audible: the dock still says starting
    expect(screen.getByText(starting())).toBeInTheDocument();
    rerender(view(playingReport("Some other station")));
    expect(screen.getByText(starting())).toBeInTheDocument();
    rerender(view({ ...playingReport("radio.example"), state: "BUFFERING_STATE" }));
    expect(screen.getByText(starting())).toBeInTheDocument();

    rerender(view(playingReport("radio.example")));
    expect(screen.getByText(playingOn())).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("radio.example");
  });

  it("shows the failure when the speaker reports a source error during the start", async () => {
    const earlier = { code: 1005 };
    const { rerender } = render(view(null, earlier));
    fireEvent.change(urlInput(), { target: { value: STREAM } });
    fireEvent.click(playButton());
    await waitFor(() => expect(onPlayStarted).toHaveBeenCalled());
    // An error shown before the click does not end the start
    expect(screen.getByText(starting())).toBeInTheDocument();

    rerender(view(null, { code: 0 }));
    expect(screen.getByRole("alert")).toHaveTextContent(i18next.t("browse.failedTitle"));
    expect(playButton()).toBeEnabled();
  });

  it("shows the failure when the speaker never plays the item", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderPlay();
      fireEvent.change(urlInput(), { target: { value: STREAM } });
      fireEvent.click(playButton());
      await waitFor(() => expect(onPlayStarted).toHaveBeenCalled());

      act(() => {
        vi.advanceTimersByTime(START_TIMEOUT_MS);
      });
      expect(screen.getByRole("alert")).toHaveTextContent(i18next.t("browse.failedTitle"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows an alert when the speaker cannot play the stream", async () => {
    playAnswer = async () =>
      ({
        ok: false,
        status: 502,
        text: async () => JSON.stringify({ detail: "x", code: "play_failed" }),
        json: async () => ({ detail: "x", code: "play_failed" }),
      }) as unknown as Response;
    renderPlay();

    fireEvent.change(urlInput(), { target: { value: STREAM } });
    fireEvent.click(playButton());

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(i18next.t("browse.failedTitle"));
    expect(alert).toHaveTextContent(i18next.t("browse.failedText"));
    await waitFor(() => expect(playButton()).toBeEnabled());
  });
});
