import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import RadioSearch from "../../src/components/RadioSearch";
import { i18next } from "../../src/i18n";

describe("RadioSearch Component", () => {
  const mockOnStationSelect = vi.fn();
  const mockOnClose = vi.fn();
  const mockStations = [
    { uuid: "mock-bbc-1", name: "BBC Radio 1", country: "United Kingdom" },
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

    fireEvent.click(screen.getByText("RadioBrowser"));
    expect(screen.getByPlaceholderText("e.g. SWR3, BBC Radio…")).toHaveValue("rock");
  });

  it("shows the type and source choice above the search field and the stream form", () => {
    const { container } = render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );
    const before = (a: Element | null, b: Element | null) =>
      !!a && !!b && !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

    expect(before(container.querySelector(".rs-chips"), container.querySelector(".ui-search"))).toBe(true);
    fireEvent.click(container.querySelector('[data-test="manual-stream-mode"]')!);
    expect(before(container.querySelector(".rs-chips"), container.querySelector(".rs-manual"))).toBe(true);
  });

  it("offers the search type and the source as two single-choice groups", () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );
    const type = screen.getByRole("radiogroup", { name: "Search by" });
    const source = screen.getByRole("radiogroup", { name: "Source" });
    expect(within(type).getAllByRole("radio").map((r) => r.textContent)).toEqual([
      "Name",
      "Country",
      "Genre",
    ]);
    expect(within(source).getAllByRole("radio").map((r) => r.textContent)).toEqual([
      "TuneIn",
      "RadioBrowser",
      "Stream URL",
    ]);
    expect(within(type).getByRole("radio", { name: "Name" })).toHaveAttribute("aria-checked", "true");
    expect(within(source).getByRole("radio", { name: "TuneIn" })).toHaveAttribute("aria-checked", "true");
  });

  it("keeps the test hooks of the search field, the results and the buttons", async () => {
    render(
      <RadioSearch
        isOpen={true}
        onStationSelect={mockOnStationSelect}
        onClose={mockOnClose}
        hasExistingPreset
        onDelete={vi.fn()}
      />
    );
    expect(document.querySelector("input.rs-search")).toBe(screen.getByRole("searchbox"));
    expect(document.querySelector(".rs-results")).toBeInTheDocument();
    expect(document.querySelector(".rs-close")).toBe(
      screen.getByRole("button", { name: "Close search" })
    );
    expect(document.querySelector(".rs-delete-btn")).toBeInTheDocument();
    expect(document.getElementById("rs-title")).toHaveTextContent("Search Radio Stations");

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "BBC" } });
    await screen.findByText("BBC Radio 1", {}, { timeout: 2000 });
    expect(document.querySelectorAll(".rs-item").length).toBeGreaterThan(0);
  });

  it("closes with the Close button of the footer", () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(mockOnClose).toHaveBeenCalledTimes(1);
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
    await waitFor(() => {
      const fetchCalls = (fetch as ReturnType<typeof vi.fn>).mock.calls;
      const lastCall = fetchCalls[fetchCalls.length - 1];
      expect(String(lastCall[0])).toContain("search_type=country");
    }, { timeout: 700 });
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

  it("displays search results", async () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    const searchInput = screen.getByPlaceholderText("e.g. SWR3, BBC Radio\u2026");
    fireEvent.change(searchInput, { target: { value: "BBC" } });

    await waitFor(
      () => {
        expect(screen.getByText("BBC Radio 1")).toBeInTheDocument();
      },
      { timeout: 700 }
    );
  });

  it("filters results based on search query", async () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    const searchInput = screen.getByPlaceholderText("e.g. SWR3, BBC Radio\u2026");
    fireEvent.change(searchInput, { target: { value: "NPR" } });

    await waitFor(
      () => {
        expect(screen.getByText("NPR (National Public Radio)")).toBeInTheDocument();
        expect(screen.queryByText("BBC Radio 1")).not.toBeInTheDocument();
      },
      { timeout: 700 }
    );
  });

  it("shows empty state when no results found", async () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    const searchInput = screen.getByPlaceholderText("e.g. SWR3, BBC Radio\u2026");
    fireEvent.change(searchInput, { target: { value: "nonexistent" } });

    await waitFor(
      () => {
        expect(screen.getByText("No stations found")).toBeInTheDocument();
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

    await waitFor(
      () => {
        const stationButton = screen.getByText("BBC Radio 1");
        fireEvent.click(stationButton);
      },
      { timeout: 700 }
    );

    // Should show detail view (station name from fetch)
    await waitFor(() => {
      expect(screen.getByText("Save as preset")).toBeInTheDocument();
    });
  });

  it("hides search results when detail view is open", async () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    const searchInput = screen.getByPlaceholderText("e.g. SWR3, BBC Radio\u2026");
    fireEvent.change(searchInput, { target: { value: "BBC" } });

    await waitFor(
      () => {
        const stationButton = screen.getByText("BBC Radio 1");
        fireEvent.click(stationButton);
      },
      { timeout: 700 }
    );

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

  it("is case-insensitive when searching", async () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    const searchInput = screen.getByPlaceholderText("e.g. SWR3, BBC Radio\u2026");
    fireEvent.change(searchInput, { target: { value: "FRANCE" } });

    await waitFor(
      () => {
        expect(screen.getByText("France Inter")).toBeInTheDocument();
      },
      { timeout: 700 }
    );
  });

  it("displays error message on API failure", async () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
    );

    const searchInput = screen.getByPlaceholderText("e.g. SWR3, BBC Radio\u2026");
    fireEvent.change(searchInput, { target: { value: "ERROR_503" } });

    await waitFor(
      () => {
        expect(screen.getByText("Station search failed. Please try again.")).toBeInTheDocument();
      },
      { timeout: 700 }
    );
  });

  it("shows the translated reason when the search endpoint answers with a problem document", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({ type: "service_unavailable", title: "Service Unavailable", status: 503, detail: "x" }),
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
        expect(document.querySelector(".rs-results [role=alert]")).toHaveTextContent("Service unavailable");
      },
      { timeout: 700 }
    );
  });

  it("handles network errors gracefully", async () => {
    // Override fetch to throw network error
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("Network error"))
    );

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
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />,
    );

    const dialog = document.querySelector("dialog")!;
    const cancel = new Event("cancel", { cancelable: true });
    dialog.dispatchEvent(cancel);

    expect(cancel.defaultPrevented).toBe(true);
    expect(mockOnClose).toHaveBeenCalledTimes(1);
  });

  it("does not close on non-Escape key on overlay", () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />,
    );

    const overlay = document.querySelector(".dlg-overlay")!;
    fireEvent.keyDown(overlay, { key: "Tab" });

    expect(mockOnClose).not.toHaveBeenCalled();
  });

  it("overlay is presentational for a11y", () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />,
    );

    const overlay = document.querySelector(".dlg-overlay")!;
    expect(overlay).toHaveAttribute("role", "presentation");
  });

  it("modal uses the native dialog element labelled by its title", () => {
    render(
      <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />,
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
    fireEvent.click(screen.getByText("RadioBrowser"));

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
    await waitFor(() => {
      expect(screen.getByText("NPR (National Public Radio)")).toBeInTheDocument();
      expect(screen.queryByText("BBC Radio 1")).not.toBeInTheDocument();
    }, { timeout: 700 });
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

      fireEvent.click(screen.getByText("Stream URL"));

      expect(screen.queryByText("BBC Radio 1")).not.toBeInTheDocument();
      expect(screen.getByPlaceholderText("Enter stream URL...")).toBeInTheDocument();
    });

    it("disables submit for an invalid optional logo URL", () => {
      render(
        <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
      );

      fireEvent.click(screen.getByText("Stream URL"));

      fireEvent.change(screen.getByPlaceholderText("Enter stream URL..."), {
        target: { value: "https://example.com/live.mp3" },
      });
      fireEvent.change(screen.getByPlaceholderText("Station name"), {
        target: { value: "Test Radio" },
      });
      fireEvent.change(screen.getByPlaceholderText("Logo URL (optional)"), {
        target: { value: "not-a-url" },
      });

      const submit = screen.getByRole("button", { name: "Use station" });
      expect(submit).toHaveAttribute("aria-disabled", "true");
      expect(submit).toHaveAccessibleDescription("Enter a valid stream URL and a station name.");
      fireEvent.click(submit);
      expect(mockOnStationSelect).not.toHaveBeenCalled();
    });

    it("shows visible labels for the three fields of the stream form", () => {
      render(
        <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
      );
      fireEvent.click(screen.getByText("Stream URL"));

      expect(screen.getByLabelText("Stream URL", { selector: "input" })).toHaveAttribute(
        "data-test",
        "manual-stream-url"
      );
      expect(screen.getByLabelText("Station name")).toHaveAttribute(
        "data-test",
        "manual-station-name"
      );
      expect(screen.getByLabelText("Logo URL (optional)")).toHaveAttribute(
        "data-test",
        "manual-favicon-url"
      );
    });

    it("shows a popup and keeps the dialog open when saving fails", async () => {
      mockOnStationSelect.mockRejectedValueOnce(new Error("Stream URL is not reachable"));

      render(
        <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
      );

      fireEvent.click(screen.getByText("Stream URL"));

      fireEvent.change(screen.getByPlaceholderText("Enter stream URL..."), {
        target: { value: "https://example.com/broken.mp3" },
      });
      fireEvent.change(screen.getByPlaceholderText("Station name"), {
        target: { value: "Broken Radio" },
      });

      fireEvent.click(screen.getByRole("button", { name: "Use station" }));

      await waitFor(() => {
        expect(screen.getByText("Stream error")).toBeInTheDocument();
        expect(screen.getByText("The stream URL is not reachable.")).toBeInTheDocument();
      });

      expect(mockOnClose).not.toHaveBeenCalled();
      expect(screen.getByDisplayValue("https://example.com/broken.mp3")).toBeInTheDocument();
      expect(screen.getByDisplayValue("Broken Radio")).toBeInTheDocument();
    });

    it("Escape closes only the stream error, not RadioSearch", async () => {
      mockOnStationSelect.mockRejectedValueOnce(
        new Error("Stream URL is not reachable"),
      );

      render(
        <RadioSearch
          isOpen={true}
          onStationSelect={mockOnStationSelect}
          onClose={mockOnClose}
        />,
      );

      fireEvent.click(screen.getByText("Stream URL"));
      fireEvent.change(screen.getByPlaceholderText("Enter stream URL..."), {
        target: { value: "https://example.com/broken.mp3" },
      });
      fireEvent.change(screen.getByPlaceholderText("Station name"), {
        target: { value: "Broken Radio" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Use station" }));

      await screen.findByRole("alertdialog");
      const okButton = screen.getByRole("button", { name: "OK" });
      expect(okButton).toHaveFocus();

      fireEvent(
        screen.getByRole("alertdialog"),
        new Event("cancel", { cancelable: true })
      );

      await waitFor(() =>
        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
      );
      expect(mockOnClose).not.toHaveBeenCalled();
      expect(
        screen.getByDisplayValue("https://example.com/broken.mp3"),
      ).toBeInTheDocument();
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
      fireEvent.click(screen.getByRole("button", { name: "Use station" }));
      await waitFor(() =>
        expect(mockOnStationSelect).toHaveBeenCalledWith(
          expect.objectContaining({
            stationuuid: "manual-existing-123",
            name: "Renamed Radio",
          })
        )
      );
    });

    it("generates a new manual UUID for a new preset", async () => {
      render(
        <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
      );
      fireEvent.click(screen.getByText("Stream URL"));
      fireEvent.change(screen.getByPlaceholderText("Enter stream URL..."), {
        target: { value: "https://example.com/live.mp3" },
      });
      fireEvent.change(screen.getByPlaceholderText("Station name"), {
        target: { value: "New Radio" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Use station" }));
      await waitFor(() =>
        expect(mockOnStationSelect).toHaveBeenCalledWith(
          expect.objectContaining({
            stationuuid: expect.stringMatching(/^manual-\d+$/),
            name: "New Radio",
          })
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
        <RadioSearchGated isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
      );

      // The provider row must still offer the manual mode with a single provider.
      const groups = container.querySelectorAll(".ui-seg");
      expect(groups.length).toBe(2);
      expect(container.textContent).toContain("RadioBrowser");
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

      const groups = container.querySelectorAll(".ui-seg");
      expect(groups.length).toBe(2);

      expect(container.textContent).toContain("TuneIn");
      expect(container.textContent).toContain("RadioBrowser");
    });
  });

  describe("Pagination / Load More", () => {
    const makePage = (count: number, startIndex: number, hasMore: boolean) => {
      const stations = Array.from({ length: count }, (_, i) => ({
        uuid: `station-${startIndex + i}`,
        name: `Station ${startIndex + i}`,
        country: "Testland",
      }));
      return { stations, has_more: hasMore };
    };

    const searchAndWait = async (value: string) => {
      const searchInput = screen.getByPlaceholderText("e.g. SWR3, BBC Radio\u2026");
      fireEvent.change(searchInput, { target: { value } });
      await waitFor(
        () => {
          expect(screen.getByText("Station 0")).toBeInTheDocument();
        },
        { timeout: 700 }
      );
    };

    it("shows Load More button when has_more is true", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({
          ok: true,
          status: 200,
          json: async () => makePage(10, 0, true),
        } as Response))
      );

      render(
        <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
      );

      await searchAndWait("test");

      const loadMoreBtn = screen.getByRole("button", { name: "Load more" });
      expect(loadMoreBtn).toBeInTheDocument();
      expect(loadMoreBtn).toHaveTextContent("Load more");
    });

    it("loads more results when Load More is clicked", async () => {
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const urlString = String(input);
        const url = new URL(urlString, "http://localhost");
        const offsetParam = parseInt(url.searchParams.get("offset") || "0", 10);

        if (offsetParam === 0) {
          return {
            ok: true,
            status: 200,
            json: async () => makePage(10, 0, true),
          } as Response;
        }
        return {
          ok: true,
          status: 200,
          json: async () => makePage(10, 10, false),
        } as Response;
      });
      vi.stubGlobal("fetch", fetchMock);

      render(
        <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
      );

      await searchAndWait("test");

      const loadMoreBtn = screen.getByRole("button", { name: "Load more" });
      fireEvent.click(loadMoreBtn);

      await waitFor(() => {
        expect(screen.getByText("Station 10")).toBeInTheDocument();
      });

      // Verify second fetch used offset=10
      const secondCall = fetchMock.mock.calls.find((call) => {
        const u = new URL(String(call[0]), "http://localhost");
        return u.searchParams.get("offset") === "10";
      });
      expect(secondCall).toBeDefined();

      // All 20 results visible
      expect(screen.getByText("Station 0")).toBeInTheDocument();
      expect(screen.getByText("Station 19")).toBeInTheDocument();

      // Load More hidden after has_more=false
      expect(document.querySelector(".rs-more")).not.toBeInTheDocument();
    });

    it("hides Load More button when has_more is false", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({
          ok: true,
          status: 200,
          json: async () => makePage(5, 0, false),
        } as Response))
      );

      render(
        <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
      );

      const searchInput = screen.getByPlaceholderText("e.g. SWR3, BBC Radio\u2026");
      fireEvent.change(searchInput, { target: { value: "test" } });

      await waitFor(
        () => {
          expect(screen.getByText("Station 0")).toBeInTheDocument();
        },
        { timeout: 700 }
      );

      expect(document.querySelector(".rs-more")).not.toBeInTheDocument();
    });

    it("shows max reached message when results >= 200", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({
          ok: true,
          status: 200,
          json: async () => makePage(200, 0, true),
        } as Response))
      );

      render(
        <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
      );

      const searchInput = screen.getByPlaceholderText("e.g. SWR3, BBC Radio\u2026");
      fireEvent.change(searchInput, { target: { value: "test" } });

      await waitFor(
        () => {
          expect(screen.getByText("Station 0")).toBeInTheDocument();
        },
        { timeout: 700 }
      );

      const maxReached = document.querySelector(".rs-note--max");
      expect(maxReached).toBeInTheDocument();
      // Load More should NOT appear even though has_more=true (MAX_RESULTS reached)
      expect(document.querySelector(".rs-more")).not.toBeInTheDocument();
    });

    it("handles load more API error", async () => {
      let callCount = 0;
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => {
          callCount++;
          if (callCount === 1) {
            return {
              ok: true,
              status: 200,
              json: async () => makePage(10, 0, true),
            } as Response;
          }
          return {
            ok: false,
            status: 500,
            json: async () => ({ detail: "Internal server error" }),
          } as Response;
        })
      );

      render(
        <RadioSearch isOpen={true} onStationSelect={mockOnStationSelect} onClose={mockOnClose} />
      );

      await searchAndWait("test");

      const loadMoreBtn = screen.getByRole("button", { name: "Load more" });
      fireEvent.click(loadMoreBtn);

      await waitFor(() => {
        expect(document.querySelector(".rs-results [role=alert]")).toBeInTheDocument();
      });
    });
  });
});
