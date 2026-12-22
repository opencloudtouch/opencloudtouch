import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import RadioSearch from "../../src/components/RadioSearch";
import * as api from "../../src/api/dlna";
import type { NowPlayingState } from "../../src/api/devices";
import { DLNA_START_TIMEOUT_MS } from "../../src/hooks/useSettledPresetState";

vi.mock("../../src/api/dlna");

function setup(props: Partial<React.ComponentProps<typeof RadioSearch>> = {}) {
  const onClose = vi.fn();
  const onDlnaSave = vi.fn();
  const view = render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RadioSearch
        isOpen
        onClose={onClose}
        onStationSelect={vi.fn()}
        presetNumber={3}
        deviceId="dev1"
        onDlnaSave={onDlnaSave}
        {...props}
      />
    </QueryClientProvider>
  );
  return { onClose, onDlnaSave, rerender: view.rerender };
}

const dlnaPreset = {
  station_name: "Album",
  dlna: true,
  source_account: "s1/0",
  station_url: "f1",
};

describe("RadioSearch DLNA tab", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    sessionStorage.clear();
    vi.mocked(api.getNativeServers).mockResolvedValue({
      servers: [],
      migration_failed: false,
      migration_reason: null,
    });
  });

  it("offers the DLNA tab and hides the search field in it", async () => {
    setup();
    expect(screen.getByRole("searchbox")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "DLNA" }));
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Search by" })).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "DLNA" })).toBeChecked();
    const hint = await screen.findByText(/Choose a folder or song for preset 3/);
    // The pane scrolls inside the dialog like the other modes.
    const region = screen.getByRole("region", { name: "DLNA" });
    expect(region).toHaveClass("rs-scroll");
    expect(region).toContainElement(hint);
    // The hint is for screen readers only: it describes the dialog.
    expect(hint).toHaveClass("visually-hidden");
    expect(hint.closest("dialog")).toHaveAttribute("aria-describedby", hint.id);
  });

  it("shows the folder navigation in the dialog head, not in the list", async () => {
    vi.mocked(api.getNativeServers).mockResolvedValue({
      servers: [{ server_id: "s1", name: "Nas", state: "ready", discovered: true, host: null }],
      migration_failed: false,
      migration_reason: null,
    });
    vi.mocked(api.browseDlna).mockResolvedValue({
      server_id: "s1",
      object_id: "0",
      items: [{ id: "t1", parent_id: "0", title: "Song", is_container: false }],
      starting_index: 0,
      number_returned: 1,
      total_matches: null,
      next_index: 1,
      has_more: false,
    });
    setup();
    await userEvent.click(screen.getByRole("radio", { name: "DLNA" }));
    await userEvent.click(await screen.findByRole("button", { name: "Open Nas" }));
    const nav = await screen.findByRole("navigation", { name: "Folder path" });
    expect(nav).toHaveClass("rs-nav");
    expect(nav.closest(".rs-bar")).not.toBeNull();
    expect(screen.getByRole("region", { name: "DLNA" })).not.toContainElement(nav);
    await userEvent.click(within(nav).getByRole("button", { name: "All media servers" }));
    expect(await screen.findByRole("button", { name: "Open Nas" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Folder path" })).not.toBeInTheDocument();
  });

  it("loads the quick media server list as soon as the dialog opens", async () => {
    setup();
    await waitFor(() =>
      expect(api.getNativeServers).toHaveBeenCalledWith("dev1", expect.anything(), false)
    );
    expect(api.getNativeServers).toHaveBeenCalledTimes(1);
  });

  it("does not load media servers while the dialog is closed", () => {
    setup({ isOpen: false });
    expect(api.getNativeServers).not.toHaveBeenCalled();
  });

  it("has no DLNA tab without a device", () => {
    setup({ deviceId: undefined });
    expect(screen.queryByRole("button", { name: "DLNA" })).not.toBeInTheDocument();
  });

  it("opens an existing DLNA preset in the DLNA tab", async () => {
    vi.mocked(api.getDlnaObjectPath).mockRejectedValue(new Error("offline"));
    setup({ existingPreset: dlnaPreset });
    expect(screen.getByRole("radio", { name: "DLNA" })).toBeChecked();
    expect(await screen.findByText(/Choose a folder or song for preset 3/)).toBeInTheDocument();
  });

  it("does not resolve the saved folder again when the preset list refreshes", async () => {
    vi.mocked(api.getDlnaObjectPath).mockRejectedValue(new Error("offline"));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const dialog = (preset: typeof dlnaPreset) => (
      <QueryClientProvider client={client}>
        <RadioSearch
          isOpen
          onStationSelect={vi.fn()}
          presetNumber={3}
          deviceId="dev1"
          existingPreset={preset}
        />
      </QueryClientProvider>
    );
    const { rerender } = render(dialog(dlnaPreset));
    await screen.findByText(/Choose a folder or song for preset 3/);
    await waitFor(() => expect(api.getDlnaObjectPath).toHaveBeenCalledTimes(1));
    // A refetch hands in a new object for the same preset
    rerender(dialog({ ...dlnaPreset }));
    await new Promise((r) => setTimeout(r, 50));
    expect(api.getDlnaObjectPath).toHaveBeenCalledTimes(1);
  });

  it("search filters are not restored", async () => {
    vi.mocked(api.getDlnaObjectPath).mockRejectedValue(new Error("offline"));
    setup({ existingPreset: dlnaPreset });
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    // Switching to a provider shows a fresh, empty search (no restored query or type).
    await userEvent.click(screen.getByRole("radio", { name: "Radio-Browser" }));
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Name" })).toHaveAttribute("aria-pressed", "true");
  });

  it("cancel changes nothing", async () => {
    const { onClose, onDlnaSave } = setup();
    await userEvent.click(screen.getByRole("radio", { name: "DLNA" }));
    await userEvent.click(screen.getAllByRole("button", { name: /close/i })[0]!);
    expect(onClose).toHaveBeenCalled();
    expect(api.saveDlnaPreset).not.toHaveBeenCalled();
    expect(onDlnaSave).not.toHaveBeenCalled();
  });

  it("a DLNA save notifies the page and closes the dialog", async () => {
    vi.mocked(api.getNativeServers).mockResolvedValue({
      servers: [{ server_id: "s1", name: "Nas", state: "ready", discovered: true, host: null }],
      migration_failed: false,
      migration_reason: null,
    });
    vi.mocked(api.browseDlna).mockResolvedValue({
      server_id: "s1",
      object_id: "0",
      items: [{ id: "t1", parent_id: "0", title: "Song", is_container: false }],
      starting_index: 0,
      number_returned: 1,
      total_matches: null,
      next_index: 1,
      has_more: false,
    });
    const { onClose, onDlnaSave } = setup();
    await userEvent.click(screen.getByRole("radio", { name: "DLNA" }));
    await userEvent.click(await screen.findByRole("button", { name: "Open Nas" }));
    await userEvent.click(
      await screen.findByRole("button", { name: "Save \u201cSong\u201d to preset 3" })
    );
    expect(onDlnaSave).toHaveBeenCalledWith(expect.objectContaining({ object_id: "t1", index: 0 }));
    expect(onClose).toHaveBeenCalled();
  });
});

describe("RadioSearch play mode with DLNA", () => {
  const nas: api.NativeServer = {
    server_id: "s1",
    name: "Nas",
    state: "ready",
    discovered: true,
    host: null,
  };
  const dlnaItem = (id: string, title: string, is_container: boolean): api.DlnaItem => ({
    id,
    parent_id: "0",
    title,
    is_container,
  });
  const page = (items: api.DlnaItem[], object_id = "0"): api.DlnaBrowsePage => ({
    server_id: "s1",
    object_id,
    items,
    starting_index: 0,
    number_returned: items.length,
    total_matches: null,
    next_index: items.length,
    has_more: false,
  });
  let fetchMock: ReturnType<typeof vi.fn>;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onPlayStarted = vi.fn();
  const onClose = vi.fn();
  const onDlnaSave = vi.fn();
  const view = (nowPlaying: NowPlayingState | null = null, sourceError: unknown = null) => (
    <QueryClientProvider client={client}>
      <RadioSearch
        isOpen
        onStationSelect={vi.fn()}
        deviceId="dev1"
        playOn="Kitchen"
        onClose={onClose}
        onDlnaSave={onDlnaSave}
        nowPlaying={nowPlaying}
        sourceError={sourceError}
        onPlayStarted={onPlayStarted}
      />
    </QueryClientProvider>
  );
  const speaker = (location: string, state = "PLAY_STATE"): NowPlayingState => ({
    source: "STORED_MUSIC",
    state,
    station_name: "Song",
    dlna: true,
    location,
  });
  const playBody = () =>
    JSON.parse(
      String(fetchMock.mock.calls.find(([url]) => String(url).endsWith("/play"))?.[1]?.body)
    );

  beforeEach(() => {
    vi.resetAllMocks();
    sessionStorage.clear();
    client.clear();
    vi.mocked(api.getNativeServers).mockResolvedValue({
      servers: [nas],
      migration_failed: false,
      migration_reason: null,
    });
    vi.mocked(api.browseDlna).mockImplementation(async (_server, objectId) =>
      objectId === "f1"
        ? page([dlnaItem("t2", "Intro", false)], "f1")
        : page([dlnaItem("f1", "Album", true), dlnaItem("t1", "Song", false)])
    );
    fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      return {
        ok: true,
        status: 202,
        json: async () => ({
          device_id: "dev1",
          source: "STORED_MUSIC",
          location: body.is_container ? body.object_id : `${body.object_id} TRACK`,
          name: body.name,
        }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const openNas = async () => {
    await userEvent.click(screen.getByRole("radio", { name: "DLNA" }));
    await userEvent.click(await screen.findByRole("button", { name: "Open Nas" }));
  };

  it("plays a DLNA track; playing only once the speaker reports its location", async () => {
    const { rerender } = render(view());
    await openNas();
    await userEvent.click(await screen.findByRole("button", { name: "Play Song" }));

    await waitFor(() => expect(onPlayStarted).toHaveBeenCalled());
    expect(playBody()).toEqual({
      kind: "dlna",
      server_id: "s1",
      object_id: "t1",
      is_container: false,
      name: "Song",
    });
    // Every play button is locked while the start runs; the started one is busy
    expect(screen.getByRole("button", { name: "Play Song" })).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "Play Album" })).toBeDisabled();

    rerender(view(speaker("t9 TRACK")));
    expect(screen.getByText(/^Starting on Kitchen/)).toBeInTheDocument();
    // A real ST10 reports PLAY_STATE for the new track before its BUFFERING: not playing yet
    rerender(view(speaker("t1 TRACK")));
    expect(screen.getByText(/^Starting on Kitchen/)).toBeInTheDocument();
    rerender(view(speaker("t1 TRACK", "BUFFERING_STATE")));
    expect(screen.queryByText("Playing on Kitchen")).not.toBeInTheDocument();

    rerender(view(speaker("t1 TRACK")));
    expect(await screen.findByText("Playing on Kitchen")).toBeInTheDocument();
    const row = screen.getByRole("button", { name: "Play Song" }).closest("li");
    expect(row).toHaveAttribute("data-play", "now");
    expect(screen.getByRole("button", { name: "Play Album" })).toBeEnabled();
  });

  it.each([1652, 3102, 1604])(
    "names the format limit when the speaker reports decoder error %i",
    async (code) => {
      const { rerender } = render(view());
      await openNas();
      await userEvent.click(await screen.findByRole("button", { name: "Play Song" }));
      await waitFor(() => expect(onPlayStarted).toHaveBeenCalled());

      rerender(view(null, { code }));
      expect(screen.getByRole("alert")).toHaveTextContent("16 bit/48 kHz");
      const row = screen.getByRole("button", { name: "Play Song" }).closest("li");
      expect(row).toHaveAttribute("data-play", "failed");
      expect(row).toHaveTextContent("Failed");
    }
  );

  // Measured on an ST10 (2026-12-21): a folder whose server answer the speaker cannot parse
  // (error 1621, "will not be reported") ends in a bare INVALID_SOURCE: no format is known.
  it("does not blame the format when the speaker names no cause", async () => {
    const { rerender } = render(view());
    await openNas();
    await userEvent.click(await screen.findByRole("button", { name: "Play Song" }));
    await waitFor(() => expect(onPlayStarted).toHaveBeenCalled());

    rerender(view(null, { code: 0 }));
    const alert = screen.getByRole("alert");
    expect(alert).not.toHaveTextContent("16 bit/48 kHz");
    expect(alert).toHaveTextContent("could not load this from the media server");
    const row = screen.getByRole("button", { name: "Play Song" }).closest("li");
    expect(row).toHaveAttribute("data-play", "failed");
  });

  // Measured 2026-12-22: Gerbera 3.3.0 answers the speaker's own read with "&quote;" for a
  // double quote; the speaker gives up (1621, not reported). OCT asks why after the failure.
  it.each([
    ["unreadable_listing", "the speaker cannot read"],
    ["unsupported_flac", "16 bit/48 kHz"],
    ["unknown", "could not load this from the media server"],
  ] as const)("names the cause %s found after the speaker gave up", async (cause, text) => {
    vi.mocked(api.getStartFailure).mockResolvedValue({ cause });
    const { rerender } = render(view());
    await openNas();
    await userEvent.click(await screen.findByRole("button", { name: "Play Song" }));
    await waitFor(() => expect(onPlayStarted).toHaveBeenCalled());

    rerender(view(null, { code: 0 }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(text));
    expect(api.getStartFailure).toHaveBeenCalledWith("s1", "t1", false);
  });

  it("does not ask for a cause when the speaker named the format", async () => {
    const { rerender } = render(view());
    await openNas();
    await userEvent.click(await screen.findByRole("button", { name: "Play Song" }));
    await waitFor(() => expect(onPlayStarted).toHaveBeenCalled());

    rerender(view(null, { code: 1652 }));
    expect(screen.getByRole("alert")).toHaveTextContent("16 bit/48 kHz");
    expect(api.getStartFailure).not.toHaveBeenCalled();
  });

  it("keeps the plain failure when the cause check fails", async () => {
    vi.mocked(api.getStartFailure).mockRejectedValue(new Error("offline"));
    const { rerender } = render(view());
    await openNas();
    await userEvent.click(await screen.findByRole("button", { name: "Play Song" }));
    await waitFor(() => expect(onPlayStarted).toHaveBeenCalled());

    rerender(view(null, { code: 0 }));
    await waitFor(() => expect(api.getStartFailure).toHaveBeenCalled());
    expect(screen.getByRole("alert")).toHaveTextContent(
      "could not load this from the media server"
    );
  });

  it("gives up on a DLNA start after 5 s and checks why", async () => {
    vi.mocked(api.getStartFailure).mockResolvedValue({ cause: "unreadable_listing" });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      render(view());
      await openNas();
      await userEvent.click(await screen.findByRole("button", { name: "Play Song" }));
      await waitFor(() => expect(onPlayStarted).toHaveBeenCalled());

      act(() => {
        vi.advanceTimersByTime(DLNA_START_TIMEOUT_MS - 100);
      });
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(200);
      });
      await waitFor(() =>
        expect(screen.getByRole("alert")).toHaveTextContent("the speaker cannot read")
      );
      expect(api.getStartFailure).toHaveBeenCalledWith("s1", "t1", false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("plays the whole open folder from its entry", async () => {
    vi.mocked(api.getFirstChildAudio).mockResolvedValue({
      first_child_is_audio: true,
      first_child_is_container: false,
    });
    render(view());
    await openNas();
    await userEvent.click(await screen.findByRole("button", { name: "Open folder Album" }));
    const entry = await screen.findByRole("button", { name: "Play the whole folder Album" });
    expect(entry).toHaveTextContent("Play folder");
    await userEvent.click(entry);

    await waitFor(() => expect(onPlayStarted).toHaveBeenCalled());
    expect(playBody()).toEqual({
      kind: "dlna",
      server_id: "s1",
      object_id: "f1",
      is_container: true,
      name: "Album",
    });
  });

  const slot = (n: number) =>
    within(screen.getByRole("dialog", { name: "Choose a preset" })).getByRole("button", {
      name: new RegExp(`^Preset ${n},`),
    });

  it("saves a DLNA track as a preset in the chosen slot without playing it", async () => {
    render(view());
    await openNas();
    await userEvent.click(
      await screen.findByRole("button", { name: "Save \u201cSong\u201d as preset" })
    );
    await userEvent.click(slot(4));

    expect(onDlnaSave).toHaveBeenCalledWith({
      device_id: "dev1",
      preset_number: 4,
      server_id: "s1",
      parent_id: "0",
      object_id: "t1",
      index: 1,
    });
    expect(onClose).toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("checks the open folder before it is saved as a preset, worded for saving", async () => {
    vi.mocked(api.getFirstChildAudio).mockResolvedValue({
      first_child_is_audio: false,
      first_child_is_container: true,
    });
    render(view());
    await openNas();
    await userEvent.click(await screen.findByRole("button", { name: "Open folder Album" }));
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Save the whole folder \u201cAlbum\u201d as preset",
      })
    );
    await userEvent.click(await screen.findByRole("button", { name: "Save anyway" }));
    await userEvent.click(slot(1));

    expect(onDlnaSave).toHaveBeenCalledWith(
      expect.objectContaining({ preset_number: 1, object_id: "f1", parent_id: "0", confirm: true })
    );
  });
});
