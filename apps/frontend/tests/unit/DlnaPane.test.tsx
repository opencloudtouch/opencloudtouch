import { describe, it, expect, vi, beforeEach } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import DlnaPane from "../../src/components/dlna/DlnaPane";
import { ApiError } from "../../src/api/types";
import * as api from "../../src/api/dlna";

vi.mock("../../src/api/dlna");

const item = (id: string, title: string, is_container: boolean): api.DlnaItem => ({
  id,
  parent_id: "0",
  title,
  is_container,
});
const page = (items: api.DlnaItem[]): api.DlnaBrowsePage => ({
  server_id: "s1",
  object_id: "0",
  items,
  starting_index: 0,
  number_returned: items.length,
  total_matches: null,
  next_index: items.length,
  has_more: false,
});
const nas: api.NativeServer = {
  server_id: "s1",
  name: "Nas",
  state: "ready",
  discovered: true,
  host: null,
};
const notFound = (code: string) => new ApiError("nope", { status: 404, code });
const AUDIO_FIRST = { first_child_is_audio: true, first_child_is_container: false };
const FILE_FIRST = { first_child_is_audio: false, first_child_is_container: false };
const FOLDER_FIRST = { first_child_is_audio: false, first_child_is_container: true };
const warning =
  "The first item in this folder is not a song (for example a cover image). The speaker may not be able to play it. Save anyway?";

function setup(
  existingPreset?: React.ComponentProps<typeof DlnaPane>["existingPreset"],
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
) {
  const onSave = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <DlnaPane deviceId="dev1" presetNumber={2} existingPreset={existingPreset} onSave={onSave} />
    </QueryClientProvider>
  );
  return onSave;
}

describe("DlnaPane", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    sessionStorage.clear();
    vi.mocked(api.getNativeServers).mockResolvedValue({
      servers: [nas],
      migration_failed: false,
      migration_reason: null,
    });
    vi.mocked(api.browseDlna).mockResolvedValue(
      page([item("f1", "Album", true), item("t1", "Song", false)])
    );
  });

  async function openAndSelect(title: string) {
    await userEvent.click(await screen.findByRole("button", { name: "Open Nas" }));
    await userEvent.click(await screen.findByRole("button", { name: `Select ${title}` }));
  }

  it("a folder whose check found audio first is handed over with index and confirm", async () => {
    vi.mocked(api.getFirstChildAudio).mockResolvedValue(AUDIO_FIRST);
    const onSave = setup();
    await openAndSelect("Album");
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(api.getFirstChildAudio).toHaveBeenCalledWith("s1", "f1");
    expect(onSave).toHaveBeenCalledWith({
      device_id: "dev1",
      preset_number: 2,
      server_id: "s1",
      parent_id: "0",
      object_id: "f1",
      index: 0,
      confirm: true,
    });
    expect(screen.queryByText(warning)).not.toBeInTheDocument();
    expect(api.saveDlnaPreset).not.toHaveBeenCalled();
  });

  it("a failed audio-first check hands the folder over without confirm", async () => {
    vi.mocked(api.getFirstChildAudio).mockRejectedValue(new Error("timeout"));
    const onSave = setup();
    await openAndSelect("Album");
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0]?.[0]).not.toHaveProperty("confirm");
  });

  it("folder without audio first shows the pre-save warning and saves with confirm", async () => {
    vi.mocked(api.getFirstChildAudio).mockResolvedValue(FILE_FIRST);
    const onSave = setup();
    await openAndSelect("Album");
    expect(await screen.findByRole("alert")).toHaveTextContent(warning);
    expect(onSave).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Save anyway" }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ confirm: true }));
  });

  it("folder with a subfolder first names the subfolder in the warning", async () => {
    vi.mocked(api.getFirstChildAudio).mockResolvedValue(FOLDER_FIRST);
    const onSave = setup();
    await openAndSelect("Album");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The first item in this folder is a subfolder");
    expect(alert).not.toHaveTextContent("cover image");
    await userEvent.click(screen.getByRole("button", { name: "Save anyway" }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ confirm: true }));
  });

  it("choose another folder closes the warning without saving", async () => {
    vi.mocked(api.getFirstChildAudio).mockResolvedValue(FILE_FIRST);
    const onSave = setup();
    await openAndSelect("Album");
    await userEvent.click(await screen.findByRole("button", { name: "Choose something else" }));
    expect(screen.queryByText(warning)).not.toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("track is handed over directly with its position and without confirm or cover", async () => {
    const onSave = setup();
    await openAndSelect("Song");
    expect(onSave).toHaveBeenCalledWith({
      device_id: "dev1",
      preset_number: 2,
      server_id: "s1",
      parent_id: "0",
      object_id: "t1",
      index: 1,
    });
    expect(api.getFirstChildAudio).not.toHaveBeenCalled();
  });

  it("sends the artist of an item that has one", async () => {
    vi.mocked(api.browseDlna).mockResolvedValue(
      page([{ ...item("t1", "Song", false), artist: "Some Artist" }])
    );
    const onSave = setup();
    await openAndSelect("Song");
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ artist: "Some Artist" }));
  });

  it("sends the cover of an item that has one", async () => {
    vi.mocked(api.browseDlna).mockResolvedValue(
      page([{ ...item("t1", "Song", false), album_art_url: "http://nas.example/art.jpg" }])
    );
    const onSave = setup();
    await openAndSelect("Song");
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ index: 0, artwork_url: "http://nas.example/art.jpg" })
    );
  });

  // T31/T43/T49 (SoundTouch 10 + 20): only 8- or 16-bit stereo FLAC up to 48 kHz plays.
  const flac = (format: Partial<api.DlnaItem>, mime = "audio/flac"): api.DlnaItem => ({
    ...item("t1", "Song", false),
    protocol_info: `http-get:*:${mime}:DLNA.ORG_PN=FLAC`,
    ...format,
  });

  it.each([
    ["24 bit/44.1 kHz stereo", { bits_per_sample: 24, sample_frequency: 44100, audio_channels: 2 }],
    ["16 bit mono", { bits_per_sample: 16, audio_channels: 1 }],
    ["24 bit audio/x-flac", { bits_per_sample: 24 }, "audio/x-flac"],
    ["16 bit/96 kHz stereo", { bits_per_sample: 16, sample_frequency: 96000, audio_channels: 2 }],
  ] as const)(
    "unsupported FLAC track (%s) is marked and refused without a save option",
    async (_label, format, mime?: string) => {
      vi.mocked(api.browseDlna).mockResolvedValue(page([flac(format, mime)]));
      const onSave = setup();
      await openAndSelect("Song");
      expect(screen.getByText("Not playable on the speaker")).toBeInTheDocument();
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "The speaker plays FLAC only as 8-bit or 16-bit stereo up to 48 kHz."
      );
      expect(screen.queryByRole("button", { name: "Save anyway" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Choose something else" })).toHaveFocus();
      expect(onSave).not.toHaveBeenCalled();
    }
  );

  it.each([
    ["16 bit/44.1 kHz stereo", { bits_per_sample: 16, sample_frequency: 44100, audio_channels: 2 }],
    ["16 bit/48 kHz stereo", { bits_per_sample: 16, sample_frequency: 48000, audio_channels: 2 }],
    ["without format attributes", {}],
  ] as const)("FLAC track (%s) saves directly", async (_label, format) => {
    vi.mocked(api.browseDlna).mockResolvedValue(page([flac(format)]));
    const onSave = setup();
    await openAndSelect("Song");
    expect(onSave).toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText("Not playable on the speaker")).not.toBeInTheDocument();
  });

  it("editing a dlna preset opens the dlna tab at the parent folder with the row focused", async () => {
    // The API path lists ancestors only: the song's parent p1, then p1's own (empty) ancestry.
    vi.mocked(api.getDlnaObjectPath).mockImplementation(async (_s, objectId) =>
      objectId === "t1"
        ? {
            server_id: "s1",
            server_name: "Nas",
            object_id: "t1",
            title: "Song",
            is_container: false,
            path: [{ object_id: "p1", title: "Parent" }],
          }
        : {
            server_id: "s1",
            server_name: "Nas",
            object_id: "p1",
            title: "Parent",
            is_container: true,
            path: [],
          }
    );
    setup({ dlna: true, source_account: "s1/0", station_url: "t1 TRACK" });
    const select = await screen.findByRole("button", { name: "Select Song" });
    expect(api.getDlnaObjectPath).toHaveBeenCalledWith("s1", "t1", expect.anything());
    expect(api.browseDlna).toHaveBeenCalledWith("s1", "p1", 0, undefined, expect.anything());
    // The start folder is the last breadcrumb (prefill breadcrumb fix).
    expect(await screen.findByText("Parent", { selector: "[aria-current]" })).toHaveAttribute(
      "aria-current",
      "location"
    );
    expect(select).toHaveFocus();
  });

  describe("reopening a saved preset", () => {
    const saved = { dlna: true, source_account: "s1/0", station_url: "t1 TRACK" };
    const songPath: api.DlnaObjectPath = {
      server_id: "s1",
      server_name: "Nas",
      object_id: "t1",
      title: "Song",
      is_container: false,
      path: [{ object_id: "p1", title: "Parent" }],
    };
    const parentPath: api.DlnaObjectPath = {
      server_id: "s1",
      server_name: "Nas",
      object_id: "p1",
      title: "Parent",
      is_container: true,
      path: [],
    };
    const never = <T,>() => new Promise<T>(() => {});

    async function openOnce(client: QueryClient) {
      setup(saved, client);
      expect(await screen.findByRole("button", { name: "Select Song" })).toHaveFocus();
      cleanup();
    }

    beforeEach(() => {
      vi.mocked(api.getDlnaObjectPath).mockImplementation(async (_s, objectId) =>
        objectId === "t1" ? songPath : parentPath
      );
      vi.mocked(api.browseDlna).mockResolvedValue(page([item("t1", "Song", false)]));
    });

    it("shows the saved location from the cache on the first render, without a spinner", async () => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await openOnce(client);
      // The revalidation never answers: nothing may wait for it.
      vi.mocked(api.getDlnaObjectPath).mockImplementation(never);
      vi.mocked(api.browseDlna).mockImplementation(never);
      setup(saved, client);
      // The browser's status region is always mounted; it shows no loading line here.
      expect(document.querySelector(".dlp-loading, .dlb-loading, .spinner-small")).toBeNull();
      expect(screen.getByText("Parent", { selector: "[aria-current]" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Select Song" })).toHaveFocus();
    });

    it("updates the list from the background revalidation without moving the user", async () => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await openOnce(client);
      let answer: (p: api.DlnaBrowsePage) => void = () => {};
      vi.mocked(api.browseDlna).mockClear();
      vi.mocked(api.browseDlna).mockImplementation(() => new Promise((r) => (answer = r)));
      setup(saved, client);
      await waitFor(() => expect(api.browseDlna).toHaveBeenCalled());
      answer(page([item("t1", "Song", false), item("t2", "New song", false)]));
      expect(await screen.findByRole("button", { name: "Select New song" })).toBeInTheDocument();
      expect(screen.getByText("Parent", { selector: "[aria-current]" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Select Song" })).toHaveFocus();
    });

    it("never caches a failed lookup: the next open asks again", async () => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      vi.mocked(api.getDlnaObjectPath).mockRejectedValue(new Error("offline"));
      setup(saved, client);
      expect(await screen.findByRole("button", { name: "Open Nas" })).toBeInTheDocument();
      cleanup();
      vi.mocked(api.getDlnaObjectPath).mockImplementation(never);
      setup(saved, client);
      expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
      expect(api.getDlnaObjectPath).toHaveBeenCalledTimes(2);
    });
  });

  it("a server the first scan missed is restored once the full search finds it", async () => {
    let finish: (value: api.NativeServerList) => void = () => {};
    vi.mocked(api.getNativeServers).mockImplementation(
      () => new Promise((resolve) => (finish = resolve))
    );
    vi.mocked(api.getDlnaObjectPath)
      .mockRejectedValueOnce(notFound("dlna_server_not_found"))
      .mockResolvedValue({
        server_id: "s1",
        server_name: "Nas",
        object_id: "t1",
        title: "Song",
        is_container: false,
        path: [{ object_id: "p1", title: "Parent" }],
      });
    setup({ dlna: true, source_account: "s1/0", station_url: "t1 TRACK" });
    await waitFor(() =>
      expect(api.getNativeServers).toHaveBeenCalledWith("dev1", expect.anything())
    );
    // The pane waits for the full search instead of declaring the server gone.
    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText(/no longer available/)).not.toBeInTheDocument();

    finish({ servers: [nas], migration_failed: false, migration_reason: null });
    expect(await screen.findByRole("button", { name: "Select Song" })).toBeInTheDocument();
    expect(api.browseDlna).toHaveBeenCalledWith("s1", "p1", 0, undefined, expect.anything());
    expect(screen.queryByText(/no longer available/)).not.toBeInTheDocument();
  });

  it("vanished saved object shows calm notice and root", async () => {
    vi.mocked(api.getDlnaObjectPath).mockRejectedValue(notFound("dlna_object_not_found"));
    setup({ dlna: true, source_account: "s1/0", station_url: "gone" });
    expect(await screen.findByText(/no longer exists on the server/)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Select Album" })).toBeInTheDocument();
    expect(api.browseDlna).toHaveBeenCalledWith("s1", "0", 0, undefined, expect.anything());
  });

  it("vanished server shows the server list", async () => {
    vi.mocked(api.getDlnaObjectPath).mockRejectedValue(notFound("dlna_server_not_found"));
    setup({ dlna: true, source_account: "s1/0", station_url: "f1" });
    expect(await screen.findByText(/no longer available/)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Open Nas" })).toBeInTheDocument();
  });

  it("vanished object on a server the speaker no longer lists shows the server list", async () => {
    vi.mocked(api.getDlnaObjectPath).mockRejectedValue(notFound("dlna_object_not_found"));
    setup({ dlna: true, source_account: "other/0", station_url: "f1" });
    expect(await screen.findByRole("button", { name: "Open Nas" })).toBeInTheDocument();
    expect(api.browseDlna).not.toHaveBeenCalled();
  });

  it("shows the check in the pressed button, which keeps focus, and locks the others", async () => {
    let resolve!: (v: typeof AUDIO_FIRST) => void;
    vi.mocked(api.getFirstChildAudio).mockReturnValue(new Promise((r) => (resolve = r)));
    const onSave = setup();
    await userEvent.click(await screen.findByRole("button", { name: "Open Nas" }));
    const album = await screen.findByRole("button", { name: "Select Album" });
    const song = screen.getByRole("button", { name: "Select Song" });
    await userEvent.click(album);
    await waitFor(() => expect(album).toHaveAttribute("aria-busy", "true"));
    expect(album).toHaveFocus();
    expect(album).not.toBeDisabled();
    expect(album).toHaveAttribute("aria-disabled", "true");
    expect(album.querySelector(".spinner-small")).not.toBeNull();
    expect(song).not.toBeDisabled();
    expect(song).toHaveAttribute("aria-disabled", "true");
    // No second indicator far below the list.
    expect(screen.queryByText("Saving to preset 2 …")).not.toBeInTheDocument();
    await userEvent.click(song);
    await userEvent.click(album);
    expect(api.getFirstChildAudio).toHaveBeenCalledTimes(1);
    resolve(AUDIO_FIRST);
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ object_id: "f1" }));
  });

  it("choose another returns focus to the button that raised the warning", async () => {
    vi.mocked(api.getFirstChildAudio).mockResolvedValue(FILE_FIRST);
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "Open Nas" }));
    const album = await screen.findByRole("button", { name: "Select Album" });
    await userEvent.click(album);
    await userEvent.click(await screen.findByRole("button", { name: "Choose something else" }));
    expect(screen.queryByText(warning)).not.toBeInTheDocument();
    expect(album).toHaveFocus();
    expect(document.activeElement).not.toBe(document.body);
  });

  it("choose another after a refused FLAC returns focus to its select button", async () => {
    vi.mocked(api.browseDlna).mockResolvedValue(
      page([
        {
          ...item("t1", "Song", false),
          protocol_info: "http-get:*:audio/flac:DLNA.ORG_PN=FLAC",
          bits_per_sample: 24,
        },
      ])
    );
    setup();
    await openAndSelect("Song");
    await userEvent.click(await screen.findByRole("button", { name: "Choose something else" }));
    expect(screen.getByRole("button", { name: "Select Song" })).toHaveFocus();
  });

  it("saves the open folder from its whole-folder entry without an index", async () => {
    vi.mocked(api.getFirstChildAudio).mockResolvedValue(AUDIO_FIRST);
    vi.mocked(api.browseDlna).mockImplementation(async (_s, objectId) =>
      objectId === "f1"
        ? page([item("t1", "Song", false)])
        : page([item("f1", "Album", true), item("t0", "Loose", false)])
    );
    const onSave = setup();
    await userEvent.click(await screen.findByRole("button", { name: "Open Nas" }));
    await userEvent.click(await screen.findByRole("button", { name: "Open folder Album" }));
    await userEvent.click(await screen.findByRole("button", { name: "Select whole folder Album" }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(api.getFirstChildAudio).toHaveBeenCalledWith("s1", "f1");
    expect(onSave).toHaveBeenCalledWith({
      device_id: "dev1",
      preset_number: 2,
      server_id: "s1",
      parent_id: "0",
      object_id: "f1",
      confirm: true,
    });
  });
});

describe("DlnaPane in the play mode", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    sessionStorage.clear();
    vi.mocked(api.getNativeServers).mockResolvedValue({
      servers: [nas],
      migration_failed: false,
      migration_reason: null,
    });
    vi.mocked(api.browseDlna).mockResolvedValue(
      page([item("f1", "Album", true), item("t1", "Song", false)])
    );
  });

  function setupPlay(props: Partial<React.ComponentProps<typeof DlnaPane>> = {}) {
    const onPlay = vi.fn();
    const onSave = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <DlnaPane deviceId="dev1" onSave={onSave} onPlay={onPlay} {...props} />
      </QueryClientProvider>
    );
    return { onPlay, onSave };
  }

  const openAndPlay = async (title: string) => {
    await userEvent.click(await screen.findByRole("button", { name: "Open Nas" }));
    await userEvent.click(await screen.findByRole("button", { name: `Play ${title}` }));
  };

  it("plays a track at once and saves nothing", async () => {
    const { onPlay, onSave } = setupPlay();
    await openAndPlay("Song");
    expect(onPlay).toHaveBeenCalledWith({
      kind: "dlna",
      server_id: "s1",
      object_id: "t1",
      is_container: false,
      name: "Song",
    });
    expect(onSave).not.toHaveBeenCalled();
  });

  it("checks a folder first and warns in play words before it plays anyway", async () => {
    vi.mocked(api.getFirstChildAudio).mockResolvedValue(FILE_FIRST);
    const { onPlay } = setupPlay();
    await openAndPlay("Album");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Play anyway?");
    expect(alert).not.toHaveTextContent("Save anyway");
    expect(onPlay).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Play anyway" }));
    expect(onPlay).toHaveBeenCalledWith(
      expect.objectContaining({ object_id: "f1", is_container: true, name: "Album" })
    );
  });

  it("shows the folder check in the pressed play button", async () => {
    let resolve!: (v: typeof AUDIO_FIRST) => void;
    vi.mocked(api.getFirstChildAudio).mockReturnValue(new Promise((r) => (resolve = r)));
    const { onPlay } = setupPlay();
    await userEvent.click(await screen.findByRole("button", { name: "Open Nas" }));
    const album = await screen.findByRole("button", { name: "Play Album" });
    await userEvent.click(album);
    await waitFor(() => expect(album).toHaveAttribute("aria-busy", "true"));
    expect(album).toHaveFocus();
    expect(album.querySelector(".spinner-small")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Play Song" })).toHaveAttribute(
      "aria-disabled",
      "true"
    );
    resolve(AUDIO_FIRST);
    await waitFor(() => expect(onPlay).toHaveBeenCalled());
    expect(album).not.toHaveAttribute("aria-busy");
  });

  it("play anyway returns focus to the play button that raised the warning", async () => {
    vi.mocked(api.getFirstChildAudio).mockResolvedValue(FILE_FIRST);
    const { onPlay } = setupPlay();
    await userEvent.click(await screen.findByRole("button", { name: "Open Nas" }));
    const album = await screen.findByRole("button", { name: "Play Album" });
    await userEvent.click(album);
    await userEvent.click(await screen.findByRole("button", { name: "Play anyway" }));
    expect(onPlay).toHaveBeenCalled();
    expect(album).toHaveFocus();
  });

  it("locks the play buttons while a start runs and marks the playing row", async () => {
    const { rerender } = render(<></>);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const pane = (props: Partial<React.ComponentProps<typeof DlnaPane>>) => (
      <QueryClientProvider client={client}>
        <DlnaPane deviceId="dev1" onSave={vi.fn()} onPlay={vi.fn()} {...props} />
      </QueryClientProvider>
    );
    rerender(pane({ playMark: { id: "t1", state: "starting" } }));
    await userEvent.click(await screen.findByRole("button", { name: "Open Nas" }));
    const song = await screen.findByRole("button", { name: "Play Song" });
    expect(song).toHaveAttribute("aria-disabled", "true");
    expect(song).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "Play Album" })).toBeDisabled();

    rerender(pane({ playMark: { id: "t1", state: "now" } }));
    const row = screen.getByRole("button", { name: "Play Song" }).closest("li");
    expect(row).toHaveAttribute("data-play", "now");
    expect(row).toHaveTextContent("Playing");
    expect(screen.getByRole("button", { name: "Play Song" })).toBeEnabled();
  });
});
