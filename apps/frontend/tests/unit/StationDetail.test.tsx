import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import StationDetail from "../../src/components/StationDetail";
import { i18next } from "../../src/i18n";

const mockStation = {
  uuid: "abc-123",
  name: "SWR3",
  url: "https://swr3.example.com/stream.mp3",
  homepage: "https://www.swr3.de",
  favicon: "https://swr3.example.com/logo.png",
  tags: ["pop", "rock", "news"],
  country: "Germany",
  codec: "MP3",
  bitrate: 128,
  provider: "radiobrowser",
};

describe("StationDetail Component", () => {
  const mockOnBack = vi.fn();
  const mockOnSelect = vi.fn();

  beforeEach(() => {
    mockOnBack.mockClear();
    mockOnSelect.mockClear();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const urlStr = String(input);
        if (urlStr.includes("not-found-uuid")) {
          return { ok: false, status: 404 } as Response;
        }
        return {
          ok: true,
          status: 200,
          json: async () => mockStation,
        } as Response;
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows loading state initially", () => {
    render(<StationDetail stationUuid="abc-123" onBack={mockOnBack} onSelect={mockOnSelect} />);
    expect(screen.getByText("Loading...")).toBeInTheDocument();
  });

  it("displays station details after loading", async () => {
    render(<StationDetail stationUuid="abc-123" onBack={mockOnBack} onSelect={mockOnSelect} />);

    await waitFor(() => {
      expect(screen.getByText("SWR3")).toBeInTheDocument();
    });

    expect(screen.getByText("Germany")).toBeInTheDocument();
    expect(screen.getByText("MP3")).toBeInTheDocument();
    expect(screen.getByText("128 kbps")).toBeInTheDocument();
    expect(screen.getByText("pop")).toBeInTheDocument();
    expect(screen.getByText("rock")).toBeInTheDocument();
    expect(screen.getByText("news")).toBeInTheDocument();
  });

  it("renders favicon image", async () => {
    render(<StationDetail stationUuid="abc-123" onBack={mockOnBack} onSelect={mockOnSelect} />);

    await waitFor(() => {
      expect(screen.getByText("SWR3")).toBeInTheDocument();
    });

    const img = document.querySelector(".sd-favicon") as HTMLImageElement;
    expect(img).not.toBeNull();
    expect(img.src).toBe("https://swr3.example.com/logo.png");
  });

  it("renders homepage link with target _blank", async () => {
    render(<StationDetail stationUuid="abc-123" onBack={mockOnBack} onSelect={mockOnSelect} />);

    await waitFor(() => {
      expect(screen.getByText("SWR3")).toBeInTheDocument();
    });

    const link = screen.getByText("www.swr3.de") as HTMLAnchorElement;
    expect(link.href).toBe("https://www.swr3.de/");
    expect(link.target).toBe("_blank");
    expect(link.rel).toContain("noopener");
  });

  describe("malformed homepage (PLAY-16)", () => {
    function stubStation(homepage: string) {
      vi.stubGlobal(
        "fetch",
        vi.fn(
          async () =>
            ({
              ok: true,
              status: 200,
              json: async () => ({ ...mockStation, homepage }),
            }) as Response
        )
      );
    }

    it("does not crash and shows the raw text without a link", async () => {
      stubStation("not a url");
      render(<StationDetail stationUuid="abc-123" onBack={mockOnBack} onSelect={mockOnSelect} />);

      await waitFor(() => {
        expect(screen.getByText("SWR3")).toBeInTheDocument();
      });

      expect(screen.getByText("not a url")).toBeInTheDocument();
      expect(screen.queryByRole("link")).not.toBeInTheDocument();
    });

    it("does not render a link for non-http schemes", async () => {
      stubStation("javascript:alert(1)");
      render(<StationDetail stationUuid="abc-123" onBack={mockOnBack} onSelect={mockOnSelect} />);

      await waitFor(() => {
        expect(screen.getByText("SWR3")).toBeInTheDocument();
      });

      expect(screen.queryByRole("link")).not.toBeInTheDocument();
    });
  });

  it("calls onBack when back button clicked", async () => {
    render(<StationDetail stationUuid="abc-123" onBack={mockOnBack} onSelect={mockOnSelect} />);

    await waitFor(() => {
      expect(screen.getByText("SWR3")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(mockOnBack).toHaveBeenCalledTimes(1);
  });

  it("calls onSelect with station data when preset button clicked", async () => {
    render(<StationDetail stationUuid="abc-123" onBack={mockOnBack} onSelect={mockOnSelect} />);

    await waitFor(() => {
      expect(screen.getByText("SWR3")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText("Save as preset"));
    expect(mockOnSelect).toHaveBeenCalledWith(mockStation);
  });

  it("shows error when station not found", async () => {
    render(
      <StationDetail stationUuid="not-found-uuid" onBack={mockOnBack} onSelect={mockOnSelect} />
    );

    await waitFor(() => {
      expect(screen.getByText("Failed to load. Please try again.")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(mockOnBack).toHaveBeenCalledTimes(1);
  });

  it("shows error on network failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Network error")));

    render(<StationDetail stationUuid="abc-123" onBack={mockOnBack} onSelect={mockOnSelect} />);

    await waitFor(() => {
      expect(screen.getByText(i18next.t("errors.networkFailed"))).toBeInTheDocument();
      expect(document.body.textContent).not.toContain("Network error"); // translated message only
    });
  });

  describe("focus and action states", () => {
    it("keeps the focus inside the view while loading, then moves it to the station heading", async () => {
      render(<StationDetail stationUuid="abc-123" onBack={mockOnBack} onSelect={mockOnSelect} />);
      expect(document.querySelector(".sd")).toContainElement(document.activeElement as HTMLElement);

      const heading = await screen.findByRole("heading", { name: "SWR3" });
      await waitFor(() => expect(heading).toHaveFocus());
    });

    it("moves the focus to Back when the station cannot be loaded", async () => {
      render(
        <StationDetail stationUuid="not-found-uuid" onBack={mockOnBack} onSelect={mockOnSelect} />
      );
      const back = await screen.findByRole("button", { name: "Back" });
      await waitFor(() => expect(back).toHaveFocus());
    });

    it("shows progress on the busy action, keeps it focusable and ignores clicks", async () => {
      render(
        <StationDetail
          stationUuid="abc-123"
          onBack={mockOnBack}
          onSelect={mockOnSelect}
          busy
          busyLabel="Saving …"
        />
      );
      const action = await screen.findByRole("button", { name: "Saving …" });
      expect(action).toHaveAttribute("aria-disabled", "true");
      expect(action).toHaveAttribute("aria-busy", "true");
      expect(action).not.toBeDisabled();
      action.focus();
      fireEvent.click(action);
      expect(mockOnSelect).not.toHaveBeenCalled();
      expect(action).toHaveFocus();
    });

    it("shows a failed action inline with Retry", async () => {
      const onRetry = vi.fn();
      render(
        <StationDetail
          stationUuid="abc-123"
          onBack={mockOnBack}
          onSelect={mockOnSelect}
          selectError="The station could not be saved."
          onRetrySelect={onRetry}
        />
      );
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent("The station could not be saved.");
      fireEvent.click(within(alert).getByRole("button", { name: i18next.t("common.retry") }));
      expect(onRetry).toHaveBeenCalledTimes(1);
    });
  });
});
