import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import RadioSearch from "../../src/components/RadioSearch";
import type { NowPlayingState } from "../../src/api/devices";
import { START_TIMEOUT_MS } from "../../src/hooks/useSettledPresetState";
import { i18next } from "../../src/i18n";

const DEVICE = "AABBCC123456";
const STREAM = "https://radio.example/live.mp3";
const SWR3 = {
  uuid: "s24896",
  name: "SWR3",
  country: "Germany",
  url: "https://swr3.example/live.mp3",
  favicon: "https://swr3.example/logo.png",
  homepage: null,
  provider: "radiobrowser",
  bitrate: null,
};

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
    fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith(`/api/devices/${DEVICE}/play`)) return playAnswer();
      const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response;
      if (url.includes("/api/radio/search")) {
        const tunein = url.includes("provider=tunein");
        return ok({ stations: [{ ...SWR3, url: tunein ? "" : SWR3.url }], has_more: false });
      }
      if (url.includes("/api/radio/station/")) return ok({ ...SWR3, tags: [], codec: null });
      if (url.includes("/bmx/tunein/v1/playback/station/s24896")) {
        return ok({ audio: { streamUrl: "https://tunein.example/swr3.aac" } });
      }
      return ok({ stations: [] });
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const onPlayStarted = vi.fn();
  // The play mode loads the media server list for its DLNA tab.
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = (nowPlaying: NowPlayingState | null = null, sourceError: unknown = null) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <RadioSearch
          isOpen
          onClose={onClose}
          onStationSelect={onStationSelect}
          deviceId={DEVICE}
          playOn="Living Room"
          nowPlaying={nowPlaying}
          sourceError={sourceError}
          onPlayStarted={onPlayStarted}
          presets={{ 1: { station_name: "SWR1" } }}
        />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const renderPlay = () => render(view());
  const playingReport = (station_name: string): NowPlayingState => ({
    source: "LOCAL_INTERNET_RADIO",
    state: "PLAY_STATE",
    station_name,
  });
  const starting = () => i18next.t("browse.starting", { device: "Living Room" });
  const buffering = () => i18next.t("browse.buffering", { device: "Living Room" });
  const playingOn = () => i18next.t("browse.nowPlayingOn", { device: "Living Room" });

  const urlInput = () =>
    screen.getByRole("textbox", { name: i18next.t("presets.manualStreamMode") });
  const playButton = () => screen.getByRole("button", { name: i18next.t("browse.play") });
  const toStreamUrl = () =>
    fireEvent.click(screen.getByRole("radio", { name: i18next.t("presets.sourceStream") }));
  const playBody = () =>
    JSON.parse(
      String(fetchMock.mock.calls.find(([url]) => String(url).endsWith("/play"))?.[1]?.body)
    );
  const search = async (provider: string) => {
    fireEvent.click(screen.getByRole("radio", { name: provider }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "SWR" } });
    return screen.findByRole(
      "button",
      { name: i18next.t("browse.playLabel", { title: "SWR3" }) },
      { timeout: 1500 }
    );
  };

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
    expect(
      screen.queryByRole("textbox", { name: i18next.t("presets.manualFaviconLabel") })
    ).toBeNull();
  });

  it("enables Play only for an http(s) stream URL", () => {
    renderPlay();
    toStreamUrl();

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

    toStreamUrl();
    fireEvent.change(urlInput(), { target: { value: STREAM } });
    fireEvent.click(playButton());

    expect(
      await screen.findByText(i18next.t("browse.starting", { device: "Living Room" }))
    ).toBeInTheDocument();
    // Locked but focusable: the focus stays on the pressed button
    expect(playButton()).toHaveAttribute("aria-disabled", "true");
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
    toStreamUrl();
    fireEvent.change(urlInput(), { target: { value: STREAM } });
    fireEvent.click(playButton());
    await waitFor(() => expect(onPlayStarted).toHaveBeenCalled());

    // Accepted (202) is not audible: the dock still says starting
    expect(screen.getByText(starting())).toBeInTheDocument();
    rerender(view(playingReport("Some other station")));
    expect(screen.getByText(starting())).toBeInTheDocument();
    rerender(view({ ...playingReport("radio.example"), state: "BUFFERING_STATE" }));
    expect(screen.getByText(buffering())).toBeInTheDocument();

    rerender(view(playingReport("radio.example")));
    expect(screen.getByText(playingOn())).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("radio.example");
  });

  it("keeps starting while the speaker still plays an old item of the same name", async () => {
    const { rerender } = render(view(playingReport("radio.example")));
    toStreamUrl();
    fireEvent.change(urlInput(), { target: { value: STREAM } });
    fireEvent.click(playButton());
    await waitFor(() => expect(onPlayStarted).toHaveBeenCalled());

    rerender(view(playingReport("radio.example")));
    expect(screen.getByText(starting())).toBeInTheDocument();
    rerender(view({ ...playingReport("radio.example"), state: "BUFFERING_STATE" }));
    expect(screen.getByText(buffering())).toBeInTheDocument();
    rerender(view(playingReport("radio.example")));
    expect(screen.getByText(playingOn())).toBeInTheDocument();
  });

  it("shows the failure when the speaker reports a source error during the start", async () => {
    const earlier = { code: 1005 };
    const { rerender } = render(view(null, earlier));
    toStreamUrl();
    fireEvent.change(urlInput(), { target: { value: STREAM } });
    fireEvent.click(playButton());
    await waitFor(() => expect(onPlayStarted).toHaveBeenCalled());
    // An error shown before the click does not end the start
    expect(screen.getByText(starting())).toBeInTheDocument();

    rerender(view(null, { code: 0 }));
    expect(screen.getByRole("alert")).toHaveTextContent(i18next.t("browse.failedTitle"));
    expect(playButton()).toBeEnabled();
  });

  it("says the speaker must be set up first when its source error says so", async () => {
    const { rerender } = render(view());
    toStreamUrl();
    fireEvent.change(urlInput(), { target: { value: STREAM } });
    fireEvent.click(playButton());
    await waitFor(() => expect(onPlayStarted).toHaveBeenCalled());

    rerender(view(null, { code: 0, notSetUp: true }));
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(i18next.t("browse.failedText"));
    expect(alert).toHaveTextContent(i18next.t("browse.notSetUp"));
    expect(within(alert).getByRole("button", { name: /retry|erneut/i })).toBeInTheDocument();
  });

  it("keeps the plain failure for a source error of a speaker that is set up", async () => {
    const { rerender } = render(view());
    toStreamUrl();
    fireEvent.change(urlInput(), { target: { value: STREAM } });
    fireEvent.click(playButton());
    await waitFor(() => expect(onPlayStarted).toHaveBeenCalled());

    rerender(view(null, { code: 0 }));
    expect(screen.getByRole("alert")).not.toHaveTextContent(i18next.t("browse.notSetUp"));
  });

  it("shows the failure when the speaker never plays the item", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderPlay();
      toStreamUrl();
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

    toStreamUrl();
    fireEvent.change(urlInput(), { target: { value: STREAM } });
    fireEvent.click(playButton());

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(i18next.t("browse.failedTitle"));
    expect(alert).toHaveTextContent(i18next.t("errors.api.play_failed"));
    await waitFor(() => expect(playButton()).toBeEnabled());
  });

  it("says the speaker must be set up first when it refuses the stream for that reason", async () => {
    const body = { detail: "x", code: "speaker_not_set_up" };
    playAnswer = async () =>
      ({
        ok: false,
        status: 502,
        text: async () => JSON.stringify(body),
        json: async () => body,
      }) as unknown as Response;
    renderPlay();

    toStreamUrl();
    fireEvent.change(urlInput(), { target: { value: STREAM } });
    fireEvent.click(playButton());

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(i18next.t("browse.failedTitle"));
    expect(alert.textContent?.split(i18next.t("browse.notSetUp"))).toHaveLength(2); // said once
  });

  it("offers the station providers, the stream URL and DLNA", () => {
    renderPlay();

    expect(screen.getByRole("radio", { name: "TuneIn" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Radio-Browser" })).toBeInTheDocument();
    expect(
      screen.getByRole("radio", { name: i18next.t("presets.sourceStream") })
    ).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: i18next.t("dlna.pane.tab") })).toBeInTheDocument();
  });

  it("plays a RadioBrowser row at once with its stream URL and logo", async () => {
    renderPlay();

    fireEvent.click(await search("Radio-Browser"));

    await waitFor(() => expect(onPlayStarted).toHaveBeenCalled());
    expect(playBody()).toEqual({
      kind: "radio",
      name: "SWR3",
      stream_url: SWR3.url,
      logo_url: SWR3.favicon,
    });
    expect(onStationSelect).not.toHaveBeenCalled();
  });

  it("locks the row play buttons during a start and marks the row the speaker plays", async () => {
    const accepted = playAnswer;
    playAnswer = async () => ({ ...(await accepted()), json: async () => ({ name: "SWR3" }) });
    const { rerender } = renderPlay();
    const row = await search("Radio-Browser");
    fireEvent.click(row);
    await waitFor(() => expect(onPlayStarted).toHaveBeenCalled());
    // Locked but still focusable: the focus stays on the pressed button
    expect(row).toHaveAttribute("aria-disabled", "true");
    expect(row).toHaveAttribute("aria-busy", "true");

    rerender(view({ ...playingReport("SWR3"), state: "BUFFERING_STATE" }));
    rerender(view(playingReport("SWR3")));
    const item = row.closest(".rs-item");
    expect(item).toHaveAttribute("data-play", "now");
    expect(item).toHaveTextContent(i18next.t("browse.playing"));
    expect(row).toBeEnabled();
  });

  it("marks the failed row, keeps the focus on it and plays it again from the alert", async () => {
    const { rerender } = renderPlay();
    const row = await search("Radio-Browser");
    row.focus();
    fireEvent.click(row);
    await waitFor(() => expect(onPlayStarted).toHaveBeenCalledTimes(1));
    expect(row).toHaveFocus();

    rerender(view(null, { code: 0 }));
    const item = row.closest(".rs-item");
    expect(item).toHaveAttribute("data-play", "failed");
    expect(item).toHaveTextContent(i18next.t("browse.failedBadge"));
    expect(screen.getByRole("alert")).toHaveTextContent(i18next.t("browse.failedText"));
    expect(row).toHaveFocus();

    fireEvent.click(
      within(screen.getByRole("alert")).getByRole("button", { name: i18next.t("common.retry") })
    );
    await waitFor(() => expect(onPlayStarted).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/play"))).toHaveLength(2);
    expect(row).toHaveFocus();
    expect(row).toHaveAttribute("aria-busy", "true");
  });

  it("resolves the stream URL of a TuneIn row before it plays", async () => {
    renderPlay();

    fireEvent.click(await search("TuneIn"));

    await waitFor(() => expect(onPlayStarted).toHaveBeenCalled());
    expect(playBody()).toMatchObject({
      name: "SWR3",
      stream_url: "https://tunein.example/swr3.aac",
    });
  });

  it("opens the detail view from the row name, which plays too", async () => {
    renderPlay();
    await search("Radio-Browser");

    fireEvent.click(screen.getByText("SWR3"));
    fireEvent.click(await screen.findByRole("button", { name: i18next.t("browse.play") }));

    await waitFor(() => expect(onPlayStarted).toHaveBeenCalled());
    expect(playBody()).toMatchObject({ name: "SWR3", stream_url: SWR3.url });
    expect(screen.getByRole("status")).toHaveTextContent(starting());
    expect(onStationSelect).not.toHaveBeenCalled();
  });

  it("locks the play button of the detail view while the start runs", async () => {
    renderPlay();
    await search("Radio-Browser");
    fireEvent.click(screen.getByText("SWR3"));
    const play = await screen.findByRole("button", { name: i18next.t("browse.play") });

    fireEvent.click(play);
    await waitFor(() => expect(onPlayStarted).toHaveBeenCalled());
    expect(play).toHaveAttribute("aria-disabled", "true");
    expect(play).toHaveAttribute("aria-busy", "true");
    fireEvent.click(play);
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/play"))).toHaveLength(1);
  });

  const sheet = () => screen.getByRole("dialog", { name: i18next.t("browse.pickSlot") });
  const slot = (n: number) =>
    within(sheet()).getByRole("button", { name: new RegExp(`^Preset ${n},`) });

  it("saves a row as a preset in the chosen slot; an occupied slot says it is replaced", async () => {
    renderPlay();
    await search("Radio-Browser");
    fireEvent.click(
      screen.getByRole("button", { name: i18next.t("browse.saveLabel", { title: "SWR3" }) })
    );

    expect(within(sheet()).getByText("SWR3")).toBeInTheDocument();
    expect(within(sheet()).getAllByRole("button", { name: /^Preset [1-6],/ })).toHaveLength(6);
    expect(slot(1)).toHaveTextContent("SWR1");
    expect(slot(1)).toHaveTextContent(i18next.t("browse.slotOverwrite"));
    expect(slot(2)).toHaveTextContent(i18next.t("browse.slotEmpty"));
    // a long preset name is cut off: its tooltip holds the whole name (T129)
    expect(within(slot(1)).getByText("SWR1")).toHaveAttribute("title", "SWR1");
    fireEvent.click(slot(2));

    await waitFor(() =>
      expect(onStationSelect).toHaveBeenCalledWith(
        expect.objectContaining({ stationuuid: SWR3.uuid, name: "SWR3", url: SWR3.url }),
        "radiobrowser",
        2
      )
    );
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith("/play"))).toBe(false);
  });

  it("closes the slot picker without saving on cancel", async () => {
    renderPlay();
    await search("Radio-Browser");
    const save = screen.getByRole("button", {
      name: i18next.t("browse.saveLabel", { title: "SWR3" }),
    });
    // One short label for every save button; the accessible name carries the station
    expect(save).toHaveTextContent(i18next.t("browse.save"));
    expect(save).toHaveClass("btn-secondary");
    fireEvent.click(save);
    fireEvent.click(within(sheet()).getByRole("button", { name: i18next.t("common.cancel") }));

    expect(screen.queryByRole("dialog", { name: i18next.t("browse.pickSlot") })).toBeNull();
    expect(onStationSelect).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("saves a stream URL as a preset only once it has a name", async () => {
    renderPlay();
    toStreamUrl();
    fireEvent.change(urlInput(), { target: { value: STREAM } });
    expect(screen.getByRole("button", { name: i18next.t("browse.save") })).toBeDisabled();
    fireEvent.change(
      screen.getByRole("textbox", { name: i18next.t("presets.manualStationNameLabel") }),
      { target: { value: "My Radio" } }
    );
    fireEvent.click(
      screen.getByRole("button", { name: i18next.t("browse.saveLabel", { title: "My Radio" }) })
    );
    fireEvent.click(slot(3));

    await waitFor(() =>
      expect(onStationSelect).toHaveBeenCalledWith(
        expect.objectContaining({
          stationuuid: expect.stringMatching(/^manual-/),
          name: "My Radio",
          url: STREAM,
        }),
        "stream",
        3
      )
    );
  });
});
