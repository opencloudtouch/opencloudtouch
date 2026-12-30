/**
 * Acceptance of the UI audit, package W2: play dialog, radio search, station detail, DLNA.
 * The findings are named by their id (docs/testing, UA-…). Layout is checked in
 * tests/playwright/uiAudit.W2.spec.ts.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { ApiError } from "../../src/api/types";
import { MemoryRouter } from "react-router";
import * as dlnaApi from "../../src/api/dlna";
import DlnaPane from "../../src/components/dlna/DlnaPane";
import DlnaRemoveDialog from "../../src/components/dlna/DlnaRemoveDialog";
import DlnaServerList from "../../src/components/dlna/DlnaServerList";
import RadioSearch, { SlotPicker } from "../../src/components/RadioSearch";
import StationDetail from "../../src/components/StationDetail";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const detail = {
  uuid: "s1",
  name: "Radio One",
  url: "https://radio.example/live",
  homepage: "https://radio.example/start",
  favicon: null,
  tags: null,
  country: "Germany",
  codec: null,
  bitrate: null,
  provider: "tunein",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("station detail", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  const show = (props: Partial<React.ComponentProps<typeof StationDetail>> = {}) =>
    render(<StationDetail stationUuid="s1" onBack={vi.fn()} onSelect={vi.fn()} {...props} />);

  it.each(["www.radio.example", "", "javascript:alert(1)", null])(
    "shows no link and does not crash for the homepage %j (UA-017)",
    async (homepage) => {
      fetchMock.mockImplementation(async () => json({ ...detail, homepage }));
      show();
      expect(await screen.findByRole("heading", { name: "Radio One" })).toBeInTheDocument();
      expect(screen.queryByRole("link")).not.toBeInTheDocument();
    }
  );

  it("takes the focus at once and hands it to the station's name (UA-019)", async () => {
    let answer: (r: Response) => void = () => {};
    fetchMock.mockReturnValue(new Promise<Response>((r) => (answer = r)));
    const { container } = show();
    expect(container.querySelector(".sd")).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent("Loading...");
    answer(json(detail));
    expect(await screen.findByRole("heading", { name: "Radio One" })).toHaveFocus();
  });

  it("offers Retry for a failed load and repeats exactly that request (UA-076)", async () => {
    fetchMock.mockImplementationOnce(async () => json({}, 502));
    fetchMock.mockImplementation(async () => json(detail));
    show({ provider: "tunein" });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Station details");
    expect(alert).toHaveTextContent("Failed to load. Please try again.");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { name: "Radio One" })).toHaveFocus();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]![0]).toBe(fetchMock.mock.calls[0]![0]);
  });

  it("keeps the focus on Save while the save runs and saves once (UA-009)", async () => {
    fetchMock.mockImplementation(async () => json(detail));
    const onSelect = vi.fn();
    const props = { stationUuid: "s1", onBack: vi.fn(), onSelect };
    const { rerender } = render(<StationDetail {...props} />);
    const save = await screen.findByRole("button", { name: /Save/ });
    await userEvent.click(save);
    rerender(<StationDetail {...props} saving />);
    expect(save).toHaveFocus();
    expect(save).toHaveAttribute("aria-busy", "true");
    expect(save.querySelectorAll(".spinner-small")).toHaveLength(1);
    await userEvent.click(save);
    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(1));
  });
});

/** Answers of the search by query; everything else is a station detail. */
function mockSearch(
  answer: (url: URL, signal?: AbortSignal | null) => Response | Promise<Response>
) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    return url.pathname === "/api/radio/search" ? answer(url, init?.signal) : json(detail);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
const stations = (count: number, from = 0) =>
  Array.from({ length: count }, (_, i) => ({
    uuid: `s${from + i}`,
    name: `Station ${from + i}`,
    country: "Germany",
  }));
const field = () => screen.getByLabelText("Search term");
const type = (value: string) => fireEvent.change(field(), { target: { value } });

describe("radio search", () => {
  const show = (props: Partial<React.ComponentProps<typeof RadioSearch>> = {}) =>
    render(<RadioSearch isOpen onStationSelect={vi.fn()} onClose={vi.fn()} {...props} />);

  describe("with a fake clock", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());
    const pause = () => act(() => vi.advanceTimersByTimeAsync(500));

    it("keeps the loading line while a newer search runs (UA-078)", async () => {
      const answers: ((r: Response) => void)[] = [];
      mockSearch(
        (_url, signal) =>
          new Promise((resolve, reject) => {
            answers.push(resolve);
            signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError"))
            );
          })
      );
      show();
      type("rock");
      await pause();
      type("rocky");
      await pause();
      expect(answers).toHaveLength(2);
      expect(screen.getByText("Searching...")).toBeInTheDocument();
      expect(screen.queryByText("No stations found")).not.toBeInTheDocument();
      await act(async () => answers[1]!(json({ stations: [] })));
      expect(screen.queryByText("Searching...")).not.toBeInTheDocument();
      expect(screen.getByText("No stations found")).toBeInTheDocument();
    });

    it("asks for a second letter instead of reporting no stations (UA-082)", async () => {
      const fetchMock = mockSearch(() => json({ stations: [] }));
      show();
      type("a");
      await pause();
      expect(screen.getByText("Enter at least 2 characters to search.")).toBeInTheDocument();
      expect(screen.queryByText("No stations found")).not.toBeInTheDocument();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("says how many stations were found and lists them (UA-079)", async () => {
      mockSearch(() => json({ stations: stations(10) }));
      const { container } = show();
      const count = container.querySelector(".rs-results > output");
      expect(count).toBeEmptyDOMElement();
      type("station");
      await pause();
      expect(count).toHaveTextContent("10 stations");
      const list = within(screen.getByRole("region", { name: "Search results" })).getByRole("list");
      expect(within(list).getAllByRole("listitem")).toHaveLength(10);
    });

    it("offers to clear a search without hits (UA-126)", async () => {
      mockSearch(() => json({ stations: [] }));
      show();
      type("zzz");
      await pause();
      const box = screen.getByText("No stations found").closest(".ui-state")!;
      expect(box.querySelector("svg")).not.toBeNull();
      fireEvent.click(within(box as HTMLElement).getByRole("button", { name: "Clear search" }));
      expect(field()).toHaveValue("");
      expect(field()).toHaveFocus();
    });

    it("names the outage of the directory and repeats the search (UA-076)", async () => {
      let status = 502;
      const fetchMock = mockSearch(() =>
        status === 502
          ? json({ type: "bad_gateway", title: "Bad Gateway", status, detail: "x" }, status)
          : json({ stations: stations(1) })
      );
      vi.spyOn(console, "error").mockImplementation(() => {});
      show();
      type("station");
      await pause();
      const alert = screen.getByRole("alert");
      expect(alert).toHaveTextContent(
        "The station directory does not answer. Try again or choose the other source."
      );
      status = 200;
      fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
      expect(screen.getByRole("region", { name: "Search results" })).toHaveFocus();
      await pause();
      expect(screen.getByText("Station 0")).toBeInTheDocument();
      expect(String(fetchMock.mock.calls[1]![0])).toBe(String(fetchMock.mock.calls[0]![0]));
    });

    it("returns from the detail to the row and the place in the list (UA-019)", async () => {
      mockSearch(() => json({ stations: stations(10) }));
      show();
      type("station");
      await pause();
      screen.getByRole("region", { name: "Search results" }).scrollTop = 120;
      fireEvent.click(screen.getByText("Station 4"));
      await act(async () => {});
      fireEvent.click(screen.getByRole("button", { name: /Back/ }));
      expect(document.activeElement).toHaveTextContent("Station 4");
      expect(document.activeElement).toHaveClass("rs-open");
      expect(screen.getByRole("region", { name: "Search results" }).scrollTop).toBe(120);
    });

    it("skips the results to what follows them (UA-177)", async () => {
      mockSearch(() => json({ stations: stations(10) }));
      show({ hasExistingPreset: true, onDelete: vi.fn() });
      type("station");
      await pause();
      fireEvent.click(screen.getByRole("link", { name: "Skip results" }));
      expect(document.activeElement).toContainElement(
        screen.getByRole("button", { name: "Delete preset" })
      );
      expect(document.activeElement).not.toContainElement(screen.getByText("Station 0"));
    });

    it("has no skip link when nothing follows the results", async () => {
      mockSearch(() => json({ stations: stations(2) }));
      show();
      type("station");
      await pause();
      expect(screen.queryByRole("link", { name: "Skip results" })).not.toBeInTheDocument();
    });
  });

  it("shows a label for the search, also when it is filled (UA-077)", () => {
    mockSearch(() => json({ stations: [] }));
    show();
    type("rock");
    expect(field()).toHaveValue("rock");
    expect(screen.getByText("Search term")).toHaveClass("ui-label");
  });

  it("every icon-only button has a name and a tooltip (UA-074)", () => {
    mockSearch(() => json({ stations: [] }));
    const { container } = show();
    type("rock");
    const bare = [...container.querySelectorAll("button")].filter((b) => !b.textContent?.trim());
    expect(bare.map((b) => b.getAttribute("aria-label"))).toContain("Clear search field");
    for (const b of bare) expect(b.title).toBe(b.getAttribute("aria-label"));
  });
});

describe("saving a station", () => {
  const onStationSelect = vi.fn();
  const onClose = vi.fn();
  beforeEach(() => {
    onStationSelect.mockReset();
    onClose.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockSearch(() => json({ stations: stations(2) }));
  });
  const show = async (props: Partial<React.ComponentProps<typeof RadioSearch>> = {}) => {
    render(<RadioSearch isOpen onStationSelect={onStationSelect} onClose={onClose} {...props} />);
    type("station");
    return screen.findByText("Station 0", {}, { timeout: 1500 });
  };
  const slot = (n: number) => screen.getByRole("button", { name: new RegExp(`^Preset ${n},`) });

  it("opens the slot picker over the detail in play mode (UA-018)", async () => {
    onStationSelect.mockResolvedValue(undefined);
    const row = await show({ playOn: "Kitchen" });
    await userEvent.click(row);
    await userEvent.click(
      await screen.findByRole("button", { name: "Save “Radio One” as preset" })
    );
    await userEvent.click(slot(2));
    expect(onStationSelect).toHaveBeenCalledTimes(1);
    expect(onStationSelect).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Radio One" }),
      "tunein",
      2
    );
  });

  it("keeps the dialog with an inline error when a directory station cannot be saved (UA-081)", async () => {
    onStationSelect.mockRejectedValue(
      new ApiError("offline", { status: 503, code: "device_unreachable" })
    );
    await show({ presetNumber: 3 });
    const save = screen.getByRole("button", { name: "Save “Station 0” to preset 3" });
    await userEvent.click(save);
    expect(await screen.findByRole("alert")).toHaveTextContent("The device is not reachable.");
    expect(save).toHaveFocus();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    type("other");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the error above the actions of the detail (UA-081)", async () => {
    onStationSelect.mockRejectedValue(new Error("boom"));
    await userEvent.click(await show({ presetNumber: 3 }));
    await userEvent.click(await screen.findByRole("button", { name: /^Save/ }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The station could not be saved.");
    expect(alert.closest(".sd-notice")!.nextElementSibling).toHaveClass("sd-actions");
  });

  it("keeps the focus on the pressed button and saves once (UA-009)", async () => {
    let done: () => void = () => {};
    onStationSelect.mockReturnValue(new Promise<void>((r) => (done = r)));
    await show({ presetNumber: 3 });
    const save = screen.getByRole("button", { name: "Save “Station 0” to preset 3" });
    await userEvent.click(save);
    expect(save).toHaveFocus();
    expect(save).toHaveAttribute("aria-busy", "true");
    expect(document.querySelectorAll(".spinner-small, .wz-spinner")).toHaveLength(1);
    await userEvent.click(save);
    expect(onStationSelect).toHaveBeenCalledTimes(1);
    await act(async () => done());
  });

  it("says next to the fields why saving a stream is locked (UA-073)", async () => {
    await show({ presetNumber: 3 });
    await userEvent.click(screen.getByRole("radio", { name: "Stream" }));
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    expect(save).toHaveAccessibleDescription(
      "Enter the stream URL first. Enter a station name to save."
    );
    fireEvent.change(screen.getByLabelText("Stream URL", { selector: "input" }), {
      target: { value: "https://radio.example/live" },
    });
    expect(save).toHaveAccessibleDescription("Enter a station name to save.");
    fireEvent.change(screen.getByLabelText("Station name"), { target: { value: "Radio" } });
    expect(save).toBeEnabled();
    expect(save).not.toHaveAccessibleDescription();
    // the labels stay when the fields are filled (UA-077)
    expect(screen.getByLabelText("Station name")).toHaveValue("Radio");
    expect(screen.getByText("Logo URL (optional)")).toHaveClass("ui-label");
  });

  describe("slot picker (UA-080)", () => {
    const presets = { 1: { station_name: "A" }, 2: { station_name: "B" } };

    it("starts on the first empty slot and locks after the first pick", async () => {
      const onPick = vi.fn(() => new Promise<void>(() => {}));
      render(<SlotPicker title="X" presets={presets} onPick={onPick} onCancel={vi.fn()} />);
      expect(slot(3)).toHaveFocus();
      await userEvent.click(slot(2));
      await userEvent.click(slot(3));
      expect(onPick.mock.calls).toEqual([[2]]);
      expect(slot(2)).toHaveTextContent("Saving to preset 2 …");
      expect(document.querySelectorAll(".spinner-small")).toHaveLength(1);
    });

    it("stays until its save has ended, so it cannot close the picker of the next station", async () => {
      let end = () => {};
      const onCancel = vi.fn();
      const onPick = () => new Promise<void>((resolve) => (end = resolve));
      render(<SlotPicker title="X" presets={presets} onPick={onPick} onCancel={onCancel} />);
      await userEvent.click(slot(2));
      const cancel = screen.getByRole("button", { name: "Cancel" });
      expect(cancel).toHaveAttribute("aria-disabled", "true");
      await userEvent.click(cancel);
      fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true })); // Escape
      expect(onCancel).not.toHaveBeenCalled();
      await act(async () => end());
      await userEvent.click(cancel);
      expect(onCancel).toHaveBeenCalledTimes(1);
    });

    it("starts on the close button when every slot is taken", () => {
      const full = Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [n, { station_name: "A" }]));
      render(<SlotPicker title="X" presets={full} onPick={vi.fn()} onCancel={vi.fn()} />);
      expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
      expect(screen.getByRole("button", { name: "Cancel" })).toHaveAttribute("title", "Cancel");
    });

    it("closes after a failed save and leaves the error in the dialog", async () => {
      onStationSelect.mockRejectedValue(new Error("boom"));
      await show({ playOn: "Kitchen", presets });
      const save = screen.getByRole("button", { name: "Save “Station 1” as preset" });
      await userEvent.click(save);
      await userEvent.click(slot(4));
      expect(await screen.findByRole("alert")).toHaveTextContent("The station could not be saved.");
      expect(screen.queryByRole("dialog", { name: "Choose a preset" })).not.toBeInTheDocument();
      expect(save).toHaveFocus();
    });
  });
});

describe("play dock", () => {
  it.each([
    ["speaker_not_set_up", true],
    ["play_failed", false],
  ])("after %s the way to the setup shows: %s (UA-083)", async (code, shown) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).endsWith("/play")
          ? json({ type: "x", title: "x", status: 502, detail: "x", code }, 502)
          : json({ servers: [] })
      )
    );
    const onClose = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <RadioSearch
            isOpen
            onStationSelect={vi.fn()}
            onClose={onClose}
            deviceId="AB CD"
            playOn="Kitchen"
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
    await userEvent.click(screen.getByRole("radio", { name: "Stream" }));
    fireEvent.change(screen.getByLabelText("Stream URL", { selector: "input" }), {
      target: { value: "https://radio.example/live" },
    });
    const play = screen.getByRole("button", { name: "Play" });
    await userEvent.click(play);
    expect(await screen.findByRole("alert")).toHaveTextContent("Playback failed");
    const link = screen.queryByRole("link", { name: "Start setup" });
    if (!shown) return expect(link).toBeNull();
    expect(link).toHaveAttribute("href", "/setup-wizard?deviceId=AB%20CD&mode=setup");
    await userEvent.click(link!);
    expect(onClose).toHaveBeenCalled();
  });

  it("shows one spinner for a start: in the pressed button (UA-092)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).endsWith("/play") ? new Promise(() => {}) : json({ servers: [] })
      )
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RadioSearch isOpen onStationSelect={vi.fn()} deviceId="d" playOn="Kitchen" />
      </QueryClientProvider>
    );
    await userEvent.click(screen.getByRole("radio", { name: "Stream" }));
    fireEvent.change(screen.getByLabelText("Stream URL", { selector: "input" }), {
      target: { value: "https://radio.example/live" },
    });
    await userEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(await screen.findByText("Starting on Kitchen …")).toBeInTheDocument();
    const spinners = document.querySelectorAll(".spinner-small, .wz-spinner");
    expect(spinners).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Play" })).toContainElement(
      spinners[0] as HTMLElement
    );
  });
});

describe("media server list", () => {
  const nas = (state: dlnaApi.NativeServer["state"] = "not_enabled"): dlnaApi.NativeServer => ({
    server_id: "n",
    name: "Nas",
    state,
    discovered: true,
    host: null,
  });
  const answer = (servers: dlnaApi.NativeServer[], extra = {}) =>
    vi.spyOn(dlnaApi, "getNativeServers").mockResolvedValue({
      servers,
      migration_failed: false,
      migration_reason: null,
      ...extra,
    });
  const onOpen = vi.fn();
  const renderList = (props: Partial<React.ComponentProps<typeof DlnaServerList>> = {}) =>
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter>
          <DlnaServerList deviceId="AB CD" onOpenServer={onOpen} {...props} />
        </MemoryRouter>
      </QueryClientProvider>
    );
  beforeEach(() => {
    onOpen.mockReset();
    vi.spyOn(dlnaApi, "getSearchSettings").mockResolvedValue([]);
  });
  afterEach(() => void vi.restoreAllMocks());

  it("shows the progress in the button, how long it takes, and sends one request (UA-009, UA-048, UA-182)", async () => {
    answer([nas()]);
    const enable = vi.spyOn(dlnaApi, "enableNativeServer").mockReturnValue(new Promise(() => {}));
    renderList();
    const button = await screen.findByRole("button", { name: "Set up Nas" });
    expect(button).toHaveClass("btn-outline"); // UA-117
    await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
    await userEvent.click(button);
    expect(button).toHaveTextContent("Setting up …");
    expect(button).toHaveFocus();
    expect(screen.getByText("Can take up to 15 seconds.")).toBeInTheDocument();
    expect(document.querySelectorAll(".spinner-small, .wz-spinner")).toHaveLength(1);
    await userEvent.click(button);
    expect(enable).toHaveBeenCalledTimes(1);
  });

  it("does not open a server that got ready after the list was left (UA-048)", async () => {
    answer([nas()]);
    let done: (s: dlnaApi.NativeServer) => void = () => {};
    vi.spyOn(dlnaApi, "enableNativeServer").mockReturnValue(new Promise((r) => (done = r)));
    const { unmount } = renderList();
    await userEvent.click(await screen.findByRole("button", { name: "Set up Nas" }));
    unmount();
    await act(async () => done(nas("ready")));
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("leads a speaker that is not set up to its setup (UA-083)", async () => {
    answer([nas()], { speaker_has_account: false });
    const onLeave = vi.fn();
    renderList({ onLeave });
    const link = await screen.findByRole("link", { name: "Start setup" });
    expect(link).toHaveAttribute("href", "/setup-wizard?deviceId=AB%20CD&mode=setup");
    await userEvent.click(link);
    expect(onLeave).toHaveBeenCalled();
  });

  it("links to the hidden servers without a reload (UA-049, UA-178)", async () => {
    answer([nas("ready")]);
    vi.spyOn(dlnaApi, "getSearchSettings").mockResolvedValue([
      { server_id: "n", hidden: true } as dlnaApi.DlnaSearchSetting,
    ]);
    renderList();
    const link = await screen.findByRole("link", { name: "Show in settings" });
    expect(link).toHaveClass("ui-link");
    // Link of the router answers the click itself: the browser does not load the page
    expect(fireEvent.click(link)).toBe(false);
  });

  it("has an icon and Rescan when there is no server, and keeps the focus (UA-066, UA-126)", async () => {
    const list = answer([]);
    const { container } = renderList();
    const text = await screen.findByText("No media servers found");
    expect(text.closest(".ui-state")!.querySelector("svg")).not.toBeNull();
    list.mockReturnValue(new Promise(() => {}));
    await userEvent.click(screen.getByRole("button", { name: "Rescan" }));
    expect(container.querySelector(".dsl")).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent("Loading media servers");
  });

  it("gives the focus back to the server the user came from (UA-019)", async () => {
    answer([nas("ready")]);
    renderList({ focusServerId: "n" });
    expect(await screen.findByRole("button", { name: "Open Nas" })).toHaveFocus();
  });

  describe("removal (UA-048)", () => {
    const remove = (onClose = vi.fn()) => {
      render(
        <QueryClientProvider client={new QueryClient()}>
          <DlnaRemoveDialog deviceId="d" serverId="s" serverName="Nas" onClose={onClose} />
        </QueryClientProvider>
      );
      return screen.getByTestId("confirm-dialog-confirm");
    };

    it("sends one request for two clicks and shows that it runs", async () => {
      const api = vi.spyOn(dlnaApi, "disableNativeServer").mockReturnValue(new Promise(() => {}));
      const confirm = remove();
      await userEvent.click(confirm);
      expect(confirm).toHaveTextContent("Removing …");
      await userEvent.click(confirm);
      expect(api).toHaveBeenCalledTimes(1);
    });

    it("alerts about presets in use and starts on Cancel again", async () => {
      vi.spyOn(dlnaApi, "disableNativeServer").mockRejectedValue(
        new ApiError("x", {
          status: 409,
          code: "dlna_native_slots_affected",
          extra: { slots: [2] },
        })
      );
      await userEvent.click(remove());
      expect(await screen.findByRole("alert")).toHaveTextContent("Presets on slots 2");
      expect(screen.getByTestId("confirm-dialog-cancel")).toHaveFocus();
    });
  });
});

describe("media library", () => {
  const item = (id: string, title: string, is_container = false): dlnaApi.DlnaItem => ({
    id,
    parent_id: "0",
    title,
    is_container,
  });
  const page = (items: dlnaApi.DlnaItem[]): dlnaApi.DlnaBrowsePage => ({
    server_id: "n",
    object_id: "0",
    items,
    starting_index: 0,
    number_returned: items.length,
    total_matches: null,
    next_index: items.length,
    has_more: false,
  });
  const current = (container: HTMLElement) => container.querySelector(".dlb-crumb--current");

  beforeEach(() => {
    vi.spyOn(dlnaApi, "getSearchSettings").mockResolvedValue([]);
    vi.spyOn(dlnaApi, "getNativeServers").mockResolvedValue({
      servers: [{ server_id: "n", name: "Nas", state: "ready", discovered: true, host: null }],
      migration_failed: false,
      migration_reason: null,
    });
    vi.spyOn(dlnaApi, "getFolderPlayability").mockResolvedValue({ folders: [] } as never);
    vi.spyOn(dlnaApi, "browseDlna").mockImplementation(async (_s, id) => {
      if (id === "0") return page([item("f", "Album", true), item("e", "Nothing", true)]);
      return page(id === "f" ? [item("t", "Song")] : []);
    });
  });
  afterEach(() => void vi.restoreAllMocks());

  const show = async (props: Partial<React.ComponentProps<typeof DlnaPane>> = {}) => {
    const view = render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter>
          <DlnaPane deviceId="d" presetNumber={2} onSave={vi.fn()} {...props} />
        </MemoryRouter>
      </QueryClientProvider>
    );
    await userEvent.click(await screen.findByRole("button", { name: "Open Nas" }));
    await screen.findByRole("button", { name: "Open folder Album" });
    return view;
  };

  it("moves the focus to the opened server, folder and back to the server (UA-019)", async () => {
    const { container } = await show();
    expect(current(container)).toHaveTextContent("Nas");
    expect(current(container)).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Open folder Album" }));
    await screen.findByText("Song");
    expect(current(container)).toHaveTextContent("Album");
    expect(current(container)).toHaveFocus();
  });

  it("a listed server takes the focus when the user leaves its folders (UA-019)", async () => {
    await show({ navTarget: undefined });
    await userEvent.click(screen.getByRole("button", { name: "All media servers" }));
    expect(await screen.findByRole("button", { name: "Open Nas" })).toHaveFocus();
  });

  it("offers the whole library when the folder has no match (UA-084, UA-045)", async () => {
    const search = vi.spyOn(dlnaApi, "searchDlna").mockResolvedValue(page([]) as never);
    const { container } = await show();
    const region = container.querySelector("output.dlb-status");
    expect(region).toBeEmptyDOMElement();
    const box = screen.getByLabelText("Filter this folder");
    await userEvent.type(box, "queen");
    expect(region).toHaveTextContent("No items match the filter.");
    await userEvent.click(screen.getByRole("button", { name: "Search the whole library" }));
    expect(screen.getByLabelText("Search the library")).toHaveFocus();
    expect(screen.getByRole("button", { name: "Whole library" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await waitFor(() => expect(search).toHaveBeenCalledWith("n", "queen", expect.anything()));
  });

  it("leads out of an empty folder (UA-126)", async () => {
    await show();
    await userEvent.click(screen.getByRole("button", { name: "Open folder Nothing" }));
    const text = await screen.findByText("This folder is empty");
    expect(text.closest(".ui-state")!.querySelector("svg")).not.toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "One level up" }));
    expect(await screen.findByRole("button", { name: "Save “Nothing” to preset 2" })).toHaveFocus();
  });

  it("says when the server has no album folder (UA-176)", async () => {
    vi.spyOn(dlnaApi, "getAlbumRoot").mockResolvedValue(null);
    await show();
    const albums = screen.getByRole("button", { name: "Go to all albums" });
    await userEvent.click(albums);
    expect(await screen.findByText("This server has no album folder.")).toBeInTheDocument();
    expect(albums).toHaveFocus();
  });

  it("puts the safe answer first in the warning and gives the focus back (UA-066, UA-191)", async () => {
    vi.spyOn(dlnaApi, "getFirstChildAudio").mockResolvedValue({
      first_child_is_audio: false,
      first_child_is_container: false,
    });
    await show();
    const save = screen.getByRole("button", { name: "Save “Album” to preset 2" });
    await userEvent.click(save);
    const buttons = within(await screen.findByRole("alert")).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["Choose something else", "Save anyway"]);
    await userEvent.click(buttons[0]!);
    expect(save).toHaveFocus();
  });

  it("every icon-only button has a name and a tooltip (UA-074)", async () => {
    const { container } = await show();
    await userEvent.click(screen.getByRole("button", { name: "Open folder Album" }));
    await screen.findByText("Song");
    await userEvent.type(screen.getByRole("searchbox"), "x");
    const bare = [...container.querySelectorAll("button")].filter((b) => !b.textContent?.trim());
    expect(bare.length).toBeGreaterThan(2);
    for (const b of bare) expect(b.title).toBe(b.getAttribute("aria-label"));
  });
});

describe("names and links in every language", () => {
  const locales = import.meta.glob<{ default: Record<string, Record<string, unknown>> }>(
    "../../src/i18n/locales/*.json",
    { eager: true }
  );
  const pairs = [
    ["browse", "play", "playLabel"],
    ["browse", "playFolder", "playFolderLabel"],
    ["browse", "save", "saveLabel"],
    ["browse", "save", "saveToLabel"],
    ["browse", "save", "saveFolderLabel"],
    ["browse", "save", "saveFolderToLabel"],
    ["dlna.servers", "open", "openLabel"],
    ["dlna.servers", "enable", "enableLabel"],
    ["dlna.servers", "remove", "removeLabel"],
  ] as const;

  it.each(Object.entries(locales))("%s: the name of a button holds its text (UA-120)", (_f, m) => {
    for (const [path, text, name] of pairs) {
      const node = path
        .split(".")
        .reduce<Record<string, unknown>>((n, k) => n[k] as Record<string, unknown>, m.default);
      expect(String(node[name]).toLowerCase()).toContain(String(node[text]).toLowerCase());
    }
  });

  it("no plain link to a page of the app (UA-178)", () => {
    const sources = import.meta.glob<string>(
      [
        "../../src/components/RadioSearch.tsx",
        "../../src/components/StationDetail.tsx",
        "../../src/components/dlna/*.tsx",
      ],
      { eager: true, query: "?raw", import: "default" }
    );
    expect(Object.keys(sources).length).toBeGreaterThan(5);
    for (const [file, code] of Object.entries(sources))
      expect(code.match(/<a\s[^>]*href=(?:"\/|\{`\/)/g), file).toBeNull();
  });
});

describe("marks of the chosen option (UA-112, UA-175)", () => {
  const css = readFileSync(resolve(__dirname, "../../src/components/RadioSearch.css"), "utf-8");
  const rule = (selector: string) => {
    const start = css.indexOf(`${selector} {`);
    expect(start, selector).toBeGreaterThan(-1);
    return css.slice(start, css.indexOf("}", start));
  };
  it("the chosen source has the tint and a 2 px primary edge", () => {
    const chosen = rule(".rs-src input:checked + label");
    expect(chosen).toMatch(/background: rgba\(var\(--primary-rgb\), 0\.2\)/);
    expect(chosen).toMatch(/box-shadow: inset 0 0 0 1px var\(--primary-color\)/);
  });
  it("the saved station is marked on its row, where aria-current sits on the button", () => {
    const saved = rule('.rs-item:has(> .rs-open[aria-current="true"])');
    expect(saved).toMatch(/background: rgba\(var\(--primary-rgb\), 0\.2\)/);
    expect(saved).toMatch(/inset 3px 0 0 var\(--primary-color\)/);
  });
});
