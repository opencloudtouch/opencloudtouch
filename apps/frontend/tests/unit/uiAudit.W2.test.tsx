/**
 * Acceptance of the UI audit, package W2: play dialog, radio search, station detail, DLNA.
 * The findings are named by their id (docs/testing, UA-…). Layout is checked in
 * tests/playwright/uiAudit.W2.spec.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { ApiError } from "../../src/api/types";
import { MemoryRouter } from "react-router";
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
