import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Profiler } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import DlnaBrowser from "../../src/components/dlna/DlnaBrowser";
import { ApiError } from "../../src/api/types";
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
const page = (
  items: api.DlnaItem[],
  has_more = false,
  next_index = items.length
): api.DlnaBrowsePage => ({
  server_id: "s1",
  object_id: "0",
  items,
  starting_index: 0,
  number_returned: items.length,
  total_matches: null,
  next_index,
  has_more,
});

const results = (items: api.DlnaItem[], extra: Partial<api.DlnaSearchPage> = {}) => ({
  ...page(items),
  more_hits: false,
  partial: false,
  ...extra,
});

/** Every committed list state, deduplicated: the row titles, "empty" or "none" (no list). */
let lists: string[] = [];
function recordList() {
  const ul = document.querySelector(".dlb-list");
  const titles = [...(ul?.querySelectorAll(".dlb-title") ?? [])].map((e) => e.textContent?.trim());
  let state = titles.join("|");
  if (!ul) state = document.querySelector(".dlb-empty") ? "empty" : "none";
  if (lists.at(-1) !== state) lists.push(state);
}

function setupWithContainer(props: Partial<React.ComponentProps<typeof DlnaBrowser>> = {}) {
  const onSelect = vi.fn();
  const client = new QueryClient();
  lists = [];
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Profiler id="browser" onRender={recordList}>
          <DlnaBrowser serverId="s1" serverName="Nas" onSelect={onSelect} {...props} />
        </Profiler>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return { onSelect, container: view.container };
}

const setup = (props: Partial<React.ComponentProps<typeof DlnaBrowser>> = {}) =>
  setupWithContainer(props).onSelect;

describe("DlnaBrowser", () => {
  afterEach(() => vi.unstubAllGlobals());

  beforeEach(() => {
    vi.resetAllMocks();
    sessionStorage.clear();
    vi.mocked(api.searchDlna).mockResolvedValue(results([]));
    vi.mocked(api.getFolderPlayability).mockResolvedValue({ folders: [] });
  });

  it("opens root and shows folders and tracks", async () => {
    vi.mocked(api.browseDlna).mockResolvedValue(
      page([folderItem("f1", "Rock"), track("t1", "Song")])
    );
    setup();
    expect(await screen.findByRole("button", { name: "Open folder Rock" })).toBeInTheDocument();
    expect(screen.getByText("Song")).toBeInTheDocument();
    expect(api.browseDlna).toHaveBeenCalledWith("s1", "0", 0, undefined, expect.anything());
  });

  it("load more appends using has_more", async () => {
    vi.mocked(api.browseDlna)
      .mockResolvedValueOnce(page([track("t1", "One")], true, 1))
      .mockResolvedValueOnce(page([track("t1", "One"), track("t2", "Two")]));
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Two")).toBeInTheDocument();
    expect(screen.getAllByText("One")).toHaveLength(1);
    expect(api.browseDlna).toHaveBeenLastCalledWith("s1", "0", 1, undefined, expect.anything());
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });

  it("loads the next page when the list end scrolls into view", async () => {
    let fire: () => void = () => {};
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(cb: IntersectionObserverCallback) {
          fire = () => cb([{ isIntersecting: true } as IntersectionObserverEntry], this as never);
        }
        observe() {}
        disconnect() {}
      }
    );
    let resolveNext: (p: api.DlnaBrowsePage) => void = () => {};
    vi.mocked(api.browseDlna)
      .mockResolvedValueOnce(page([track("t1", "One")], true, 1))
      .mockReturnValueOnce(new Promise((r) => (resolveNext = r)));
    setup();
    expect(await screen.findByText("One")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
    fire();
    expect(await screen.findByText("Loading folder")).toBeInTheDocument();
    resolveNext(page([track("t2", "Two")]));
    expect(await screen.findByText("Two")).toBeInTheDocument();
    expect(api.browseDlna).toHaveBeenLastCalledWith("s1", "0", 1, undefined, expect.anything());
  });

  it("stops loading on scroll after a failed page and offers the button instead", async () => {
    // Like a real observer: every observe() of a visible sentinel reports it at once.
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(private cb: IntersectionObserverCallback) {}
        observe() {
          this.cb([{ isIntersecting: true } as IntersectionObserverEntry], this as never);
        }
        disconnect() {}
      }
    );
    vi.mocked(api.browseDlna)
      .mockResolvedValueOnce(page([track("t1", "One")], true, 1))
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValue(page([track("t2", "Two")]));
    setup();
    expect(await screen.findByText("The folder could not be loaded.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Load more" })).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(api.browseDlna).toHaveBeenCalledTimes(2);
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Two")).toBeInTheDocument();
    expect(screen.queryByText("The folder could not be loaded.")).not.toBeInTheDocument();
  });

  const twoLevels = () =>
    vi
      .mocked(api.browseDlna)
      .mockImplementation(async (_s, objectId) =>
        objectId === "f1" ? page([track("t1", "Inside")]) : page([folderItem("f1", "Rock")])
      );

  it("folder click requests the folder", async () => {
    twoLevels();
    const onPathChange = vi.fn();
    setup({ onPathChange });
    await userEvent.click(await screen.findByRole("button", { name: "Open folder Rock" }));
    expect(await screen.findByText("Inside")).toBeInTheDocument();
    expect(api.browseDlna).toHaveBeenCalledWith("s1", "f1", 0, undefined, expect.anything());
    expect(onPathChange).toHaveBeenLastCalledWith("f1");
  });

  it("opening a folder keeps the old list until the new one renders, without a path request", async () => {
    let resolveFolder: (p: api.DlnaBrowsePage) => void = () => {};
    vi.mocked(api.browseDlna).mockImplementation((_s, objectId) =>
      objectId === "f1"
        ? new Promise((r) => (resolveFolder = r))
        : Promise.resolve(page([folderItem("f1", "Rock")]))
    );
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "Open folder Rock" }));
    expect(screen.getByText("Rock", { selector: "[aria-current]" })).toHaveAttribute(
      "aria-current",
      "location"
    );
    resolveFolder(page([track("t1", "Inside")]));
    expect(await screen.findByText("Inside")).toBeInTheDocument();
    expect(lists).toEqual(["none", "Rock", "Inside"]);
    expect(api.getDlnaObjectPath).not.toHaveBeenCalled();
  });

  it("a start folder is browsed directly: the root list never shows", async () => {
    vi.mocked(api.getDlnaObjectPath).mockResolvedValue({
      server_id: "s1",
      server_name: "Nas",
      object_id: "p1",
      title: "Parent",
      is_container: true,
      path: [],
    });
    vi.mocked(api.browseDlna).mockImplementation(async (_s, objectId) =>
      objectId === "p1" ? page([track("t1", "Song")]) : page([folderItem("f1", "Rock")])
    );
    setup({ startObjectId: "p1", focusObjectId: "t1" });
    expect(await screen.findByText("Parent", { selector: "[aria-current]" })).toHaveAttribute(
      "aria-current",
      "location"
    );
    expect(screen.getByRole("button", { name: "Save \u201cSong\u201d as preset" })).toHaveFocus();
    expect(lists).toEqual(["none", "Song"]);
    expect(api.browseDlna).not.toHaveBeenCalledWith("s1", "0", 0, undefined, expect.anything());
  });

  it("pages on by itself until the saved object is loaded, then focuses it", async () => {
    vi.mocked(api.getDlnaObjectPath).mockResolvedValue({
      server_id: "s1",
      server_name: "Nas",
      object_id: "p1",
      title: "Parent",
      is_container: true,
      path: [],
    });
    vi.mocked(api.browseDlna).mockImplementation(async (_s, _objectId, start) =>
      start ? page([track("t2", "Deep")]) : page([track("t1", "First")], true, 1)
    );
    setup({ startObjectId: "p1", focusObjectId: "t2" });
    expect(
      await screen.findByRole("button", { name: "Save \u201cDeep\u201d as preset" })
    ).toHaveFocus();
  });

  it("a new browser opens at the root and ignores a folder left in the session", async () => {
    sessionStorage.setItem("oct.dlna.folder.s1", "f9");
    twoLevels();
    setup();
    expect(await screen.findByRole("button", { name: "Open folder Rock" })).toBeInTheDocument();
    expect(api.getDlnaObjectPath).not.toHaveBeenCalled();
    expect(api.browseDlna).toHaveBeenCalledTimes(1);
  });

  it("going up focuses and centres the folder the user came from", async () => {
    vi.mocked(api.browseDlna).mockImplementation(async (_s, objectId) => {
      if (objectId === "f1") return page([folderItem("f2", "Deep")]);
      if (objectId === "f2") return page([track("t1", "Inside")]);
      return page([folderItem("f0", "Jazz"), folderItem("f1", "Rock")]);
    });
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "Open folder Rock" }));
    await userEvent.click(await screen.findByRole("button", { name: "Open folder Deep" }));
    expect(await screen.findByText("Inside")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Up" }));
    const deep = await screen.findByRole("button", { name: "Save \u201cDeep\u201d as preset" });
    await waitFor(() => expect(deep).toHaveFocus());
    expect(scroll.mock.contexts.at(-1)).toBe(deep);
    expect(scroll).toHaveBeenLastCalledWith({ block: "center" });

    // A breadcrumb two levels up focuses the top folder of the way back.
    await userEvent.click(screen.getByRole("button", { name: "Open folder Deep" }));
    expect(await screen.findByText("Inside")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Nas" }));
    const rock = await screen.findByRole("button", { name: "Save \u201cRock\u201d as preset" });
    await waitFor(() => expect(rock).toHaveFocus());
    expect(scroll.mock.contexts.at(-1)).toBe(rock);
  });

  it("opening a folder scrolls to the top once it shows; going up keeps the position", async () => {
    let resolveFolder: (p: api.DlnaBrowsePage) => void = () => {};
    vi.mocked(api.browseDlna).mockImplementation((_s, objectId) =>
      objectId === "f1"
        ? new Promise((r) => (resolveFolder = r))
        : Promise.resolve(page([folderItem("f1", "Rock")]))
    );
    const { container } = setupWithContainer();
    let top = 500;
    container.style.overflowY = "auto";
    Object.defineProperty(container, "scrollTop", {
      configurable: true,
      get: () => top,
      set: (v: number) => (top = v),
    });
    await userEvent.click(await screen.findByRole("button", { name: "Open folder Rock" }));
    // The dimmed previous list does not jump while the next folder loads.
    expect(top).toBe(500);
    resolveFolder(page([track("t1", "Inside")]));
    expect(await screen.findByText("Inside")).toBeInTheDocument();
    expect(top).toBe(0);

    top = 300;
    await userEvent.click(screen.getByRole("button", { name: "Up" }));
    const rock = await screen.findByRole("button", { name: "Save \u201cRock\u201d as preset" });
    await waitFor(() => expect(rock).toHaveFocus());
    expect(top).toBe(300);
  });

  const NOTE = "The last search did not answer. The field filters the open folder.";

  describe("filter (this folder, the default scope)", () => {
    const filterBox = () => screen.getByRole("searchbox");

    it("filters the folder by title and artist, case-insensitive, and says when nothing matches", async () => {
      vi.mocked(api.browseDlna).mockResolvedValue(
        page([
          folderItem("f1", "Rock Classics"),
          { ...track("t1", "Song"), artist: "The ROCKers" },
          track("t2", "Ballad"),
        ])
      );
      setup();
      await screen.findByText("Ballad");
      expect(screen.getByRole("button", { name: "This folder" })).toHaveAttribute(
        "aria-pressed",
        "true"
      );
      await userEvent.type(filterBox(), "rock");
      expect(filterBox()).toHaveAccessibleName("Filter this folder");
      await new Promise((r) => setTimeout(r, 400));
      expect(api.searchDlna).not.toHaveBeenCalled();
      expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Open folder Rock Classics" })).toBeInTheDocument();
      expect(screen.getByText("Song")).toBeInTheDocument();
      expect(screen.queryByText("Ballad")).not.toBeInTheDocument();

      await userEvent.clear(filterBox());
      await userEvent.type(filterBox(), "jazz");
      expect(screen.getByText("No items match the filter.")).toBeInTheDocument();
      expect(screen.queryByRole("list")).not.toBeInTheDocument();
    });

    it("shows the clear button only with text; click clears the filter and focuses the field", async () => {
      vi.mocked(api.browseDlna).mockResolvedValue(
        page([track("t1", "Song"), track("t2", "Ballad")])
      );
      setup();
      await screen.findByText("Ballad");
      expect(screen.queryByRole("button", { name: "Clear search field" })).not.toBeInTheDocument();
      await userEvent.type(filterBox(), "song");
      expect(screen.queryByText("Ballad")).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Clear search field" }));
      expect(filterBox()).toHaveValue("");
      expect(filterBox()).toHaveFocus();
      expect(screen.getByText("Ballad")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Clear search field" })).not.toBeInTheDocument();
    });

    it("shows the artist on its own line under the title", async () => {
      vi.mocked(api.browseDlna).mockResolvedValue(
        page([{ ...track("t1", "Song"), artist: "The Band" }])
      );
      setup();
      const title = await screen.findByText("Song");
      const artist = screen.getByText("The Band");
      expect(title).toHaveClass("dlb-line");
      expect(artist).toHaveClass("dlb-line", "dlb-artist");
      expect(artist.previousElementSibling).toBe(title);
      // both lines cut off with an ellipsis: the tooltip holds the whole text (T129)
      expect(title).toHaveAttribute("title", "Song");
      expect(artist).toHaveAttribute("title", "The Band");
    });

    it("loads every remaining page while the filter is set", async () => {
      vi.mocked(api.browseDlna)
        .mockResolvedValueOnce(page([track("t1", "One")], true, 1))
        .mockResolvedValueOnce(page([track("t2", "Two")], true, 2))
        .mockResolvedValueOnce(page([track("t3", "Three")]));
      setup();
      await screen.findByText("One");
      expect(api.browseDlna).toHaveBeenCalledTimes(1);
      await userEvent.type(filterBox(), "three");
      expect(await screen.findByText("Three")).toBeInTheDocument();
      expect(screen.queryByText("One")).not.toBeInTheDocument();
      expect(api.browseDlna).toHaveBeenCalledTimes(3);
      expect(api.browseDlna).toHaveBeenLastCalledWith("s1", "0", 2, undefined, expect.anything());
    });

    it("stops loading pages after a failed page", async () => {
      vi.mocked(api.browseDlna)
        .mockResolvedValueOnce(page([track("t1", "One")], true, 1))
        .mockRejectedValueOnce(new Error("boom"))
        .mockResolvedValue(page([track("t2", "Two")]));
      setup();
      await screen.findByText("One");
      await userEvent.type(filterBox(), "two");
      expect(await screen.findByText("The folder could not be loaded.")).toBeInTheDocument();
      await new Promise((r) => setTimeout(r, 50));
      expect(api.browseDlna).toHaveBeenCalledTimes(2);
      expect(screen.getByText("No items match the filter.")).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Load more" }));
      expect(await screen.findByText("Two")).toBeInTheDocument();
    });

    it("is cleared when the folder changes", async () => {
      twoLevels();
      setup();
      await screen.findByRole("button", { name: "Open folder Rock" });
      await userEvent.type(filterBox(), "ro");
      await userEvent.click(screen.getByRole("button", { name: "Open folder Rock" }));
      expect(await screen.findByText("Inside")).toBeInTheDocument();
      expect(filterBox()).toHaveValue("");
    });
  });

  it("breadcrumb navigates up", async () => {
    twoLevels();
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "Open folder Rock" }));
    expect(await screen.findByText("Inside")).toBeInTheDocument();
    expect(screen.getByText("Rock", { selector: "[aria-current]" })).toHaveAttribute(
      "aria-current",
      "location"
    );
    await userEvent.click(screen.getByRole("button", { name: "Nas" }));
    expect(await screen.findByRole("button", { name: "Open folder Rock" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open folder Rock" }));
    await userEvent.click(await screen.findByRole("button", { name: "Up" }));
    expect(await screen.findByRole("button", { name: "Open folder Rock" })).toBeInTheDocument();
  });

  it("separates the crumbs and shows the current one as plain text", async () => {
    twoLevels();
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "Open folder Rock" }));
    const nav = await screen.findByRole("navigation");
    const current = within(nav).getByText("Rock");
    expect(current.tagName).not.toBe("BUTTON");
    expect(within(nav).queryByRole("button", { name: "Rock" })).toBeNull();
    expect(within(nav).getByRole("button", { name: "Nas" })).toBeInTheDocument();
    expect(nav.querySelectorAll(".dlb-sep[aria-hidden='true']")).toHaveLength(1);
  });

  it("keeps the path on one line: full names in titles, middle crumbs marked for narrow screens", async () => {
    vi.mocked(api.browseDlna).mockImplementation(async (_s, objectId) => {
      if (objectId === "f1") return page([folderItem("f2", "Jazz")]);
      if (objectId === "f2") return page([track("t1", "Inside")]);
      return page([folderItem("f1", "Rock")]);
    });
    setup({ onAllServers: vi.fn() });
    await userEvent.click(await screen.findByRole("button", { name: "Open folder Rock" }));
    await userEvent.click(await screen.findByRole("button", { name: "Open folder Jazz" }));
    expect(await screen.findByText("Inside")).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Folder path" });
    // server icon > Nas > Rock > Jazz: only the icon, the last parent and the current folder stay
    const server = within(nav).getByRole("button", { name: "All media servers" });
    expect(server).toHaveAttribute("title", "All media servers");
    expect(within(nav).getByRole("button", { name: "Nas" })).toHaveClass("rs-mid");
    // The server name gives up space first (with the current folder); parents last.
    expect(within(nav).getByRole("button", { name: "Nas" })).toHaveClass("dlb-crumb--server");
    const parent = within(nav).getByRole("button", { name: "Rock" });
    expect(parent).not.toHaveClass("rs-mid");
    expect(parent).not.toHaveClass("dlb-crumb--server");
    expect(parent).toHaveAttribute("title", "Rock");
    expect(within(nav).getByText("Jazz")).toHaveAttribute("title", "Jazz");
    const seps = nav.querySelectorAll(".dlb-sep");
    expect(seps).toHaveLength(3);
    expect([...seps].map((s) => s.classList.contains("rs-mid"))).toEqual([true, false, false]);
    expect(nav.querySelector(".dlb-sep.dlb-crumb--server")).toBeNull();
  });

  it("the server icon leads back to all media servers", async () => {
    vi.mocked(api.browseDlna).mockResolvedValue(page([track("t1", "Song")]));
    const onAllServers = vi.fn();
    setup({ onAllServers });
    await userEvent.click(await screen.findByRole("button", { name: "All media servers" }));
    expect(onAllServers).toHaveBeenCalledTimes(1);
  });

  it("renders the navigation into the given head slot and heads the list with the filter", async () => {
    vi.mocked(api.browseDlna).mockResolvedValue(page([track("t1", "Song")]));
    const slot = document.createElement("div");
    document.body.append(slot);
    const { container } = setupWithContainer({ navTarget: slot });
    expect(await screen.findByText("Song")).toBeInTheDocument();
    const nav = within(slot).getByRole("navigation", { name: "Folder path" });
    expect(within(nav).getByRole("button", { name: "Go to all albums" })).toHaveClass("rs-album");
    expect(container.querySelector("nav")).toBeNull();
    const filter = container.querySelector(".dlb")!.firstElementChild!;
    expect(filter).toHaveClass("dlb-filter");
    expect(within(filter as HTMLElement).getByRole("searchbox")).toBeInTheDocument();
    slot.remove();
  });

  it("renders no navigation while the head slot is not mounted yet (no inline flash)", async () => {
    vi.mocked(api.browseDlna).mockResolvedValue(page([track("t1", "Song")]));
    const { container } = setupWithContainer({ navTarget: null });
    expect(await screen.findByText("Song")).toBeInTheDocument();
    expect(container.querySelector("nav")).toBeNull();
  });

  it("shows the fallback icon when a cover fails to load", async () => {
    vi.mocked(api.browseDlna).mockResolvedValue(
      page([{ ...track("t1", "Song"), album_art_url: "http://nas/a.jpg" }])
    );
    const { container } = setupWithContainer();
    const img = await waitFor(() => {
      const el = container.querySelector("img.dlb-cover");
      if (!el) throw new Error("cover not rendered yet");
      return el;
    });
    fireEvent.error(img);
    expect(container.querySelector("img.dlb-cover")).toBeNull();
    expect(container.querySelector(".dlb-kind")).not.toBeNull();
  });

  it("a folder with cover shows the cover in place of the folder icon, never both", async () => {
    vi.mocked(api.browseDlna).mockResolvedValue(
      page([
        { ...track("f1", "With art"), is_container: true, album_art_url: "http://nas/a.jpg" },
        { ...track("f2", "Without art"), is_container: true },
      ])
    );
    const { container } = setupWithContainer();
    await screen.findByText("With art");
    const rows = container.querySelectorAll(".dlb-row");
    // one media column per row: the cover inside the folder button, no extra icon
    expect(rows[0]!.querySelectorAll("img.dlb-cover")).toHaveLength(1);
    expect(rows[0]!.querySelectorAll(".dlb-kind")).toHaveLength(0);
    const withArt = screen.getByRole("button", { name: "Open folder With art" });
    expect(withArt.firstElementChild).toHaveClass("dlb-cover");
    expect(rows[1]!.querySelectorAll("img.dlb-cover")).toHaveLength(0);
    expect(rows[1]!.querySelectorAll(".dlb-kind")).toHaveLength(1);
  });

  it("puts the note or folder icon in front of the text column of every row", async () => {
    vi.mocked(api.browseDlna).mockResolvedValue(
      page([track("t1", "Song"), { ...track("f1", "A very long folder name"), is_container: true }])
    );
    const { container } = setupWithContainer();
    await screen.findByText("Song");
    const rows = container.querySelectorAll(".dlb-row");
    // One kind icon per row in front of the text column (spans both lines in CSS); the
    // folder's icon sits in its button, next to the name column.
    expect(rows[0]!.querySelectorAll(".dlb-kind")).toHaveLength(1);
    expect(rows[1]!.querySelectorAll(".dlb-kind")).toHaveLength(1);
    const folderButton = screen.getByRole("button", {
      name: "Open folder A very long folder name",
    });
    expect(folderButton.firstElementChild).toHaveClass("dlb-kind");
    expect(folderButton.children[1]).toHaveClass("dlb-text");
    expect(folderButton.children[1]!.querySelector(".dlb-fname")).not.toBeNull();
    // long names are cut in CSS; the tooltip keeps the whole name
    expect(screen.getByText("A very long folder name")).toHaveAttribute(
      "title",
      "A very long folder name"
    );
  });

  it("shows a subfolder's size under its name: tracks for albums, entries otherwise", async () => {
    vi.mocked(api.browseDlna).mockResolvedValue(
      page([
        {
          ...folderItem("a1", "Album"),
          child_count: 12,
          media_class: "object.container.album.musicAlbum",
        },
        {
          ...folderItem("a2", "Single"),
          child_count: 1,
          media_class: "object.container.album.musicAlbum",
        },
        {
          ...folderItem("f1", "Music"),
          child_count: 5,
          media_class: "object.container.storageFolder",
        },
        { ...folderItem("f2", "Empty"), child_count: 0 },
        folderItem("f3", "Unknown"),
      ])
    );
    setup();
    const line = async (name: string) =>
      (await screen.findByRole("button", { name: `Open folder ${name}` })).querySelector(
        ".dlb-artist"
      )?.textContent;
    expect(await line("Album")).toBe("12 tracks");
    expect(await line("Single")).toBe("1 track");
    // A plain folder's childCount also counts its subfolders: no "tracks" claim there.
    expect(await line("Music")).toBe("5 entries");
    expect(await line("Empty")).toBe("0 entries");
    // Unknown count: no second line at all.
    expect(await line("Unknown")).toBeUndefined();
  });

  it("selects an item with its parent id and its position across the loaded pages", async () => {
    vi.mocked(api.browseDlna)
      .mockResolvedValueOnce(page([track("t1", "One")], true, 1))
      .mockResolvedValueOnce(page([track("t2", "Two")]));
    const onSelect = setup();
    await userEvent.click(await screen.findByRole("button", { name: "Load more" }));
    await userEvent.click(
      await screen.findByRole("button", { name: "Save \u201cTwo\u201d as preset" })
    );
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: "t2" }), "0", 1);
  });

  it("says the next folder is loading while the previous one is shown dimmed", async () => {
    let resolveRock: (p: api.DlnaBrowsePage) => void = () => {};
    vi.mocked(api.browseDlna)
      .mockResolvedValueOnce(page([folderItem("f1", "Rock")]))
      .mockReturnValueOnce(new Promise((r) => (resolveRock = r)));
    const { container } = setupWithContainer();
    await userEvent.click(await screen.findByRole("button", { name: "Open folder Rock" }));
    const text = await screen.findByText("Loading folder");
    expect(text.closest("output")).not.toBeNull(); // a live region
    expect(container.querySelector(".dlb-list--stale")).not.toBeNull();
    resolveRock(page([track("t1", "Song")]));
    expect(await screen.findByText("Song")).toBeInTheDocument();
    expect(screen.queryByText("Loading folder")).not.toBeInTheDocument();
  });

  it("empty folder message", async () => {
    vi.mocked(api.browseDlna).mockResolvedValue(page([]));
    setup();
    expect(await screen.findByText("This folder is empty")).toBeInTheDocument();
  });

  it("timeout error shows retry", async () => {
    vi.mocked(api.browseDlna)
      .mockRejectedValueOnce(new ApiError("x", { status: 504, code: "dlna_server_timeout" }))
      .mockResolvedValueOnce(page([track("t1", "Song")]));
    setup();
    expect(await screen.findByText("The server did not answer. Try again.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Song")).toBeInTheDocument();
  });

  it("object not found shows calm notice and goes to root", async () => {
    vi.mocked(api.getDlnaObjectPath).mockResolvedValue({
      server_id: "s1",
      server_name: "Nas",
      object_id: "gone",
      title: "Gone",
      is_container: true,
      path: [],
    });
    vi.mocked(api.browseDlna).mockImplementation(async (_s, objectId) => {
      if (objectId === "gone")
        throw new ApiError("x", { status: 404, code: "dlna_object_not_found" });
      return page([folderItem("f1", "Rock")]);
    });
    setup({ startObjectId: "gone" });
    expect(await screen.findByText(/no longer exists/)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Open folder Rock" })).toBeInTheDocument();
  });

  it("no request is made on hover", async () => {
    vi.mocked(api.browseDlna).mockResolvedValue(page([folderItem("f1", "Rock")]));
    setup();
    await userEvent.hover(await screen.findByRole("button", { name: "Open folder Rock" }));
    expect(api.browseDlna).toHaveBeenCalledTimes(1);
  });

  describe("tracks the speaker cannot play", () => {
    const hiRes = (id: string): api.DlnaItem => ({
      ...track(id, "Hi-Res"),
      protocol_info: "http-get:*:audio/flac:*",
      bits_per_sample: 24,
      sample_frequency: 96000,
      audio_channels: 2,
    });

    it("tags the track with an icon and keeps it selectable", async () => {
      vi.mocked(api.browseDlna).mockResolvedValue(page([hiRes("t1"), track("t2", "Fine")]));
      const onSelect = setup();
      const tag = (await screen.findByText("Not playable on the speaker")).closest(".dlb-flac");
      expect(tag?.querySelector("svg")).not.toBeNull();
      expect(tag?.closest("li")).toHaveAttribute("data-unplayable", "true");
      expect(
        screen.getByRole("button", { name: "Save \u201cHi-Res\u201d as preset" })
      ).toBeEnabled();
      expect(screen.getByRole("button", { name: "Save \u201cFine\u201d as preset" })).toBeEnabled();
      await userEvent.click(
        screen.getByRole("button", { name: "Save \u201cHi-Res\u201d as preset" })
      );
      // Only a hint: another speaker model may play it, so the user is not stopped.
      expect(onSelect).toHaveBeenCalled();
    });

    it("explains the FLAC limit once in a warning notice below the list", async () => {
      vi.mocked(api.browseDlna).mockResolvedValue(page([hiRes("t1"), hiRes("t3")]));
      setup();
      const notice = await screen.findByText(/plays FLAC only as 8-bit or 16-bit stereo/);
      expect(notice.closest(".wz-status--warning")).not.toBeNull();
    });

    it("shows no notice when every track plays", async () => {
      vi.mocked(api.browseDlna).mockResolvedValue(page([track("t2", "Fine")]));
      setup();
      await screen.findByText("Fine");
      expect(screen.queryByText(/plays FLAC only/)).not.toBeInTheDocument();
    });
  });

  describe("folders the speaker cannot play", () => {
    const album = (id: string, title: string, count?: number): api.DlnaItem => ({
      ...folderItem(id, title),
      media_class: "object.container.album.musicAlbum",
      child_count: count,
      album_art_url: "http://nas.example/a.jpg",
    });
    const hiRes = (id: string, title = "Hi-Res"): api.DlnaItem => ({
      ...track(id, title),
      protocol_info: "http-get:*:audio/flac:*",
      bits_per_sample: 24,
      sample_frequency: 96000,
    });
    const verdicts = (map: Record<string, api.FolderPlayability>) => ({
      folders: Object.entries(map).map(([object_id, playability]) => ({
        object_id,
        playability,
      })),
    });
    const why = "The speaker cannot play hi-res FLAC (above 16-bit/48 kHz).";

    it("marks an album with only hi-res FLAC in the list and keeps its buttons", async () => {
      vi.mocked(api.browseDlna).mockResolvedValue(
        page([album("f1", "Hi Album", 13), album("f2", "Fine", 9), album("f3", "Odd")])
      );
      vi.mocked(api.getFolderPlayability).mockResolvedValue(
        verdicts({ f1: "unplayable", f2: "playable", f3: "unknown" })
      );
      setup({ playMode: true, onSaveAs: vi.fn() });
      const open = await screen.findByRole("button", { name: "Open folder Hi Album" });
      const row = open.closest("li") as HTMLElement;
      await waitFor(() => expect(row).toHaveAttribute("data-unplayable", "true"));
      const mark = within(row).getByText("Only hi-res FLAC");
      expect(mark.closest(".dlb-flac")?.querySelector("svg")).not.toBeNull();
      expect(within(row).getByText("13 tracks")).toBeInTheDocument();
      // Always visible, no disclosure: the reason sits in the row and describes the button.
      expect(within(row).getByText(why)).toBeVisible();
      expect(open).toHaveAccessibleDescription(`13 tracks · Only hi-res FLAC ${why}`);
      expect(open).toBeEnabled();
      expect(within(row).getByRole("button", { name: "Play Hi Album" })).toBeEnabled();
      expect(
        within(row).getByRole("button", { name: "Save \u201cHi Album\u201d as preset" })
      ).toBeEnabled();
      for (const name of ["Fine", "Odd"]) {
        const other = screen.getByRole("button", { name: `Open folder ${name}` }).closest("li");
        expect(other).not.toHaveAttribute("data-unplayable");
        expect(
          within(other as HTMLElement).getByRole("button", { name: `Play ${name}` })
        ).toBeEnabled();
      }
      expect(screen.getAllByText("Only hi-res FLAC")).toHaveLength(1);
      expect(api.getFolderPlayability).toHaveBeenCalledWith(
        "s1",
        ["f1", "f2", "f3"],
        expect.anything()
      );
    });

    it("marks an album without a known size with the warning alone", async () => {
      vi.mocked(api.browseDlna).mockResolvedValue(page([album("f1", "Hi Album")]));
      vi.mocked(api.getFolderPlayability).mockResolvedValue(verdicts({ f1: "unplayable" }));
      setup();
      const open = await screen.findByRole("button", { name: "Open folder Hi Album" });
      await waitFor(() => expect(open).toHaveAccessibleDescription(`Only hi-res FLAC ${why}`));
    });

    it("shows the rows unmarked until the answer arrives and when it fails", async () => {
      vi.mocked(api.browseDlna).mockResolvedValue(page([album("f1", "Hi Album", 3)]));
      vi.mocked(api.getFolderPlayability).mockRejectedValue(new Error("down"));
      setup();
      const open = await screen.findByRole("button", { name: "Open folder Hi Album" });
      await waitFor(() => expect(api.getFolderPlayability).toHaveBeenCalled());
      expect(open.closest("li")).not.toHaveAttribute("data-unplayable");
      expect(screen.queryByText("Only hi-res FLAC")).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Save \u201cHi Album\u201d as preset" })
      ).toBeEnabled();
    });

    it("asks once per loaded page and not for a page without folders", async () => {
      vi.mocked(api.browseDlna)
        .mockResolvedValueOnce(page([album("f1", "One"), track("t1", "Song")], true, 2))
        .mockResolvedValueOnce(page([track("t2", "Two")], true, 3))
        .mockResolvedValueOnce(page([album("f2", "Three")]));
      setup();
      await userEvent.click(await screen.findByRole("button", { name: "Load more" }));
      await screen.findByText("Two");
      await userEvent.click(screen.getByRole("button", { name: "Load more" }));
      await screen.findByRole("button", { name: "Open folder Three" });
      await waitFor(() => expect(api.getFolderPlayability).toHaveBeenCalledTimes(2));
      expect(api.getFolderPlayability).toHaveBeenNthCalledWith(1, "s1", ["f1"], expect.anything());
      expect(api.getFolderPlayability).toHaveBeenNthCalledWith(2, "s1", ["f2"], expect.anything());
    });

    it("marks the open album's whole-folder entry when every track is hi-res FLAC", async () => {
      vi.mocked(api.browseDlna).mockImplementation(async (_s, objectId) => {
        if (objectId === "f1") return page([hiRes("t1"), hiRes("t2", "Two")]);
        if (objectId === "f2") return page([hiRes("t3"), track("t4", "Fine")]);
        return page([album("f1", "Hi Album"), album("f2", "Mixed")]);
      });
      setup({ playMode: true, onSaveAs: vi.fn() });
      await userEvent.click(await screen.findByRole("button", { name: "Open folder Hi Album" }));
      await screen.findByText("Two");
      expect(screen.getByText("Whole folder · 2 tracks")).toBeInTheDocument();
      const play = screen.getByRole("button", { name: "Play folder: Hi Album" });
      expect(play).toBeEnabled();
      const head = play.closest(".dlb-row--folder") as HTMLElement;
      expect(head).toHaveAttribute("data-unplayable", "true");
      expect(within(head).getByText("Only hi-res FLAC")).toBeInTheDocument();
      expect(within(head).getByText(why)).toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: "Up" }));
      await userEvent.click(await screen.findByRole("button", { name: "Open folder Mixed" }));
      await screen.findByText("Fine");
      expect(screen.getByRole("button", { name: "Play folder: Mixed" })).toBeEnabled();
      expect(screen.queryByText("Only hi-res FLAC")).not.toBeInTheDocument();
    });

    it("asks the server about the open album when not all of its tracks are loaded", async () => {
      vi.mocked(api.browseDlna).mockImplementation(async (_s, objectId) => {
        if (objectId === "f1") return page([hiRes("t1")], true, 1);
        return page([album("f1", "Hi Album")]);
      });
      vi.mocked(api.getFolderPlayability).mockImplementation(async (_s, ids) =>
        verdicts(Object.fromEntries(ids.map((id) => [id, "unplayable"])))
      );
      setup({ playMode: true });
      await userEvent.click(await screen.findByRole("button", { name: "Open folder Hi Album" }));
      await screen.findByText("Hi-Res");
      const play = screen.getByRole("button", { name: "Play folder: Hi Album" });
      await waitFor(() =>
        expect(play.closest(".dlb-row--folder")).toHaveAttribute("data-unplayable", "true")
      );
      expect(play).toBeEnabled();
      expect(api.getFolderPlayability).toHaveBeenCalledWith("s1", ["f1"], expect.anything());
    });
  });

  describe("paged folder", () => {
    it("says how many entries are loaded of the total while more can be loaded", async () => {
      vi.mocked(api.browseDlna).mockResolvedValue({
        ...page([track("t1", "One"), track("t2", "Two")], true),
        total_matches: 128,
      });
      setup();
      const line = await screen.findByText("2 of 128 entries loaded");
      expect(line.closest("[aria-live]")).toHaveAttribute("aria-live", "polite");
    });

    it("says nothing when the server names no total or everything is loaded", async () => {
      vi.mocked(api.browseDlna).mockResolvedValue(page([track("t1", "One")], true));
      setup();
      await screen.findByText("One");
      expect(screen.queryByText(/entries loaded/)).not.toBeInTheDocument();
    });
  });

  describe("whole folder entry", () => {
    const entry = (title: string) =>
      screen.queryByRole("button", {
        name: `Save the whole folder \u201c${title}\u201d as preset`,
      });
    const nested = () =>
      vi.mocked(api.browseDlna).mockImplementation(async (_s, objectId) => {
        if (objectId === "f1") return page([folderItem("f2", "Album")]);
        if (objectId === "f2")
          return page([
            folderItem("f3", "Bonus"),
            { ...track("t1", "Song"), album_art_url: "http://nas.example/a.jpg" },
          ]);
        return page([folderItem("f1", "Rock"), track("t0", "Loose")]);
      });

    it("shows only in a folder with tracks below the root and selects that folder", async () => {
      nested();
      const onSelect = setup();
      await screen.findByText("Loose");
      expect(entry("Nas")).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Open folder Rock" }));
      await screen.findByRole("button", { name: "Open folder Album" });
      expect(entry("Rock")).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Open folder Album" }));
      await screen.findByText("Song");
      // Name and "N tracks" stacked in one column right of the folder icon
      expect(screen.getByText("Whole folder · 1 track")).toBeInTheDocument();
      await userEvent.click(
        screen.getByRole("button", { name: "Save the whole folder \u201cAlbum\u201d as preset" })
      );
      expect(onSelect).toHaveBeenCalledWith(
        {
          id: "f2",
          parent_id: "f1",
          title: "Album",
          is_container: true,
          album_art_url: "http://nas.example/a.jpg",
        },
        "f1"
      );
    });

    it("hides while a filter text is entered and is disabled while busy", async () => {
      nested();
      vi.mocked(api.getDlnaObjectPath).mockResolvedValue({
        server_id: "s1",
        server_name: "Nas",
        object_id: "f2",
        title: "Album",
        is_container: true,
        path: [],
      });
      setup({ startObjectId: "f2", busy: true });
      await screen.findByText("Song");
      await waitFor(() => expect(entry("Album")).toBeDisabled());
      await userEvent.type(screen.getByRole("searchbox"), "so");
      expect(entry("Album")).not.toBeInTheDocument();
    });

    it("labels the list below it as the folder's contents and hides the label with it", async () => {
      nested();
      setup();
      await screen.findByText("Loose");
      expect(screen.queryByText("Contents")).not.toBeInTheDocument();
      expect(screen.getByRole("list")).not.toHaveAccessibleName();
      await userEvent.click(screen.getByRole("button", { name: "Open folder Rock" }));
      await userEvent.click(await screen.findByRole("button", { name: "Open folder Album" }));
      await screen.findByText("Song");
      expect(entry("Album")).toBeInTheDocument();
      expect(screen.getByRole("list", { name: "Contents" })).toBeInTheDocument();
      await userEvent.type(screen.getByRole("searchbox"), "so");
      expect(entry("Album")).not.toBeInTheDocument();
      expect(screen.queryByText("Contents")).not.toBeInTheDocument();
      expect(screen.getByRole("list")).not.toHaveAccessibleName();
    });
  });

  describe("library search", () => {
    const box = () => screen.getByRole("searchbox", { name: "Search the library" });
    const library = () => userEvent.click(screen.getByRole("button", { name: "Whole library" }));
    const hit = (id: string, title: string, parent: string): api.DlnaItem => ({
      ...track(id, title),
      parent_id: parent,
      artist: "The Band",
      album: "Live",
    });

    it("searches the whole library after 300 ms and at least 2 characters", async () => {
      twoLevels();
      vi.mocked(api.searchDlna).mockResolvedValue(results([hit("h1", "Hit", "f9")]));
      setup();
      await userEvent.click(await screen.findByRole("button", { name: "Open folder Rock" }));
      await screen.findByText("Inside");
      await library();
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        fireEvent.change(box(), { target: { value: "h" } });
        expect(screen.getByText("Enter at least 2 characters.")).toBeInTheDocument();
        await vi.advanceTimersByTimeAsync(1000);
        expect(api.searchDlna).not.toHaveBeenCalled();
        fireEvent.change(box(), { target: { value: " hi " } });
        await vi.advanceTimersByTimeAsync(299);
        expect(api.searchDlna).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
      } finally {
        vi.useRealTimers();
      }
      await waitFor(() =>
        expect(api.searchDlna).toHaveBeenCalledWith("s1", "hi", expect.anything())
      );
      expect(await screen.findByText("Hit")).toBeInTheDocument();
      expect(screen.getByText("The Band · Live")).toBeInTheDocument();
      expect(screen.getByText("Results for “hi”: 1")).toBeInTheDocument();
      expect(screen.queryByText("Inside")).not.toBeInTheDocument();
      expect(
        screen.queryByText("More hits available – refine your search.")
      ).not.toBeInTheDocument();
      expect(screen.queryByText("Not every field answered in time.")).not.toBeInTheDocument();
    });

    it("cut-off hit lines keep their whole text as tooltip; a folder hit has no chevron (T129)", async () => {
      twoLevels();
      const album: api.DlnaItem = {
        ...folderItem("a1", "All I Want for Christmas Is You (Deluxe Edition)"),
        album_art_url: "http://nas/art.jpg",
      };
      vi.mocked(api.searchDlna).mockResolvedValue(
        results([album, hit("h1", "MTV Allstars - Abrakadabra", "f9")])
      );
      const { container } = setupWithContainer();
      await userEvent.click(await screen.findByRole("button", { name: "Open folder Rock" }));
      await screen.findByText("Inside");
      await library();
      await userEvent.type(box(), "all");
      const where = await screen.findByText("The Band · Live");
      expect(where).toHaveAttribute("title", "The Band · Live");
      expect(screen.getByText("MTV Allstars - Abrakadabra")).toHaveAttribute(
        "title",
        "MTV Allstars - Abrakadabra"
      );
      const open = screen.getByRole("button", { name: `Open folder ${album.title}` });
      expect(within(open).getByText(album.title)).toHaveAttribute("title", album.title);
      // one media column (the cover) and no chevron squeezing the name
      expect(open.querySelectorAll("img.dlb-cover, .dlb-kind")).toHaveLength(1);
      expect(container.querySelector(".dlb-chev")).toBeNull();
    });

    it("switching back to this folder filters it without another search", async () => {
      twoLevels();
      vi.mocked(api.searchDlna).mockResolvedValue(results([hit("h1", "Hit", "f9")]));
      setup();
      await userEvent.click(await screen.findByRole("button", { name: "Open folder Rock" }));
      await screen.findByText("Inside");
      await library();
      await userEvent.type(box(), "ins");
      await waitFor(() => expect(api.searchDlna).toHaveBeenCalledTimes(1));
      await userEvent.click(screen.getByRole("button", { name: "This folder" }));
      expect(screen.getByRole("searchbox", { name: "Filter this folder" })).toHaveValue("ins");
      expect(screen.getByText("Inside")).toBeInTheDocument();
      expect(screen.queryByText("Hit")).not.toBeInTheDocument();
      expect(api.searchDlna).toHaveBeenCalledTimes(1);
    });

    it("cancels a superseded search", async () => {
      const signals: AbortSignal[] = [];
      vi.mocked(api.searchDlna).mockImplementation((_s, _q, signal) => {
        if (signal) signals.push(signal);
        return new Promise(() => {});
      });
      vi.mocked(api.browseDlna).mockResolvedValue(page([track("t1", "Song")]));
      setup();
      await screen.findByText("Song");
      await library();
      await userEvent.type(box(), "ab");
      expect(await screen.findByText("Searching")).toBeInTheDocument();
      await userEvent.type(box(), "c");
      await waitFor(() => expect(signals).toHaveLength(2));
      expect(signals[0]!.aborted).toBe(true);
    });

    it("saves a result with its own parent id", async () => {
      vi.mocked(api.browseDlna).mockResolvedValue(page([track("t1", "Song")]));
      vi.mocked(api.searchDlna).mockResolvedValue(results([hit("h1", "Hit", "f9")]));
      const onSelect = setup();
      await screen.findByText("Song");
      await library();
      await userEvent.type(box(), "hit");
      await userEvent.click(
        await screen.findByRole("button", { name: "Save \u201cHit\u201d as preset" })
      );
      expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: "h1" }), "f9");
    });

    describe("folders among the results", () => {
      const pathOf = (object_id: string, title: string): api.DlnaObjectPath => ({
        server_id: "s1",
        server_name: "Nas",
        object_id,
        title,
        is_container: true,
        path: [{ object_id: "m", title: "Music" }],
      });

      it("opens a folder, hides the results at once and goes back to them without a new search", async () => {
        let resolveFolder: (p: api.DlnaBrowsePage) => void = () => {};
        vi.mocked(api.browseDlna).mockImplementation((_s, objectId) =>
          objectId === "fa"
            ? new Promise((r) => (resolveFolder = r))
            : Promise.resolve(page([track("t1", "Song")]))
        );
        vi.mocked(api.getDlnaObjectPath).mockResolvedValue(pathOf("fa", "Mariah Carey"));
        vi.mocked(api.searchDlna).mockResolvedValue(
          results([
            { ...folderItem("fa", "Mariah Carey"), parent_id: "m" },
            { ...folderItem("fb", "Mariah Carey Live"), parent_id: "m" },
            hit("h1", "Hero", "fa"),
          ])
        );
        const { container } = setupWithContainer();
        let top = 0;
        container.style.overflowY = "auto";
        Object.defineProperty(container, "scrollTop", {
          configurable: true,
          get: () => top,
          set: (v: number) => (top = v),
        });
        await screen.findByText("Song");
        await library();
        await userEvent.type(box(), "mariah");
        // The select button stays next to the folder name that opens it.
        expect(
          await screen.findByRole("button", { name: "Save \u201cMariah Carey\u201d as preset" })
        ).toBeEnabled();
        top = 240;
        await userEvent.click(screen.getByRole("button", { name: "Open folder Mariah Carey" }));
        expect(screen.queryByText("Hero")).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Search results" })).toBeInTheDocument();
        resolveFolder(page([track("t2", "Inside")]));
        expect(await screen.findByText("Inside")).toBeInTheDocument();
        expect(
          await screen.findByText("Mariah Carey", { selector: "[aria-current]" })
        ).toBeInTheDocument();
        expect(api.getDlnaObjectPath).toHaveBeenCalledWith("s1", "fa", expect.anything());
        expect(screen.getByRole("searchbox")).toHaveValue("");

        top = 0;
        await userEvent.click(screen.getByRole("button", { name: "Search results" }));
        expect(box()).toHaveValue("mariah");
        expect(screen.getByText("Hero")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Open folder Mariah Carey" })).toHaveFocus();
        expect(top).toBe(240);
        // The folder that was opened from here is marked, in words and with an icon.
        const opened = screen.getByRole("button", { name: "Open folder Mariah Carey" });
        expect(within(opened.closest("li") as HTMLElement).getByText("Last opened")).toBeVisible();
        expect(screen.queryByRole("button", { name: "Search results" })).not.toBeInTheDocument();
        await new Promise((r) => setTimeout(r, 400));
        expect(api.searchDlna).toHaveBeenCalledTimes(1);
      });

      it("offers one level up next to the way back, and the way back stays", async () => {
        vi.mocked(api.browseDlna).mockImplementation((_s, objectId) =>
          Promise.resolve(
            {
              "0": page([track("t0", "Root song")]),
              m: page([folderItem("fa", "Mariah Carey")]),
              fa: page([track("t2", "Inside")]),
            }[objectId] ?? page([])
          )
        );
        vi.mocked(api.getDlnaObjectPath).mockResolvedValue(pathOf("fa", "Mariah Carey"));
        vi.mocked(api.searchDlna).mockResolvedValue(
          results([{ ...folderItem("fa", "Mariah Carey"), parent_id: "m" }])
        );
        setup();
        await screen.findByText("Root song");
        await library();
        await userEvent.type(box(), "mariah");
        await userEvent.click(
          await screen.findByRole("button", { name: "Open folder Mariah Carey" })
        );
        await screen.findByText("Inside");
        // One way back to the hits, one into the real parent folder; the arrow of the path is gone.
        expect(screen.getByRole("button", { name: "Search results" })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Up" })).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "One level up" }));
        await waitFor(() =>
          expect(api.browseDlna).toHaveBeenCalledWith("s1", "m", 0, undefined, expect.anything())
        );
        expect(
          await screen.findByRole("button", { name: "Open folder Mariah Carey" })
        ).toBeVisible();
        expect(screen.getByRole("button", { name: "Search results" })).toBeInTheDocument();
      });

      it("opening the folder that is already open closes the search", async () => {
        twoLevels();
        vi.mocked(api.getDlnaObjectPath).mockResolvedValue({ ...pathOf("f1", "Rock"), path: [] });
        vi.mocked(api.searchDlna).mockResolvedValue(results([folderItem("f1", "Rock")]));
        setup();
        await userEvent.click(await screen.findByRole("button", { name: "Open folder Rock" }));
        await screen.findByText("Inside");
        await library();
        await userEvent.type(box(), "rock");
        await userEvent.click(await screen.findByRole("button", { name: "Open folder Rock" }));
        expect(screen.getByText("Inside")).toBeInTheDocument();
        expect(screen.getByRole("searchbox")).toHaveValue("");
        expect(screen.getByRole("button", { name: "Search results" })).toBeInTheDocument();
      });

      it("a new search drops the way back to the old results", async () => {
        vi.mocked(api.browseDlna).mockResolvedValue(page([track("t1", "Song")]));
        vi.mocked(api.getDlnaObjectPath).mockResolvedValue(pathOf("fa", "Mariah Carey"));
        vi.mocked(api.searchDlna).mockResolvedValue(results([folderItem("fa", "Mariah Carey")]));
        setup();
        await screen.findByText("Song");
        await library();
        await userEvent.type(box(), "mariah");
        await userEvent.click(
          await screen.findByRole("button", { name: "Open folder Mariah Carey" })
        );
        await userEvent.type(box(), "hero");
        await userEvent.clear(box());
        expect(screen.queryByRole("button", { name: "Search results" })).not.toBeInTheDocument();
      });
    });

    it("notes more hits and fields that did not answer, without paging", async () => {
      vi.mocked(api.browseDlna).mockResolvedValue(page([track("t1", "Song")]));
      vi.mocked(api.searchDlna).mockResolvedValue(
        results([hit("h1", "One", "f9")], { more_hits: true, partial: true })
      );
      setup();
      await screen.findByText("Song");
      await library();
      await userEvent.type(box(), "hit");
      expect(await screen.findByText("One")).toBeInTheDocument();
      expect(screen.getByText("More hits available – refine your search.")).toBeInTheDocument();
      expect(screen.getByText("Not every field answered in time.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
      expect(api.searchDlna).toHaveBeenCalledTimes(1);
    });

    it("says when nothing matches and returns to the folder when cleared", async () => {
      vi.mocked(api.browseDlna).mockResolvedValue(page([track("t1", "Song")]));
      setup();
      await screen.findByText("Song");
      await library();
      await userEvent.type(box(), "zz");
      expect(await screen.findByText("No results.")).toBeInTheDocument();
      expect(screen.queryByText("Song")).not.toBeInTheDocument();
      await userEvent.clear(box());
      expect(screen.getByText("Song")).toBeInTheDocument();
    });

    it("shows an error with retry for other failures", async () => {
      vi.mocked(api.browseDlna).mockResolvedValue(page([track("t1", "Song")]));
      vi.mocked(api.searchDlna)
        .mockRejectedValueOnce(new ApiError("x", { status: 503 }))
        .mockResolvedValue(results([hit("h1", "Hit", "f9")]));
      setup();
      await screen.findByText("Song");
      await library();
      await userEvent.type(box(), "hit");
      expect(await screen.findByRole("alert")).toHaveTextContent("The search failed.");
      await userEvent.click(screen.getByRole("button", { name: "Retry" }));
      expect(await screen.findByText("Hit")).toBeInTheDocument();
    });

    it.each([
      [409, "dlna_search_unsupported"],
      [404, "dlna_object_not_found"],
      [504, "dlna_server_timeout"],
      [502, "dlna_upstream_error"],
    ])("falls back to the folder filter after a %i %s search answer", async (status, code) => {
      vi.mocked(api.browseDlna).mockResolvedValue(
        page([track("t1", "Hit me"), track("t2", "Ballad")])
      );
      vi.mocked(api.searchDlna).mockRejectedValue(new ApiError("x", { status, code }));
      setup();
      await screen.findByText("Ballad");
      await library();
      await userEvent.type(box(), "hit");
      expect(await screen.findByText(NOTE)).toBeInTheDocument();
      const filter = screen.getByRole("searchbox", { name: "Filter this folder" });
      expect(filter).toHaveValue("hit");
      expect(screen.getByText("Hit me")).toBeInTheDocument();
      expect(screen.queryByText("Ballad")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Whole library" })).toHaveAttribute(
        "aria-disabled",
        "true"
      );
      expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
      const calls = vi.mocked(api.searchDlna).mock.calls.length;
      await userEvent.type(filter, "x");
      await new Promise((r) => setTimeout(r, 400));
      expect(api.searchDlna).toHaveBeenCalledTimes(calls);
    });

    it("remembers a failed search per server across a remount", async () => {
      vi.mocked(api.browseDlna).mockResolvedValue(page([track("t1", "Song")]));
      vi.mocked(api.searchDlna).mockRejectedValue(
        new ApiError("x", { status: 504, code: "dlna_server_timeout" })
      );
      const client = new QueryClient();
      const view = (serverId: string) => (
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <DlnaBrowser key={serverId} serverId={serverId} serverName="Nas" onSelect={vi.fn()} />
          </MemoryRouter>
        </QueryClientProvider>
      );
      const first = render(view("s1"));
      await screen.findByText("Song");
      await library();
      await userEvent.type(box(), "so");
      expect(await screen.findByText(NOTE)).toBeInTheDocument();
      first.unmount();

      const again = render(view("s1"));
      await screen.findByText("Song");
      expect(screen.getByRole("searchbox", { name: "Filter this folder" })).toBeInTheDocument();
      expect(screen.getByText(NOTE)).toBeInTheDocument();

      again.rerender(view("s2"));
      await screen.findByText("Song");
      expect(screen.getByRole("button", { name: "Whole library" })).not.toHaveAttribute(
        "aria-disabled"
      );
    });
  });

  it("select buttons keep their accessible name and carry the icon for phone width", async () => {
    vi.mocked(api.browseDlna).mockResolvedValue(page([track("t1", "Song")]));
    setup();
    const button = await screen.findByRole("button", { name: "Save \u201cSong\u201d as preset" });
    expect(button.querySelector("svg")).toBeInTheDocument();
    expect(button).toHaveTextContent("Save");
    expect(button).toHaveAttribute("title", "Save \u201cSong\u201d as preset");
  });

  it("preset mode names the slot in the save button of every row", async () => {
    vi.mocked(api.browseDlna).mockResolvedValue(
      page([folderItem("f1", "Rock"), track("t1", "Song")])
    );
    setup({ presetNumber: 4 });
    const button = await screen.findByRole("button", { name: "Save \u201cSong\u201d to preset 4" });
    expect(button).toHaveTextContent("Save");
    expect(button).toHaveClass("btn-secondary");
  });

  describe("library search off (stored status)", () => {
    const status = (state: string, extra: Record<string, unknown> = {}) => ({
      state,
      enabled: state === "ok",
      user_choice: null,
      probed_at: "2026-11-29T10:00:00Z",
      error_code: null,
      failed_at: "2026-11-29T10:00:00Z",
      timeout_seconds: 3,
      ...extra,
    });
    const setupWith = (st: ReturnType<typeof status>) => {
      vi.mocked(api.browseDlna).mockResolvedValue(page([track("t1", "Song")]));
      const client = new QueryClient();
      client.setQueryData(["dlna", "searchStatus", "s1"], st);
      render(
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <DlnaBrowser serverId="s1" serverName="Nas" onSelect={vi.fn()} />
          </MemoryRouter>
        </QueryClientProvider>
      );
    };

    it.each([
      ["autoSlow", "No answer within 3 seconds when tested on"],
      ["autoError", "The server reported an error when tested on"],
      ["runtime", "The last search did not answer."],
      ["userOff", "You switched it off in Settings."],
    ])("keeps a disabled library scope and explains %s", async (state, reason) => {
      setupWith(status(state));
      await screen.findByText("Song");
      const libraryButton = screen.getByRole("button", { name: "Whole library" });
      const folder = screen.getByRole("button", { name: "This folder" });
      expect(libraryButton).toHaveAttribute("aria-disabled", "true");
      expect(libraryButton).not.toBeDisabled();
      expect(folder).toHaveAttribute("aria-pressed", "true");
      await userEvent.click(libraryButton);
      expect(libraryButton).toHaveAttribute("aria-pressed", "false");
      expect(folder).toHaveAttribute("aria-pressed", "true");
      const note = screen.getByRole("note");
      expect(libraryButton).toHaveAttribute("aria-describedby", note.id);
      expect(note).toHaveTextContent("Library search is switched off");
      expect(note).toHaveTextContent(reason);
      expect(within(note).getByRole("link", { name: "Change in Settings" })).toHaveAttribute(
        "href",
        "/settings#st-dlna-s1"
      );
    });

    it("shows a plain note without scope group or link on a server without search", async () => {
      setupWith(status("unsupported"));
      await screen.findByText("Song");
      expect(screen.queryByRole("button", { name: "Whole library" })).not.toBeInTheDocument();
      const note = screen.getByRole("note");
      expect(note).toHaveTextContent("No search available");
      expect(note).toHaveTextContent("This server does not offer a search.");
      expect(within(note).queryByRole("link")).toBeNull();
    });

    it("shows no note while the library search is on", async () => {
      setupWith(status("ok"));
      await screen.findByText("Song");
      expect(screen.queryByRole("note")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Whole library" })).not.toHaveAttribute(
        "aria-disabled"
      );
    });
  });
});
