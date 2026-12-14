import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import DlnaBrowser from "../../src/components/dlna/DlnaBrowser";
import * as api from "../../src/api/dlna";

vi.mock("../../src/api/dlna");

const folderItem = (id: string, title: string): api.DlnaItem => ({
  id,
  parent_id: "0",
  title,
  is_container: true,
});
const track = (id: string, title: string): api.DlnaItem => ({
  id,
  parent_id: "0",
  title,
  is_container: false,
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

function setup(props: Partial<React.ComponentProps<typeof DlnaBrowser>> = {}) {
  const onSelect = vi.fn();
  const client = new QueryClient();
  const view = render(
    <QueryClientProvider client={client}>
      <DlnaBrowser serverId="s1" serverName="Nas" onSelect={onSelect} {...props} />
    </QueryClientProvider>
  );
  const rerender = (next: Partial<React.ComponentProps<typeof DlnaBrowser>>) =>
    view.rerender(
      <QueryClientProvider client={client}>
        <DlnaBrowser serverId="s1" serverName="Nas" onSelect={onSelect} {...props} {...next} />
      </QueryClientProvider>
    );
  return { onSelect, rerender };
}

const currentCrumb = (title: string) => screen.getByText(title, { selector: "[aria-current]" });

describe("DlnaBrowser focus after navigation (DLNA-01)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    sessionStorage.clear();
  });

  it("opening a folder moves focus to its heading at once and keeps it once it shows", async () => {
    let resolveFolder: (p: api.DlnaBrowsePage) => void = () => {};
    vi.mocked(api.browseDlna).mockImplementation((_s, objectId) =>
      objectId === "f1"
        ? new Promise((r) => (resolveFolder = r))
        : Promise.resolve(page([folderItem("f1", "Rock")]))
    );
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "Open folder Rock" }));
    // The pressed row sits in the dimmed, inert list: focus leaves it for the folder heading.
    await waitFor(() => expect(currentCrumb("Rock")).toHaveFocus());
    resolveFolder(page([track("t1", "Inside")]));
    expect(await screen.findByText("Inside")).toBeInTheDocument();
    expect(currentCrumb("Rock")).toHaveFocus();
    expect(document.activeElement).not.toBe(document.body);
  });

  it("the album view moves focus to the album folder's heading once its path is known", async () => {
    vi.mocked(api.getAlbumRoot).mockResolvedValue("albums");
    vi.mocked(api.getDlnaObjectPath).mockResolvedValue({
      server_id: "s1",
      server_name: "Nas",
      object_id: "albums",
      title: "Albums",
      is_container: true,
      path: [],
    });
    vi.mocked(api.browseDlna).mockResolvedValue(page([]));
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "Open album view" }));
    await waitFor(() => expect(currentCrumb("Albums")).toHaveFocus());
  });

  it("the pending album button keeps its focus (aria-disabled, not disabled)", async () => {
    vi.mocked(api.getAlbumRoot).mockReturnValue(new Promise(() => {}));
    vi.mocked(api.browseDlna).mockResolvedValue(page([]));
    setup();
    const album = await screen.findByRole("button", { name: "Open album view" });
    await userEvent.click(album);
    expect(album).toHaveFocus();
    expect(album).not.toBeDisabled();
    expect(album).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(album);
    expect(api.getAlbumRoot).toHaveBeenCalledTimes(1);
  });
});

describe("DlnaBrowser busy rows (DLNA-05)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    sessionStorage.clear();
    vi.mocked(api.browseDlna).mockResolvedValue(
      page([folderItem("f1", "Album"), track("t1", "Song")])
    );
  });

  it("busy select buttons stay focusable and ignore presses", async () => {
    const { onSelect } = setup({ busy: true });
    const song = await screen.findByRole("button", { name: "Select Song" });
    expect(song).not.toBeDisabled();
    expect(song).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(song);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("the checked row shows a spinner in its pressed select button", async () => {
    const { rerender } = setup();
    const album = await screen.findByRole("button", { name: "Select Album" });
    rerender({ busy: true, checking: { id: "f1" } });
    expect(album).toHaveAttribute("aria-busy", "true");
    expect(album.querySelector(".spinner-small")).not.toBeNull();
    const song = screen.getByRole("button", { name: "Select Song" });
    expect(song).not.toHaveAttribute("aria-busy");
    expect(song.querySelector(".spinner-small")).toBeNull();
  });

  it("play mode: the checked row shows a spinner in its play button, others stay focusable", async () => {
    const { rerender } = setup({ playMode: true });
    const album = await screen.findByRole("button", { name: "Play Album" });
    rerender({ playMode: true, busy: true, checking: { id: "f1" } });
    expect(album).toHaveAttribute("aria-busy", "true");
    expect(album.querySelector(".spinner-small")).not.toBeNull();
    const song = screen.getByRole("button", { name: "Play Song" });
    expect(song).not.toBeDisabled();
    expect(song).toHaveAttribute("aria-disabled", "true");
  });
});
