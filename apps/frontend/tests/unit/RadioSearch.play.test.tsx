import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import RadioSearch from "../../src/components/RadioSearch";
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

  const renderPlay = () =>
    render(
      <RadioSearch
        isOpen
        onClose={onClose}
        onStationSelect={onStationSelect}
        deviceId={DEVICE}
        playOn="Living Room"
      />
    );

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

    expect(
      await screen.findByText(i18next.t("browse.nowPlayingOn", { device: "Living Room" }))
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("radio.example");
    expect(onStationSelect).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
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
