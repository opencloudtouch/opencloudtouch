import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import DlnaBrowser from "../../src/components/dlna/DlnaBrowser";
import * as api from "../../src/api/dlna";
import { registerDlnaI18n } from "./helpers/dlnaI18n";

vi.mock("../../src/api/dlna");
registerDlnaI18n();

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
const page = (items: api.DlnaItem[], has_more = false): api.DlnaBrowsePage => ({
  server_id: "s1",
  object_id: "0",
  items,
  starting_index: 0,
  number_returned: items.length,
  total_matches: null,
  next_index: items.length,
  has_more,
});

function setup(props: Partial<React.ComponentProps<typeof DlnaBrowser>> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <DlnaBrowser serverId="s1" serverName="Nas" onSelect={vi.fn()} {...props} />
    </QueryClientProvider>
  );
}

/** The browser's one live region: mounted with the browser, before any text changes. */
const status = () => document.querySelector<HTMLElement>(".dlb-status")!;

describe("DlnaBrowser status announcements", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    sessionStorage.clear();
  });

  it("is mounted from the start as a polite status without aria-busy", () => {
    vi.mocked(api.browseDlna).mockReturnValue(new Promise(() => {}));
    setup();
    const s = status();
    expect(s).not.toBeNull();
    expect(s).toHaveRole("status");
    expect(s).toHaveAttribute("aria-live", "polite");
    expect(s).not.toHaveAttribute("aria-busy");
    expect(s).toHaveTextContent("Loading folder");
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it("announces the folder name and its entry count after navigation, in the same region", async () => {
    vi.mocked(api.browseDlna)
      .mockResolvedValueOnce(page([folderItem("f1", "Rock"), track("t0", "Intro")]))
      .mockResolvedValueOnce(page([track("t1", "One"), track("t2", "Two"), track("t3", "Three")]));
    setup();
    await screen.findByText("Intro");
    const region = status();
    expect(region).toHaveTextContent("Nas: 2 entries");
    await userEvent.click(screen.getByRole("button", { name: "Open folder Rock" }));
    await screen.findByText("Three");
    expect(status()).toBe(region);
    await waitFor(() => expect(region).toHaveTextContent("Rock: 3 entries"));
  });

  it("announces the loaded pages and that more entries are available", async () => {
    vi.mocked(api.browseDlna)
      .mockResolvedValueOnce(page([track("t1", "One")], true))
      .mockResolvedValueOnce(page([track("t2", "Two")]));
    setup();
    await screen.findByText("One");
    expect(status()).toHaveTextContent("Nas: 1 entry Page 1 loaded, more entries available.");
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    await screen.findByText("Two");
    await waitFor(() => expect(status()).toHaveTextContent("Nas: 2 entries All 2 pages loaded."));
  });

  it("announces the filter result count", async () => {
    vi.mocked(api.browseDlna).mockResolvedValue(
      page([track("t1", "Rock song"), track("t2", "Rock ballad"), track("t3", "Jazz")])
    );
    setup();
    await screen.findByText("Jazz");
    const box = screen.getByRole("searchbox");
    await userEvent.type(box, "rock");
    await waitFor(() => expect(status()).toHaveTextContent("2 entries match the filter."));
    await userEvent.clear(box);
    await userEvent.type(box, "jazz");
    await waitFor(() => expect(status()).toHaveTextContent("1 entry matches the filter."));
    await userEvent.clear(box);
    await userEvent.type(box, "blues");
    await waitFor(() => expect(status()).toHaveTextContent("0 entries match the filter."));
  });
});

describe("DlnaBrowser row actions", () => {
  beforeEach(() => vi.resetAllMocks());

  it("has no primary button per row in play mode", async () => {
    vi.mocked(api.browseDlna).mockResolvedValue(page([track("t1", "One"), track("t2", "Two")]));
    setup({ playMode: true, onSaveAs: vi.fn() });
    const play = await screen.findByRole("button", { name: "Play One" });
    expect(play).not.toHaveClass("btn-primary");
    expect(document.querySelectorAll(".dlb-list .btn-primary")).toHaveLength(0);
  });
});
