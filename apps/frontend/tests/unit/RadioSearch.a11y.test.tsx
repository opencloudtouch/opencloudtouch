import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import RadioSearch from "../../src/components/RadioSearch";
import { i18next } from "../../src/i18n";

/** Focus, live status, labels, errors and the saving state of the radio dialog (RADIO-01/02/09/10/11). */
const stations = [
  { uuid: "s-bbc", name: "BBC Radio 1", country: "United Kingdom", url: "https://x/bbc" },
  { uuid: "s-bbc2", name: "BBC Radio 2", country: "United Kingdom", url: "https://x/bbc2" },
  { uuid: "s-fip", name: "FIP", country: "France", url: "https://x/fip" },
];

function json(body: unknown, status = 200): Response {
  return { ok: status < 400, status, json: async () => body } as Response;
}

let failSearch = 0;
const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
  const url = new URL(String(input), "http://localhost");
  const detail = url.pathname.match(/\/api\/radio\/station\/(.+)$/);
  if (detail) {
    const s = stations.find((x) => x.uuid === decodeURIComponent(detail[1] ?? ""));
    return s
      ? json({ ...s, homepage: null, favicon: null, tags: null, codec: null, bitrate: null })
      : json({}, 404);
  }
  if (failSearch > 0) {
    failSearch -= 1;
    return json({ detail: "Service unavailable" }, 503);
  }
  const q = (url.searchParams.get("q") ?? "").toLowerCase();
  return json({ stations: stations.filter((s) => s.name.toLowerCase().includes(q)) });
});

const onClose = vi.fn();
const tr = (key: string, opts?: Record<string, unknown>) => i18next.t(key, opts);

function liveStatus(): HTMLElement {
  return document.querySelector('[data-test="rs-search-status"]') as HTMLElement;
}

async function searchFor(query: string) {
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: query } });
}

beforeEach(() => {
  failSearch = 0;
  fetchMock.mockClear();
  onClose.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("RADIO-01 detail focus", () => {
  it("focuses the detail heading, and Back returns focus and scroll position to the row", async () => {
    render(<RadioSearch isOpen onStationSelect={vi.fn()} onClose={onClose} />);
    await searchFor("radio");
    const row = await screen.findByRole("button", { name: /BBC Radio 2/ }, { timeout: 1500 });
    const list = screen.getByRole("region", { name: "Search results" });
    list.scrollTop = 140;
    row.focus();
    fireEvent.click(row);

    const heading = await screen.findByRole("heading", { name: "BBC Radio 2" });
    await waitFor(() => expect(heading).toHaveFocus());

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    const back = await screen.findByRole("button", { name: /BBC Radio 2/ });
    await waitFor(() => expect(back).toHaveFocus());
    expect(screen.getByRole("region", { name: "Search results" }).scrollTop).toBe(140);
  });
});

describe("RADIO-02 result count status", () => {
  it("announces the result count once per settled search in a region mounted empty", async () => {
    render(<RadioSearch isOpen onStationSelect={vi.fn()} onClose={onClose} />);
    const status = liveStatus();
    expect(status).toHaveAttribute("role", "status");
    expect(status).toBeEmptyDOMElement();

    await searchFor("bb");
    await searchFor("bbc");
    // Not per keystroke: nothing is announced while the search is debounced
    expect(liveStatus()).toBe(status);
    expect(status).toBeEmptyDOMElement();
    // The visible loading line is no second live region
    expect(screen.getByText("Searching...").closest("output, [role='status']")).toBeNull();

    await waitFor(
      () =>
        expect(status).toHaveTextContent(
          tr("presets.searchResultCount", { count: 2, query: "bbc" })
        ),
      { timeout: 1500 }
    );
    expect(liveStatus()).toBe(status);

    await searchFor("nothing here");
    await waitFor(
      () =>
        expect(status).toHaveTextContent(
          tr("presets.searchResultCount", { count: 0, query: "nothing here" })
        ),
      { timeout: 1500 }
    );
    expect(screen.getByText("No stations found").closest("output, [role='status']")).toBeNull();
  });
});

describe("RADIO-09 visible labels", () => {
  it("labels the search field with a visible label", () => {
    render(<RadioSearch isOpen onStationSelect={vi.fn()} onClose={onClose} />);
    const input = screen.getByLabelText(tr("presets.searchFieldLabel.name"));
    expect(input).toBe(screen.getByRole("searchbox"));
    expect((input as HTMLInputElement).labels?.[0]?.tagName).toBe("LABEL");
  });

  it("labels the stream URL, name and logo fields in the preset mode", () => {
    render(<RadioSearch isOpen onStationSelect={vi.fn()} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Stream URL" }));
    for (const key of [
      "presets.manualStreamUrlLabel",
      "presets.manualStationNameLabel",
      "presets.manualFaviconLabel",
    ]) {
      const input = screen.getByLabelText(tr(key)) as HTMLInputElement;
      expect(input.labels?.[0]?.tagName).toBe("LABEL");
    }
  });

  it("labels the stream URL and name fields in the play mode", () => {
    render(<RadioSearch isOpen onStationSelect={vi.fn()} onClose={onClose} playOn="Kitchen" />);
    fireEvent.click(screen.getByRole("button", { name: "Stream URL" }));
    expect(screen.getByLabelText(tr("presets.manualStreamUrlLabel"))).toHaveAttribute(
      "type",
      "url"
    );
    expect(screen.getByLabelText(tr("presets.manualStationNameLabel"))).toHaveAttribute(
      "type",
      "text"
    );
  });
});

describe("RADIO-10 errors with Retry", () => {
  it("offers Retry for a failed first page and keeps the focus in the list", async () => {
    failSearch = 1;
    render(<RadioSearch isOpen onStationSelect={vi.fn()} onClose={onClose} />);
    await searchFor("bbc");
    const alert = await screen.findByRole("alert", {}, { timeout: 1500 });
    const retry = within(alert).getByRole("button", { name: tr("common.retry") });
    retry.focus();
    fireEvent.click(retry);

    expect(await screen.findByText("BBC Radio 1", {}, { timeout: 1500 })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "Search results" }));
  });

  const fillManual = () => {
    fireEvent.click(screen.getByRole("button", { name: "Stream URL" }));
    fireEvent.change(screen.getByPlaceholderText("Enter stream URL..."), {
      target: { value: "https://example.com/live.mp3" },
    });
    fireEvent.change(screen.getByPlaceholderText("Station name"), {
      target: { value: "Live" },
    });
  };

  it("shows a failed save inline next to the action, without a dialog, and retries it", async () => {
    const onSelect = vi
      .fn()
      .mockRejectedValueOnce(new Error("Stream URL is not reachable"))
      .mockResolvedValueOnce(undefined);
    render(<RadioSearch isOpen onStationSelect={onSelect} onClose={onClose} />);
    fillManual();
    const use = screen.getByRole("button", { name: "Use station" });
    use.focus();
    fireEvent.click(use);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The stream URL is not reachable.");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue("https://example.com/live.mp3")).toBeInTheDocument();

    fireEvent.click(within(alert).getByRole("button", { name: tr("common.retry") }));
    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("returns the focus to the action when Retry leaves", async () => {
    let reject: (e: Error) => void = () => {};
    const onSelect = vi
      .fn()
      .mockRejectedValueOnce(new Error("boom"))
      .mockImplementationOnce(() => new Promise<void>((_, r) => (reject = r)));
    render(<RadioSearch isOpen onStationSelect={onSelect} onClose={onClose} />);
    fillManual();
    const use = screen.getByRole("button", { name: "Use station" });
    use.focus();
    fireEvent.click(use);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The station could not be saved.");
    fireEvent.click(within(alert).getByRole("button", { name: tr("common.retry") }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(document.activeElement).toHaveAttribute("aria-busy", "true");
    reject(new Error("boom"));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });

  it("shows a failed save from the station detail inline with Retry", async () => {
    const onSelect = vi.fn().mockRejectedValueOnce(new Error("boom"));
    render(<RadioSearch isOpen onStationSelect={onSelect} onClose={onClose} />);
    await searchFor("fip");
    fireEvent.click(await screen.findByRole("button", { name: /FIP/ }, { timeout: 1500 }));
    fireEvent.click(await screen.findByRole("button", { name: "Save as preset" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The station could not be saved.");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    fireEvent.click(within(alert).getByRole("button", { name: tr("common.retry") }));
    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(2));
  });
});

describe("RADIO-11 saving state", () => {
  it("shows progress on the pressed detail action and blocks a second save", async () => {
    const onSelect = vi.fn(() => new Promise<void>(() => {}));
    render(<RadioSearch isOpen onStationSelect={onSelect} onClose={onClose} />);
    await searchFor("fip");
    fireEvent.click(await screen.findByRole("button", { name: /FIP/ }, { timeout: 1500 }));
    const save = await screen.findByRole("button", { name: "Save as preset" });
    save.focus();
    fireEvent.click(save);

    const busy = await screen.findByRole("button", { name: tr("presets.saving") });
    expect(busy).toBe(save);
    expect(busy).toHaveAttribute("aria-busy", "true");
    expect(busy).toHaveAttribute("aria-disabled", "true");
    expect(busy).toHaveFocus();
    fireEvent.click(busy);
    fireEvent.click(busy);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("shows progress on the manual Use station button and blocks a second save", async () => {
    const onSelect = vi.fn(() => new Promise<void>(() => {}));
    render(<RadioSearch isOpen onStationSelect={onSelect} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Stream URL" }));
    fireEvent.change(screen.getByPlaceholderText("Enter stream URL..."), {
      target: { value: "https://example.com/live.mp3" },
    });
    fireEvent.change(screen.getByPlaceholderText("Station name"), { target: { value: "Live" } });
    const use = screen.getByRole("button", { name: "Use station" });
    use.focus();
    fireEvent.click(use);
    fireEvent.click(use);

    expect(use).toHaveAccessibleName(tr("presets.saving"));
    expect(use).toHaveAttribute("aria-busy", "true");
    expect(use).toHaveAttribute("aria-disabled", "true");
    expect(use).not.toBeDisabled();
    expect(use).toHaveFocus();
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});
