import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import AlbumViewButton from "../../src/components/dlna/AlbumViewButton";
import DlnaBrowser from "../../src/components/dlna/DlnaBrowser";
import * as api from "../../src/api/dlna";
import { ApiError } from "../../src/api/types";

vi.mock("../../src/api/dlna");

const emptyPage = (objectId = "0"): api.DlnaBrowsePage => ({
  server_id: "s1",
  object_id: objectId,
  items: [],
  starting_index: 0,
  number_returned: 0,
  total_matches: null,
  next_index: 0,
  has_more: false,
});

describe("AlbumViewButton", () => {
  beforeEach(() => vi.resetAllMocks());

  it("does not call the endpoint on mount", () => {
    render(<AlbumViewButton serverId="s1" folderId="0" onOpen={vi.fn()} />);
    expect(api.getAlbumRoot).not.toHaveBeenCalled();
  });

  it("album button says where it goes: its name as tooltip and an album icon, not a folder (T130)", () => {
    const { container } = render(<AlbumViewButton serverId="s1" folderId="0" onOpen={vi.fn()} />);
    const button = screen.getByRole("button", { name: "Go to all albums" });
    expect(button).toHaveAttribute("title", "Go to all albums");
    // the album icon: a sleeve with its disc (circle), unlike the folder icon of the rows
    expect(container.querySelector("svg circle")).not.toBeNull();
  });

  it("album button opens the album root", async () => {
    vi.mocked(api.getAlbumRoot).mockResolvedValue("albums");
    const onOpen = vi.fn();
    render(<AlbumViewButton serverId="s1" folderId="0" onOpen={onOpen} />);
    await userEvent.click(screen.getByRole("button", { name: "Go to all albums" }));
    expect(onOpen).toHaveBeenCalledWith("albums");
  });

  it("album button shows a busy state during the lookup", async () => {
    let resolve: (id: string | null) => void = () => {};
    vi.mocked(api.getAlbumRoot).mockReturnValue(new Promise((r) => (resolve = r)));
    const onOpen = vi.fn();
    const { container } = render(<AlbumViewButton serverId="s1" folderId="0" onOpen={onOpen} />);
    const button = screen.getByRole("button", { name: "Go to all albums" });
    await userEvent.click(button);
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toHaveFocus();
    await userEvent.click(button);
    expect(api.getAlbumRoot).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".spinner-small")).not.toBeNull();
    resolve("albums");
    await vi.waitFor(() => expect(onOpen).toHaveBeenCalledWith("albums"));
    expect(button).not.toHaveAttribute("aria-disabled");
  });

  it("album button stays, locked and with the reason, when there is no album root", async () => {
    vi.mocked(api.getAlbumRoot).mockResolvedValue(null);
    const onOpen = vi.fn();
    const onNone = vi.fn();
    render(<AlbumViewButton serverId="s1" folderId="0" onOpen={onOpen} onNone={onNone} />);
    const button = screen.getByRole("button", { name: "Go to all albums" });
    await userEvent.click(button);
    expect(onOpen).not.toHaveBeenCalled();
    expect(onNone).toHaveBeenCalledTimes(1);
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAttribute("title", "This server has no album folder.");
    await userEvent.click(button);
    expect(api.getAlbumRoot).toHaveBeenCalledTimes(1);
  });
});

describe("DlnaBrowser album view", () => {
  beforeEach(() => vi.resetAllMocks());

  const setup = () =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <DlnaBrowser serverId="s1" serverName="Nas" onSelect={vi.fn()} />
      </QueryClientProvider>
    );

  it("album view button jumps to the album folder", async () => {
    vi.mocked(api.getAlbumRoot).mockResolvedValue("albums");
    vi.mocked(api.getDlnaObjectPath).mockResolvedValue({
      server_id: "s1",
      server_name: "Nas",
      object_id: "albums",
      title: "Albums",
      is_container: true,
      path: [],
    });
    vi.mocked(api.browseDlna).mockResolvedValue(emptyPage());
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "Go to all albums" }));
    expect(await screen.findByText("Albums", { selector: "[aria-current]" })).toBeInTheDocument();
    // The album folder is browsed directly, not the root again.
    expect(api.browseDlna).toHaveBeenLastCalledWith(
      "s1",
      "albums",
      0,
      undefined,
      expect.anything()
    );
    expect(api.browseDlna).toHaveBeenCalledTimes(2);
  });

  it("folder loading, then album view: only the album lookup shows as loading", async () => {
    vi.mocked(api.browseDlna).mockReturnValue(new Promise(() => {}));
    vi.mocked(api.getAlbumRoot).mockReturnValue(new Promise(() => {}));
    setup();
    expect(await screen.findByText("Loading folder")).toBeInTheDocument();
    const album = screen.getByRole("button", { name: "Go to all albums" });
    expect(album).not.toBeDisabled();

    await userEvent.click(album);

    expect(album).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText("Loading folder")).not.toBeInTheDocument();
  });

  it("album view loading, then a breadcrumb: the album lookup is cancelled", async () => {
    const folder: api.DlnaItem = { id: "a", parent_id: "0", title: "A", is_container: true };
    vi.mocked(api.browseDlna).mockImplementation(async (_s, objectId) =>
      objectId === "0" ? { ...emptyPage(), items: [folder], number_returned: 1 } : emptyPage("a")
    );
    vi.mocked(api.getAlbumRoot).mockImplementation(
      (_s, signal) =>
        new Promise((_, reject) =>
          signal?.addEventListener("abort", () => reject(new DOMException("", "AbortError")))
        )
    );
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "Open folder A" }));
    const album = screen.getByRole("button", { name: "Go to all albums" });
    await userEvent.click(album);
    expect(album).toHaveAttribute("aria-busy", "true");

    await userEvent.click(screen.getByRole("button", { name: "Nas" }));

    const signal = vi.mocked(api.getAlbumRoot).mock.calls[0]![1];
    expect(signal?.aborted).toBe(true);
    await waitFor(() => expect(album).not.toHaveAttribute("aria-busy"));
    expect(album).not.toBeDisabled();
    // A superseded lookup is no failure.
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("failed album lookup: shows the error and keeps the button usable", async () => {
    vi.mocked(api.browseDlna).mockResolvedValue(emptyPage());
    vi.mocked(api.getAlbumRoot).mockRejectedValue(
      new ApiError("timeout", { status: 504, code: "dlna_server_timeout" })
    );
    setup();
    const album = await screen.findByRole("button", { name: "Go to all albums" });
    await userEvent.click(album);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The server did not answer. Try again."
    );
    expect(album).not.toBeDisabled();
  });
});
