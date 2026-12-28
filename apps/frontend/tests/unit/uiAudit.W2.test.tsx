/**
 * Acceptance of the UI audit, package W2: play dialog, radio search, station detail, DLNA.
 * The findings are named by their id (docs/testing, UA-…). Layout is checked in
 * tests/playwright/uiAudit.W2.spec.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import RadioSearch from "../../src/components/RadioSearch";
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
