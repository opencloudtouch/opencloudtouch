import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import RadioSearch from "../../src/components/RadioSearch";
import { i18next } from "../../src/i18n";

describe("RadioSearch Component", () => {
  const mockOnStationSelect = vi.fn();
  const mockOnClose = vi.fn();
  const mockStations = [
    {
      uuid: "mock-bbc-1",
      name: "BBC Radio 1",
      country: "United Kingdom",
      url: "https://stream.example/bbc1",
    },
    { uuid: "mock-npr-1", name: "NPR (National Public Radio)", country: "United States" },
    { uuid: "mock-france-inter", name: "France Inter", country: "France" },
  ];

  beforeEach(() => {
    mockOnStationSelect.mockClear();
    mockOnClose.mockClear();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const urlString = String(input);
        const url = urlString.startsWith("http")
          ? new URL(urlString)
          : new URL(urlString, "http://localhost");

        // Station detail endpoint
        if (url.pathname.match(/\/api\/radio\/station\//)) {
          const uuid = url.pathname.split("/").pop();
          const station = mockStations.find((s) => s.uuid === uuid);
          if (!station) {
            return { ok: false, status: 404, json: async () => ({}) } as Response;
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({
              uuid: station.uuid,
              name: station.name,
              country: station.country,
              url: "https://example.com/stream.mp3",
              codec: "MP3",
              bitrate: 128,
              tags: ["pop"],
              homepage: "https://example.com",
              favicon: "https://example.com/logo.png",
              provider: "radiobrowser",
            }),
          } as Response;
        }

        // Search endpoint
        const query = url.searchParams.get("q") || "";

        if (query === "ERROR_503") {
          return {
            ok: false,
            status: 503,
            json: async () => ({ detail: "Service unavailable" }),
          } as Response;
        }

        const filtered = mockStations.filter((station) =>
          station.name.toLowerCase().includes(query.toLowerCase())
        );

        return {
          ok: true,
          status: 200,
          json: async () => ({ stations: filtered }),
        } as Response;
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders nothing when closed", () => {
    const { container } = render(
      <RadioSearch isOpen={false} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders search modal when open", () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );
    expect(screen.getByPlaceholderText("e.g. SWR3, BBC Radio\u2026")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close search" })).toBeInTheDocument();
  });

  it("keeps the search text when switching to the stream URL and back to a provider", () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    const searchInput = screen.getByPlaceholderText("e.g. SWR3, BBC Radio…");
    fireEvent.change(searchInput, { target: { value: "rock" } });

    fireEvent.click(document.querySelector('[data-test="manual-stream-mode"]')!);
    expect(screen.getByPlaceholderText("Enter stream URL...")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Radio-Browser"));
    expect(screen.getByPlaceholderText("e.g. SWR3, BBC Radio…")).toHaveValue("rock");
  });

  it("shows the source switch above the search-mode tabs, which sit right above the input", () => {
    const { container } = render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );
    const bar = container.querySelector(".rs-bar")!;
    expect(bar.firstElementChild).toHaveClass("rs-src");
    const ctx = bar.querySelector(".rs-ctx")!;
    expect(ctx.firstElementChild).toHaveClass("rs-sub");
    // the visible label sits between them
    expect(ctx.lastElementChild!.firstElementChild).toHaveTextContent("Search term");
    expect(ctx.lastElementChild!.lastElementChild).toHaveClass("ls-field");
    fireEvent.click(container.querySelector('[data-test="manual-stream-mode"]')!);
    expect(bar.firstElementChild).toHaveClass("rs-src");
    expect(bar.querySelector(".rs-ctx [data-test='manual-stream-url']")).not.toBeNull();
  });

  it("joins the sources in one radio group with icon and short label (one tab stop)", () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );
    const group = screen.getByRole("group", { name: "Source" });
    expect(group.tagName).toBe("FIELDSET");
    expect(group).toHaveClass("rs-src");
    const radios = within(group).getAllByRole<HTMLInputElement>("radio");
    expect(radios.map((r) => r.labels?.[0]?.textContent)).toEqual([
      "TuneIn",
      "Radio-Browser",
      "Stream",
    ]);
    // One group name: the browser moves the choice with the arrow keys and tabs in once.
    expect(new Set(radios.map((r) => r.getAttribute("name"))).size).toBe(1);
    radios.forEach((r) => expect(r.labels?.[0]?.querySelector("svg")).not.toBeNull());
    expect(radios[0]).toBeChecked();
    fireEvent.click(radios[2]!);
    expect(radios[0]).not.toBeChecked();
    expect(radios[2]).toBeChecked();
  });

  it("gives both radio providers the same radio icon and keeps icons when selected", () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );
    const label = (name: string) =>
      screen.getByRole<HTMLInputElement>("radio", { name }).labels?.[0];
    const icon = (name: string) => label(name)?.querySelector(".rs-src-ic")?.innerHTML;
    expect(icon("TuneIn")).toBeTruthy();
    expect(icon("TuneIn")).toEqual(icon("Radio-Browser"));
    // Stream has its own audio-stream icon, not the radio one.
    expect(icon("Stream")).toBeTruthy();
    expect(icon("Stream")).not.toEqual(icon("TuneIn"));
    // The selected option keeps its own icon; colour and frame mark it, no check mark swap.
    expect(screen.getByRole("radio", { name: "TuneIn" })).toBeChecked();
    expect(label("TuneIn")?.querySelectorAll("svg")).toHaveLength(1);
    expect(label("TuneIn")?.querySelector(".rs-src-ck")).toBeNull();
  });

  it("offers the search-mode tabs for the providers only", () => {
    const { container } = render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );
    const tabs = screen.getByRole("group", { name: "Search by" });
    expect(tabs).toHaveClass("rs-sub-seg");
    expect(container.querySelector(".rs-sub-label")).toHaveTextContent("Search by");
    fireEvent.click(container.querySelector('[data-test="manual-stream-mode"]')!);
    expect(screen.queryByRole("group", { name: "Search by" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Name" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Radio-Browser" }));
    expect(screen.getByRole("button", { name: "Name" })).toHaveAttribute("aria-pressed", "true");
  });

  it("renders search type chips", () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );
    expect(screen.getByText("Name")).toBeInTheDocument();
    expect(screen.getByText("Country")).toBeInTheDocument();
    expect(screen.getByText("Genre")).toBeInTheDocument();
  });

  it("changes placeholder when search type changes", () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );
    fireEvent.click(screen.getByText("Country"));
    expect(screen.getByPlaceholderText("e.g. Germany, Austria\u2026")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Genre"));
    expect(screen.getByPlaceholderText("e.g. Rock, Jazz, pop\u2026")).toBeInTheDocument();
  });

  it("sends correct search_type to API", async () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );
    fireEvent.click(screen.getByText("Country"));
    const searchInput = screen.getByPlaceholderText("e.g. Germany, Austria\u2026");
    fireEvent.change(searchInput, { target: { value: "Germany" } });
    await waitFor(
      () => {
        const fetchCalls = (fetch as ReturnType<typeof vi.fn>).mock.calls;
        const lastCall = fetchCalls[fetchCalls.length - 1];
        expect(String(lastCall![0])).toContain("search_type=country");
      },
      { timeout: 700 }
    );
  });

  it("calls onClose when close button clicked", () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    const closeButton = screen.getByRole("button", { name: "Close search" });
    fireEvent.click(closeButton);

    expect(mockOnClose).toHaveBeenCalledTimes(1);
  });

  it("calls onClose when overlay clicked", () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    const overlay = document.querySelector(".dlg-overlay")!;
    fireEvent.click(overlay);

    expect(mockOnClose).toHaveBeenCalled();
  });

  it("does not close when modal content clicked", () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    const modal = document.querySelector(".dlg-panel")!;
    fireEvent.click(modal);

    expect(mockOnClose).not.toHaveBeenCalled();
  });

  it("shows loading state during search", async () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    const searchInput = screen.getByPlaceholderText("e.g. SWR3, BBC Radio\u2026");
    fireEvent.change(searchInput, { target: { value: "BBC" } });

    expect(screen.getByText("Searching...")).toBeInTheDocument();
  });

  it.each([
    { title: "displays search results", query: "BBC", shown: "BBC Radio 1", hidden: [] },
    {
      title: "filters results based on search query",
      query: "NPR",
      shown: "NPR (National Public Radio)",
      hidden: ["BBC Radio 1"],
    },
    {
      title: "shows empty state when no results found",
      query: "nonexistent",
      shown: "No stations found",
      hidden: [],
    },
    {
      title: "is case-insensitive when searching",
      query: "FRANCE",
      shown: "France Inter",
      hidden: [],
    },
  ])("$title", async ({ query, shown, hidden }) => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    const searchInput = screen.getByPlaceholderText("e.g. SWR3, BBC Radio…");
    fireEvent.change(searchInput, { target: { value: query } });

    await waitFor(
      () => {
        expect(screen.getByText(shown)).toBeInTheDocument();
        hidden.forEach((text) => expect(screen.queryByText(text)).not.toBeInTheDocument());
      },
      { timeout: 700 }
    );
  });

  it("clears results when search query is empty", () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    const searchInput = screen.getByPlaceholderText("e.g. SWR3, BBC Radio\u2026");
    fireEvent.change(searchInput, { target: { value: "" } });

    expect(screen.queryByText("Searching...")).not.toBeInTheDocument();
    expect(screen.queryByText("No stations found")).not.toBeInTheDocument();
  });

  it("opens station detail when station clicked", async () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    const searchInput = screen.getByPlaceholderText("e.g. SWR3, BBC Radio\u2026");
    fireEvent.change(searchInput, { target: { value: "BBC" } });

    fireEvent.click(await screen.findByText("BBC Radio 1", {}, { timeout: 700 }));

    // The detail is optional info with the row's own action (the same save button)
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Save \u201cBBC Radio 1\u201d as preset" })
      ).toBeInTheDocument();
    });
  });

  it("result name and country carry their whole text as tooltip (T129)", async () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );
    fireEvent.change(screen.getByPlaceholderText("e.g. SWR3, BBC Radio\u2026"), {
      target: { value: "NPR" },
    });
    const name = await screen.findByText("NPR (National Public Radio)", {}, { timeout: 700 });
    expect(name).toHaveAttribute("title", "NPR (National Public Radio)");
    expect(screen.getByText("United States")).toHaveAttribute("title", "United States");
    // the tooltip is no extra name: the row button is still named by its text only
    const row = name.closest("button");
    expect(row).not.toHaveAttribute("title");
  });

  it("hides search results when detail view is open", async () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    const searchInput = screen.getByPlaceholderText("e.g. SWR3, BBC Radio\u2026");
    fireEvent.change(searchInput, { target: { value: "BBC" } });

    fireEvent.click(await screen.findByText("BBC Radio 1", {}, { timeout: 700 }));

    // Search input should be hidden, detail view visible
    expect(screen.queryByPlaceholderText("e.g. SWR3, BBC Radio\u2026")).not.toBeInTheDocument();
  });

  it("autofocuses search input when opened", () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    const searchInput = screen.getByPlaceholderText("e.g. SWR3, BBC Radio\u2026");
    expect(searchInput).toHaveFocus();
  });

  it("displays error message on API failure", async () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    const searchInput = screen.getByPlaceholderText("e.g. SWR3, BBC Radio\u2026");
    fireEvent.change(searchInput, { target: { value: "ERROR_503" } });

    await waitFor(
      () => {
        expect(screen.getByText(i18next.t("presets.searchUnavailable"))).toBeInTheDocument();
      },
      { timeout: 700 }
    );
  });

  it("says that the station directory does not answer instead of a gateway error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              type: "service_unavailable",
              title: "Service Unavailable",
              status: 503,
              detail: "x",
            }),
            { status: 503, headers: { "content-type": "application/json" } }
          )
      )
    );
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    fireEvent.change(screen.getByPlaceholderText("e.g. SWR3, BBC Radio…"), {
      target: { value: "ERROR_503" },
    });

    await waitFor(
      () => {
        expect(document.querySelector(".search-error")).toHaveTextContent(
          i18next.t("presets.searchUnavailable")
        );
      },
      { timeout: 700 }
    );
  });

  it("handles network errors gracefully", async () => {
    // Override fetch to throw network error
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Network error")));

    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    const searchInput = screen.getByPlaceholderText("e.g. SWR3, BBC Radio\u2026");
    fireEvent.change(searchInput, { target: { value: "test" } });

    await waitFor(
      () => {
        expect(screen.getByText(i18next.t("errors.networkFailed"))).toBeInTheDocument();
        expect(document.body.textContent).not.toContain("Network error"); // translated message only
      },
      { timeout: 700 }
    );
  });

  it("does not search for single character queries", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    const searchInput = screen.getByPlaceholderText("e.g. SWR3, BBC Radio\u2026");
    fireEvent.change(searchInput, { target: { value: "a" } });

    // Wait longer than debounce to confirm no fetch was made
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("calls onClose when the native dialog is cancelled (Escape)", () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    const dialog = document.querySelector("dialog")!;
    const cancel = new Event("cancel", { cancelable: true });
    dialog.dispatchEvent(cancel);

    expect(cancel.defaultPrevented).toBe(true);
    expect(mockOnClose).toHaveBeenCalledTimes(1);
  });

  it("does not close on non-Escape key on overlay", () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    const overlay = document.querySelector(".dlg-overlay")!;
    fireEvent.keyDown(overlay, { key: "Tab" });

    expect(mockOnClose).not.toHaveBeenCalled();
  });

  it("overlay is presentational for a11y", () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    const overlay = document.querySelector(".dlg-overlay")!;
    expect(overlay).toHaveAttribute("role", "presentation");
  });

  it("modal uses the native dialog element labelled by its title", () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    // Shared Modal: native <dialog> (focus trap, inert background, Esc), reset by Modal.css
    const modal = document.querySelector("dialog.dlg")!;
    expect(modal).toBeInTheDocument();
    // native semantics of a modal <dialog>: no redundant role / aria-modal
    expect(modal).not.toHaveAttribute("role");
    expect(modal).not.toHaveAttribute("aria-modal");
    expect(modal).toHaveAttribute("open");
    expect(modal).toHaveAttribute("aria-labelledby", "rs-title");
    expect(document.getElementById("rs-title")).toBeInTheDocument();
  });

  it("titles the dialog with the slot it sets", () => {
    render(
      <RadioSearch
        isOpen={true}
        presetNumber={3}
        onStationSelect={mockOnStationSelect}
        onClose={mockOnClose}
      />
    );

    expect(document.getElementById("rs-title")).toHaveTextContent("Set preset 3");
  });

  it("preset mode: every result row saves into the slot in one tap, the name opens the detail", async () => {
    render(
      <RadioSearch
        isOpen={true}
        presetNumber={3}
        onStationSelect={mockOnStationSelect}
        onClose={mockOnClose}
      />
    );
    fireEvent.change(screen.getByPlaceholderText("e.g. SWR3, BBC Radio\u2026"), {
      target: { value: "BBC" },
    });
    const save = await screen.findByRole(
      "button",
      { name: "Save \u201cBBC Radio 1\u201d to preset 3" },
      { timeout: 1000 }
    );
    expect(save).toHaveTextContent("Save");
    expect(save).toHaveAttribute("title", "Save \u201cBBC Radio 1\u201d to preset 3");
    expect(save).toHaveClass("btn-secondary");
    // No play button without a speaker to play on
    expect(screen.queryByRole("button", { name: "Play BBC Radio 1" })).toBeNull();
    fireEvent.click(save);
    await waitFor(() =>
      expect(mockOnStationSelect).toHaveBeenCalledWith(
        expect.objectContaining({ stationuuid: "mock-bbc-1", name: "BBC Radio 1" }),
        "tunein"
      )
    );
    expect(mockOnClose).toHaveBeenCalled();
  });

  it("preset mode: the detail offers the same save button with the slot", async () => {
    render(
      <RadioSearch
        isOpen={true}
        presetNumber={2}
        onStationSelect={mockOnStationSelect}
        onClose={mockOnClose}
      />
    );
    fireEvent.change(screen.getByPlaceholderText("e.g. SWR3, BBC Radio\u2026"), {
      target: { value: "BBC" },
    });
    fireEvent.click(await screen.findByText("BBC Radio 1", {}, { timeout: 1000 }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Save \u201cBBC Radio 1\u201d to preset 2" })
    );
    await waitFor(() =>
      expect(mockOnStationSelect).toHaveBeenCalledWith(
        expect.objectContaining({ stationuuid: "mock-bbc-1", homepage: "https://example.com" }),
        "tunein"
      )
    );
  });

  it("uses the newly selected provider immediately when switching providers", async () => {
    const fetchMock = vi.mocked(fetch);

    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    const searchInput = screen.getByPlaceholderText("e.g. SWR3, BBC Radio\u2026");
    fireEvent.change(searchInput, { target: { value: "BBC" } });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });

    // TuneIn -> RadioBrowser
    fireEvent.click(screen.getByText("Radio-Browser"));

    await waitFor(() => {
      const searchCalls = fetchMock.mock.calls
        .map(([input]) => new URL(String(input), "http://localhost"))
        .filter((url) => url.pathname === "/api/radio/search");

      expect(searchCalls.at(-1)?.searchParams.get("provider")).toBe("radiobrowser");
    });

    // RadioBrowser -> TuneIn
    fireEvent.click(screen.getByText("TuneIn"));

    await waitFor(() => {
      const searchCalls = fetchMock.mock.calls
        .map(([input]) => new URL(String(input), "http://localhost"))
        .filter((url) => url.pathname === "/api/radio/search");

      expect(searchCalls.at(-1)?.searchParams.get("provider")).toBe("tunein");
    });
  });

  it("uses the newly selected search type immediately when switching search types", async () => {
    const fetchMock = vi.mocked(fetch);

    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    const searchInput = screen.getByPlaceholderText("e.g. SWR3, BBC Radio\u2026");
    fireEvent.change(searchInput, { target: { value: "Germany" } });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });

    // Name -> Country
    fireEvent.click(screen.getByText("Country"));

    await waitFor(() => {
      const searchCalls = fetchMock.mock.calls
        .map(([input]) => new URL(String(input), "http://localhost"))
        .filter((url) => url.pathname === "/api/radio/search");

      expect(searchCalls.at(-1)?.searchParams.get("search_type")).toBe("country");
    });

    // Country -> Name
    fireEvent.click(screen.getByText("Name"));

    await waitFor(() => {
      const searchCalls = fetchMock.mock.calls
        .map(([input]) => new URL(String(input), "http://localhost"))
        .filter((url) => url.pathname === "/api/radio/search");

      expect(searchCalls.at(-1)?.searchParams.get("search_type")).toBe("name");
    });
  });

  it("updates results when switching search queries in the same dialog", async () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );
    const searchInput = screen.getByPlaceholderText("e.g. SWR3, BBC Radio\u2026");
    fireEvent.change(searchInput, { target: { value: "BBC" } });
    await waitFor(() => expect(screen.getByText("BBC Radio 1")).toBeInTheDocument(), {
      timeout: 700,
    });
    fireEvent.change(searchInput, { target: { value: "NPR" } });
    await waitFor(
      () => {
        expect(screen.getByText("NPR (National Public Radio)")).toBeInTheDocument();
        expect(screen.queryByText("BBC Radio 1")).not.toBeInTheDocument();
      },
      { timeout: 700 }
    );
  });

  describe("Manual stream URL mode", () => {
    it("clears provider search results when switching to manual mode", async () => {
      render(
        <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
      );

      const searchInput = screen.getByPlaceholderText("e.g. SWR3, BBC Radio…");
      fireEvent.change(searchInput, { target: { value: "BBC" } });

      await waitFor(
        () => {
          expect(screen.getByText("BBC Radio 1")).toBeInTheDocument();
        },
        { timeout: 700 }
      );

      fireEvent.click(screen.getByRole("radio", { name: "Stream" }));

      expect(screen.queryByText("BBC Radio 1")).not.toBeInTheDocument();
      expect(screen.getByPlaceholderText("Enter stream URL...")).toBeInTheDocument();
    });

    it("disables submit for an invalid optional logo URL", () => {
      render(
        <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
      );

      fireEvent.click(screen.getByRole("radio", { name: "Stream" }));

      fireEvent.change(screen.getByPlaceholderText("Enter stream URL..."), {
        target: { value: "https://example.com/live.mp3" },
      });
      fireEvent.change(screen.getByPlaceholderText("Station name"), {
        target: { value: "Test Radio" },
      });
      fireEvent.change(screen.getByPlaceholderText("Logo URL (optional)"), {
        target: { value: "not-a-url" },
      });

      expect(screen.getByRole("button", { name: /^Save/ })).toBeDisabled();
    });

    it("shows a popup and keeps the dialog open when saving fails", async () => {
      mockOnStationSelect.mockRejectedValueOnce(new Error("Stream URL is not reachable"));

      render(
        <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
      );

      fireEvent.click(screen.getByRole("radio", { name: "Stream" }));

      fireEvent.change(screen.getByPlaceholderText("Enter stream URL..."), {
        target: { value: "https://example.com/broken.mp3" },
      });
      fireEvent.change(screen.getByPlaceholderText("Station name"), {
        target: { value: "Broken Radio" },
      });

      fireEvent.click(screen.getByRole("button", { name: /^Save/ }));

      await waitFor(() => {
        expect(screen.getByText("Stream error")).toBeInTheDocument();
        expect(screen.getByText("The stream URL is not reachable.")).toBeInTheDocument();
      });

      expect(mockOnClose).not.toHaveBeenCalled();
      expect(screen.getByDisplayValue("https://example.com/broken.mp3")).toBeInTheDocument();
      expect(screen.getByDisplayValue("Broken Radio")).toBeInTheDocument();
    });

    it("Escape closes only the stream error, not RadioSearch", async () => {
      mockOnStationSelect.mockRejectedValueOnce(new Error("Stream URL is not reachable"));

      render(
        <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
      );

      fireEvent.click(screen.getByRole("radio", { name: "Stream" }));
      fireEvent.change(screen.getByPlaceholderText("Enter stream URL..."), {
        target: { value: "https://example.com/broken.mp3" },
      });
      fireEvent.change(screen.getByPlaceholderText("Station name"), {
        target: { value: "Broken Radio" },
      });
      fireEvent.click(screen.getByRole("button", { name: /^Save/ }));

      await screen.findByRole("alertdialog");
      const okButton = screen.getByRole("button", { name: "OK" });
      expect(okButton).toHaveFocus();

      // The browser sends `cancel` to the top dialog
      fireEvent(screen.getByRole("alertdialog"), new Event("cancel", { cancelable: true }));

      await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
      expect(mockOnClose).not.toHaveBeenCalled();
      expect(screen.getByDisplayValue("https://example.com/broken.mp3")).toBeInTheDocument();
    });

    it("prefills an existing manual preset", () => {
      render(
        <RadioSearch
          isOpen={true}
          onStationSelect={mockOnStationSelect}
          onClose={mockOnClose}
          existingPreset={{
            station_uuid: "manual-123",
            station_name: "Saved Radio",
            station_url: "https://example.com/saved.mp3",
            station_favicon: "https://example.com/logo.png",
          }}
        />
      );

      expect(screen.getByDisplayValue("https://example.com/saved.mp3")).toBeInTheDocument();
      expect(screen.getByDisplayValue("Saved Radio")).toBeInTheDocument();
      expect(screen.getByDisplayValue("https://example.com/logo.png")).toBeInTheDocument();
    });
  });

  describe("Manual preset identity", () => {
    it("preserves the UUID when saving an existing manual preset", async () => {
      render(
        <RadioSearch
          isOpen={true}
          onStationSelect={mockOnStationSelect}
          onClose={mockOnClose}
          existingPreset={{
            station_uuid: "manual-existing-123",
            station_name: "Saved Radio",
            station_url: "https://example.com/live.mp3",
          }}
        />
      );
      fireEvent.change(screen.getByDisplayValue("Saved Radio"), {
        target: { value: "Renamed Radio" },
      });
      fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
      await waitFor(() =>
        expect(mockOnStationSelect).toHaveBeenCalledWith(
          expect.objectContaining({
            stationuuid: "manual-existing-123",
            name: "Renamed Radio",
          }),
          "stream"
        )
      );
    });

    it("generates a new manual UUID for a new preset", async () => {
      render(
        <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
      );
      fireEvent.click(screen.getByRole("radio", { name: "Stream" }));
      fireEvent.change(screen.getByPlaceholderText("Enter stream URL..."), {
        target: { value: "https://example.com/live.mp3" },
      });
      fireEvent.change(screen.getByPlaceholderText("Station name"), {
        target: { value: "New Radio" },
      });
      fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
      await waitFor(() =>
        expect(mockOnStationSelect).toHaveBeenCalledWith(
          expect.objectContaining({
            stationuuid: expect.stringMatching(/^manual-\d+$/),
            name: "New Radio",
          }),
          "stream"
        )
      );
    });
  });

  describe("Feature Toggle (HAS_TUNEIN_SUPPORT)", () => {
    it("should show manual stream option when HAS_TUNEIN_SUPPORT is false", async () => {
      vi.resetModules();
      vi.doMock("../../src/config/capabilities", () => ({ HAS_TUNEIN_SUPPORT: false }));
      const { default: RadioSearchGated } = await import("../../src/components/RadioSearch");

      const { container } = render(
        <RadioSearchGated
          isOpen={true}
          onStationSelect={mockOnStationSelect}
          onClose={mockOnClose}
        />
      );

      // The provider row must still offer the manual mode with a single provider.
      expect(container.querySelectorAll(".rs-src")).toHaveLength(1);
      expect(container.querySelectorAll(".rs-sub-seg")).toHaveLength(1);
      expect(container.textContent).toContain("Radio-Browser");
      expect(container.textContent).not.toContain("TuneIn");

      const manualButton = container.querySelector('[data-test="manual-stream-mode"]');
      expect(manualButton).not.toBeNull();
      fireEvent.click(manualButton!);
      expect(screen.getByPlaceholderText("Enter stream URL...")).toBeInTheDocument();

      vi.doUnmock("../../src/config/capabilities");
    });

    it("should show provider row with TuneIn chip when HAS_TUNEIN_SUPPORT is true", () => {
      const { container } = render(
        <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
      );

      expect(container.querySelectorAll(".rs-src")).toHaveLength(1);
      expect(container.querySelectorAll(".rs-sub-seg")).toHaveLength(1);

      expect(container.textContent).toContain("TuneIn");
      expect(container.textContent).toContain("Radio-Browser");
    });
  });

  describe("Pagination / auto-load", () => {
    const makePage = (count: number, startIndex: number, hasMore: boolean) => {
      const stations = Array.from({ length: count }, (_, i) => ({
        uuid: `station-${startIndex + i}`,
        name: `Station ${startIndex + i}`,
        country: "Testland",
      }));
      return { stations, has_more: hasMore };
    };

    const okPage = (body: unknown) =>
      ({ ok: true, status: 200, json: async () => body }) as Response;

    const offsetOf = (input: RequestInfo | URL) =>
      Number(new URL(String(input), "http://localhost").searchParams.get("offset") ?? "0");

    // Like a real observer: every observe() of a visible list end reports it at once.
    let observerRoots: (Element | Document | null | undefined)[];
    beforeEach(() => {
      observerRoots = [];
      vi.stubGlobal(
        "IntersectionObserver",
        class {
          constructor(
            private readonly cb: IntersectionObserverCallback,
            options?: IntersectionObserverInit
          ) {
            observerRoots.push(options?.root);
          }
          observe() {
            this.cb([{ isIntersecting: true } as IntersectionObserverEntry], this as never);
          }
          disconnect() {}
        }
      );
    });

    const search = (value: string) => {
      render(
        <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
      );
      fireEvent.change(screen.getByPlaceholderText("e.g. SWR3, BBC Radio…"), {
        target: { value },
      });
    };

    it("loads the next pages by itself until the provider has none, without a button", async () => {
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const offset = offsetOf(input);
        return okPage(makePage(10, offset, offset < 20));
      });
      vi.stubGlobal("fetch", fetchMock);

      search("test");

      expect(await screen.findByText("Station 29", {}, { timeout: 1500 })).toBeInTheDocument();
      expect(fetchMock.mock.calls.map(([input]) => offsetOf(input))).toEqual([0, 10, 20]);
      // The observer watches the end of the scrolling result list.
      expect(observerRoots.at(-1)).toBe(screen.getByRole("region", { name: "Search results" }));
      expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
      expect(screen.queryByText(/Maximum/)).not.toBeInTheDocument();
    });

    it("goes past 200 results while the provider has more", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL) => {
          const offset = offsetOf(input);
          return okPage(makePage(offset === 0 ? 200 : 10, offset === 0 ? 0 : 200, offset === 0));
        })
      );

      search("test");

      // 200 rendered rows are slow under coverage instrumentation.
      expect(await screen.findByText("Station 209", {}, { timeout: 8000 })).toBeInTheDocument();
    }, 10000);

    it("announces the loading page in a live spinner row", async () => {
      let resolveNext: (r: Response) => void = () => {};
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL) =>
          offsetOf(input) === 0
            ? okPage(makePage(10, 0, true))
            : new Promise<Response>((r) => (resolveNext = r))
        )
      );

      search("test");

      const row = (await screen.findByText("Loading...", {}, { timeout: 1500 })).closest("output");
      expect(row?.querySelectorAll(".wz-spinner")).toHaveLength(1);
      resolveNext(okPage(makePage(10, 10, false)));
      expect(await screen.findByText("Station 19")).toBeInTheDocument();
      expect(screen.queryByText("Loading...")).not.toBeInTheDocument();
    });

    it("stops after a failed page and retries on demand with focus kept in the list", async () => {
      let failNext = true;
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const offset = offsetOf(input);
        if (offset === 0) return okPage(makePage(10, 0, true));
        if (failNext) {
          failNext = false;
          return {
            ok: false,
            status: 500,
            json: async () => ({ detail: "Internal server error" }),
          } as Response;
        }
        return okPage(makePage(10, 10, false));
      });
      vi.stubGlobal("fetch", fetchMock);

      search("test");

      const retry = await screen.findByRole("button", { name: /Retry/ }, { timeout: 1500 });
      expect(screen.getByRole("alert")).toBeInTheDocument();
      // A failed page stops the auto-load: no further request without the user.
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(screen.getByText("Station 0")).toBeInTheDocument();

      retry.focus();
      fireEvent.click(retry);

      expect(await screen.findByText("Station 19")).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(screen.queryByRole("button", { name: /Retry/ })).not.toBeInTheDocument();
      expect(document.activeElement).toBe(screen.getByRole("region", { name: "Search results" }));
    });

    it("drops a running page when a new search starts", async () => {
      let resolveStale: () => void = () => {};
      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input), "http://localhost");
        const first = url.searchParams.get("q") === "test";
        if (first && offsetOf(input) === 10) {
          // Answers late unless the new search aborts it first.
          return new Promise<Response>((resolve, reject) => {
            resolveStale = () => resolve(okPage(makePage(10, 10, false)));
            init?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError"))
            );
          });
        }
        return okPage(makePage(10, first ? 0 : 50, first));
      });
      vi.stubGlobal("fetch", fetchMock);

      search("test");
      await screen.findByText("Loading...", {}, { timeout: 1500 });
      fireEvent.change(screen.getByPlaceholderText("e.g. SWR3, BBC Radio…"), {
        target: { value: "other" },
      });

      expect(await screen.findByText("Station 50", {}, { timeout: 1500 })).toBeInTheDocument();
      resolveStale();
      await new Promise((r) => setTimeout(r, 0));
      expect(screen.queryByText("Station 10")).not.toBeInTheDocument();
      expect(screen.queryByText("Station 0")).not.toBeInTheDocument();
    });
  });

  describe("Edit opens the preset's own tab (prefill per tab)", () => {
    const searchCalls = () =>
      vi
        .mocked(fetch)
        .mock.calls.map(([input]) => new URL(String(input), "http://localhost"))
        .filter((url) => url.pathname === "/api/radio/search");

    it.each(["tunein", "radiobrowser"] as const)(
      "%s: searches the station name in its provider and marks the saved station",
      async (tab) => {
        render(
          <RadioSearch
            isOpen={true}
            onStationSelect={mockOnStationSelect}
            onClose={mockOnClose}
            existingPreset={{
              station_uuid: "mock-bbc-1",
              station_name: "BBC Radio 1",
              station_url: "https://stream.example/other",
              source_tab: tab,
            }}
          />
        );

        const provider = tab === "tunein" ? "TuneIn" : "Radio-Browser";
        expect(screen.getByRole("radio", { name: provider })).toBeChecked();
        expect(screen.getByPlaceholderText("e.g. SWR3, BBC Radio…")).toHaveValue("BBC Radio 1");
        const row = await screen.findByRole(
          "button",
          { name: /BBC Radio 1 United Kingdom/ },
          { timeout: 1000 }
        );
        expect(row).toHaveAttribute("aria-current", "true");
        expect(vi.mocked(row.scrollIntoView).mock.contexts).toContain(row);
        expect(searchCalls().at(-1)?.searchParams.get("provider")).toBe(tab);
        expect(searchCalls().at(-1)?.searchParams.get("q")).toBe("BBC Radio 1");
        expect(searchCalls().at(-1)?.searchParams.get("search_type")).toBe("name");
      }
    );

    it("marks the station by its stream URL when the uuid differs", async () => {
      render(
        <RadioSearch
          isOpen={true}
          onStationSelect={mockOnStationSelect}
          onClose={mockOnClose}
          existingPreset={{
            station_uuid: "old-uuid",
            station_name: "BBC Radio 1",
            station_url: "https://stream.example/bbc1",
            source_tab: "radiobrowser",
          }}
        />
      );
      const row = await screen.findByRole(
        "button",
        { name: /BBC Radio 1 United Kingdom/ },
        { timeout: 1000 }
      );
      expect(row).toHaveAttribute("aria-current", "true");
    });

    it("keeps the field filled and marks nothing when the saved station is not found", async () => {
      render(
        <RadioSearch
          isOpen={true}
          onStationSelect={mockOnStationSelect}
          onClose={mockOnClose}
          existingPreset={{
            station_uuid: "gone-uuid",
            station_name: "BBC Radio 1",
            station_url: "https://stream.example/gone",
            source_tab: "radiobrowser",
          }}
        />
      );
      // Same name, other uuid and URL: a name alone never marks a row
      const row = await screen.findByRole(
        "button",
        { name: /BBC Radio 1 United Kingdom/ },
        { timeout: 1000 }
      );
      expect(row).not.toHaveAttribute("aria-current");
      expect(screen.getByPlaceholderText("e.g. SWR3, BBC Radio…")).toHaveValue("BBC Radio 1");
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("stream: fills name, stream URL and logo URL, also for a preset not entered by hand", () => {
      render(
        <RadioSearch
          isOpen={true}
          onStationSelect={mockOnStationSelect}
          onClose={mockOnClose}
          existingPreset={{
            station_uuid: "s12345",
            station_name: "Synced Radio",
            station_url: "https://example.com/synced.mp3",
            station_favicon: "https://example.com/synced.png",
            source_tab: "stream",
          }}
        />
      );
      expect(screen.getByRole("radio", { name: "Stream" })).toBeChecked();
      expect(screen.getByDisplayValue("Synced Radio")).toBeInTheDocument();
      expect(screen.getByDisplayValue("https://example.com/synced.mp3")).toBeInTheDocument();
      expect(screen.getByDisplayValue("https://example.com/synced.png")).toBeInTheDocument();
      expect(searchCalls()).toHaveLength(0);
    });

    const tuneinResolveCalls = () =>
      vi
        .mocked(fetch)
        .mock.calls.map(([input]) => new URL(String(input), "http://localhost"))
        .filter((url) => url.pathname.startsWith("/bmx/tunein/v1/playback/station/"));

    const openStreamTab = () => fireEvent.click(screen.getByRole("radio", { name: "Stream" }));

    it("radiobrowser: prefills the stream URL tab with its URL, name and logo", () => {
      render(
        <RadioSearch
          isOpen={true}
          onStationSelect={mockOnStationSelect}
          onClose={mockOnClose}
          existingPreset={{
            station_uuid: "mock-bbc-1",
            station_name: "BBC Radio 1",
            station_url: "https://stream.example/bbc1",
            station_favicon: "https://stream.example/bbc1.png",
            source_tab: "radiobrowser",
          }}
        />
      );
      openStreamTab();
      expect(screen.getByDisplayValue("BBC Radio 1")).toBeInTheDocument();
      expect(screen.getByDisplayValue("https://stream.example/bbc1")).toBeInTheDocument();
      expect(screen.getByDisplayValue("https://stream.example/bbc1.png")).toBeInTheDocument();
      expect(tuneinResolveCalls()).toHaveLength(0);
      expect(mockOnStationSelect).not.toHaveBeenCalled();
    });

    it("tunein: prefills the resolved stream URL with one request and saves a stream preset", async () => {
      const baseFetch = vi.mocked(fetch).getMockImplementation()!;
      vi.mocked(fetch).mockImplementation(async (input) =>
        String(input).includes("/bmx/tunein/v1/playback/station/s24939")
          ? ({
              ok: true,
              status: 200,
              json: async () => ({ audio: { streamUrl: "https://tunein.example/resolved.mp3" } }),
            } as Response)
          : baseFetch(input)
      );
      render(
        <RadioSearch
          isOpen={true}
          onStationSelect={mockOnStationSelect}
          onClose={mockOnClose}
          existingPreset={{
            station_uuid: "s24939",
            station_name: "BBC Radio 1",
            station_url: "",
            station_favicon: "https://tunein.example/logo.png",
            source_tab: "tunein",
          }}
        />
      );
      openStreamTab();
      expect(
        await screen.findByDisplayValue("https://tunein.example/resolved.mp3")
      ).toBeInTheDocument();
      expect(screen.getByDisplayValue("BBC Radio 1")).toBeInTheDocument();
      expect(screen.getByDisplayValue("https://tunein.example/logo.png")).toBeInTheDocument();
      expect(tuneinResolveCalls()).toHaveLength(1);
      expect(mockOnStationSelect).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
      await waitFor(() => expect(mockOnStationSelect).toHaveBeenCalledTimes(1));
      const [station, tab] = mockOnStationSelect.mock.calls[0]!;
      expect(tab).toBe("stream");
      expect(station.stationuuid).toMatch(/^manual-/);
      expect(station.url).toBe("https://tunein.example/resolved.mp3");
    });

    it("tunein: leaves the URL empty but fills name and logo when resolving fails", async () => {
      const baseFetch = vi.mocked(fetch).getMockImplementation()!;
      vi.mocked(fetch).mockImplementation(async (input) =>
        String(input).includes("/bmx/tunein/")
          ? ({ ok: false, status: 500, json: async () => ({}) } as Response)
          : baseFetch(input)
      );
      render(
        <RadioSearch
          isOpen={true}
          onStationSelect={mockOnStationSelect}
          onClose={mockOnClose}
          existingPreset={{
            station_uuid: "s24939",
            station_name: "BBC Radio 1",
            station_url: "",
            station_favicon: "https://tunein.example/logo.png",
            source_tab: "tunein",
          }}
        />
      );
      await waitFor(() => expect(tuneinResolveCalls()).toHaveLength(1));
      openStreamTab();
      expect(screen.getByDisplayValue("BBC Radio 1")).toBeInTheDocument();
      expect(screen.getByDisplayValue("https://tunein.example/logo.png")).toBeInTheDocument();
      expect(screen.getByPlaceholderText("Enter stream URL...")).toHaveValue("");
    });

    it("keeps the open dialog's tab and input when the preset list refreshes", async () => {
      const preset = {
        station_uuid: "mock-bbc-1",
        station_name: "BBC Radio 1",
        station_url: "https://stream.example/bbc1",
        source_tab: "radiobrowser" as const,
      };
      const dialog = (p: typeof preset) => (
        <RadioSearch
          isOpen={true}
          onStationSelect={mockOnStationSelect}
          onClose={mockOnClose}
          existingPreset={p}
        />
      );
      const { rerender } = render(dialog(preset));
      await screen.findByRole("button", { name: /BBC Radio 1 United Kingdom/ }, { timeout: 1000 });
      openStreamTab();
      fireEvent.change(screen.getByPlaceholderText("Enter stream URL..."), {
        target: { value: "https://typed.example/live.mp3" },
      });
      const calls = vi.mocked(fetch).mock.calls.length;

      // A refetch or a pushed presets event hands in a new object, also with changed content
      rerender(dialog({ ...preset }));
      rerender(dialog({ ...preset, station_url: "https://stream.example/other" }));

      expect(screen.getByRole("radio", { name: "Stream" })).toBeChecked();
      expect(screen.getByPlaceholderText("Enter stream URL...")).toHaveValue(
        "https://typed.example/live.mp3"
      );
      expect(vi.mocked(fetch).mock.calls).toHaveLength(calls);
    });

    it("reports the provider tab a station was saved from", async () => {
      render(
        <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
      );
      fireEvent.click(screen.getByText("Radio-Browser"));
      fireEvent.change(screen.getByPlaceholderText("e.g. SWR3, BBC Radio…"), {
        target: { value: "BBC" },
      });
      fireEvent.click(await screen.findByText("BBC Radio 1", {}, { timeout: 1000 }));
      fireEvent.click(await screen.findByRole("button", { name: /^Save/ }));
      await waitFor(() =>
        expect(mockOnStationSelect).toHaveBeenCalledWith(
          expect.objectContaining({ stationuuid: "mock-bbc-1" }),
          "radiobrowser"
        )
      );
    });
  });

  it("shows the clear button only with text; click clears and focuses the field", () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );
    const input = screen.getByRole("searchbox");
    expect(screen.queryByRole("button", { name: "Clear search field" })).toBeNull();
    fireEvent.change(input, { target: { value: "BBC" } });
    const clear = screen.getByRole("button", { name: "Clear search field" });
    clear.focus();
    fireEvent.click(clear);
    expect(input).toHaveValue("");
    expect(input).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Clear search field" })).toBeNull();
  });
});
