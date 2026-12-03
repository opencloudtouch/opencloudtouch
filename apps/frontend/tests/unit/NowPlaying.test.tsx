/**
 * Tests for NowPlaying.tsx
 *
 * User Story: "Als User möchte ich sehen was gerade abgespielt wird"
 *
 * Focus: Functional tests for now playing display
 * - Show track, artist, station info
 * - Show album art or placeholder
 * - Play/Pause overlay on album art
 * - Handle missing data gracefully
 * - Empty state when nothing playing
 */

import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import NowPlaying from "../../src/components/NowPlaying";

describe("NowPlaying Component", () => {
  describe("Empty State", () => {
    it("should show empty state when nowPlaying is null", () => {
      const { container } = render(<NowPlaying nowPlaying={null} />);

      expect(screen.getByText("No playback")).toBeInTheDocument();
      expect(container.querySelector(".ui-np")).toHaveAttribute("data-state", "none");
      expect(container.querySelector(".ui-np-empty")).toBeInTheDocument();
    });

    it("should show empty state when nowPlaying is undefined", () => {
      render(<NowPlaying />);

      expect(screen.getByText("No playback")).toBeInTheDocument();
    });

    it("should show the standby hint in the same silhouette when the device is on standby", () => {
      const { container } = render(<NowPlaying nowPlaying={null} standby />);

      expect(container.querySelector(".ui-np")).toHaveAttribute("data-state", "standby");
      expect(screen.getByText("Device on standby. Switch it on to listen.")).toBeInTheDocument();
    });
  });

  describe("Now Playing Display", () => {
    it("should display station, track, and artist when all provided", () => {
      const nowPlaying = {
        station: "Radio Paradise",
        track: "Imagine",
        artist: "John Lennon",
        play_status: "PLAY_STATE",
      };

      render(<NowPlaying nowPlaying={nowPlaying} />);

      expect(screen.getByText("Radio Paradise")).toBeInTheDocument();
      // the title is a marquee: the text is also in its tooltip (hidden from assistive technology)
      expect(screen.getByText("Imagine", { selector: ".ui-trunc-inner" })).toBeInTheDocument();
      expect(screen.getByText("John Lennon")).toBeInTheDocument();
    });

    it("should say in words what the device does", () => {
      const { rerender } = render(
        <NowPlaying nowPlaying={{ station: "S", play_status: "PLAY_STATE" }} />
      );
      expect(screen.getByText("Playing")).toBeInTheDocument();

      rerender(<NowPlaying nowPlaying={{ station: "S", play_status: "PAUSE_STATE" }} />);
      expect(screen.getByText("Paused")).toBeInTheDocument();

      rerender(<NowPlaying nowPlaying={{ station: "S", play_status: "BUFFERING_STATE" }} />);
      expect(screen.getByText("Starting…")).toBeInTheDocument();
    });

    it("should display album art when art_url provided", () => {
      const nowPlaying = {
        art_url: "https://example.com/art.jpg",
        station: "Test Station",
        track: "Test Track",
        play_status: "PLAY_STATE",
      };

      const { container } = render(<NowPlaying nowPlaying={nowPlaying} />);

      const img = container.querySelector(".ui-np-art img");
      expect(img).toHaveAttribute("src", "https://example.com/art.jpg");
    });

    it("should show the initials of the station when there is no album art", () => {
      const nowPlaying = {
        station: "Test Station",
        track: "Test Track",
        play_status: "PLAY_STATE",
      };

      const { container } = render(<NowPlaying nowPlaying={nowPlaying} />);

      expect(container.querySelector(".ui-np-art img")).not.toBeInTheDocument();
      expect(container.querySelector(".ui-np-art .ui-avatar-text")).toHaveTextContent("TS");
    });

    it("should fall back to the initials when the image cannot be loaded", () => {
      const nowPlaying = {
        art_url: "https://example.com/broken.jpg",
        station: "Test Station",
        play_status: "PLAY_STATE",
      };

      const { container } = render(<NowPlaying nowPlaying={nowPlaying} />);

      fireEvent.error(container.querySelector(".ui-np-art img")!);
      expect(container.querySelector(".ui-np-art")).toHaveAttribute("data-failed");
      expect(container.querySelector(".ui-np-art .ui-avatar-text")).toHaveTextContent("TS");
    });

    it("should replace the station line while a switch is running", () => {
      const nowPlaying = { station: "SWR3", play_status: "PLAY_STATE", source: "INTERNET_RADIO" };

      render(<NowPlaying nowPlaying={nowPlaying} headerLabel="Switching to AUX…" />);

      expect(screen.getByText("Switching to AUX…")).toBeInTheDocument();
      expect(screen.queryByText("SWR3", { selector: ".ui-np-station *" })).not.toBeInTheDocument();
    });

    it("should show an icon tile instead of initials for AUX and Bluetooth without cover", () => {
      const { container, rerender } = render(
        <NowPlaying nowPlaying={{ play_status: "PLAY_STATE", source: "AUX" }} />
      );
      expect(container.querySelector(".ui-np-art")).toHaveClass("ui-avatar--source");
      expect(container.querySelector("img")).not.toBeInTheDocument();

      rerender(
        <NowPlaying nowPlaying={{ track: "T", play_status: "PLAY_STATE", source: "BLUETOOTH" }} />
      );
      expect(container.querySelector(".ui-np-art")).toHaveClass("ui-avatar--source");

      rerender(
        <NowPlaying
          nowPlaying={{
            track: "T",
            art_url: "http://x/y.jpg",
            play_status: "PLAY_STATE",
            source: "BLUETOOTH",
          }}
        />
      );
      expect(container.querySelector(".ui-np-art")).not.toHaveClass("ui-avatar--source");
      expect(container.querySelector("img")).toBeInTheDocument();
    });
  });

  describe("Missing Data Handling", () => {
    it('should show "No station" when station not provided', () => {
      const nowPlaying = {
        track: "Test Track",
        play_status: "PLAY_STATE",
      };

      render(<NowPlaying nowPlaying={nowPlaying} />);

      expect(screen.getByText("No station")).toBeInTheDocument();
    });

    it("should keep the title slot empty when track not provided", () => {
      const nowPlaying = {
        station: "Test Station",
        play_status: "PLAY_STATE",
      };

      const { container } = render(<NowPlaying nowPlaying={nowPlaying} />);

      expect(container.querySelector(".ui-np-title")).toBeEmptyDOMElement();
    });

    it("should keep the artist slot empty when artist not provided", () => {
      const nowPlaying = {
        station: "Test Station",
        track: "Test Track",
        play_status: "PLAY_STATE",
      };

      const { container } = render(<NowPlaying nowPlaying={nowPlaying} />);

      expect(container.querySelector(".ui-np-artist")).toBeEmptyDOMElement();
    });

    it("should display artist when provided", () => {
      const nowPlaying = {
        station: "Test Station",
        track: "Test Track",
        artist: "Test Artist",
        play_status: "PLAY_STATE",
      };

      render(<NowPlaying nowPlaying={nowPlaying} />);

      expect(screen.getByText("Test Artist")).toBeInTheDocument();
    });
  });

  describe("Source tile", () => {
    const tileOf = (source: string, station = "X") => {
      render(<NowPlaying nowPlaying={{ station, source, play_status: "PLAY_STATE" }} />);
    };

    it("should name the source for assistive technology (Bluetooth)", () => {
      tileOf("BLUETOOTH", "My Phone");
      expect(screen.getByRole("img", { name: "Bluetooth" })).toBeInTheDocument();
    });

    it.each([
      ["INTERNET_RADIO", "Radio"],
      ["TUNEIN", "Radio"],
      ["AUX", "AUX"],
      ["AIRPLAY", "AirPlay"],
      ["TV", "TV / HDMI"],
      ["SPOTIFY", "Spotify"],
    ])("should show a tile for %s", (source, name) => {
      tileOf(source);
      expect(screen.getByRole("img", { name })).toBeInTheDocument();
    });

    it("should not show a tile when no source provided", () => {
      const { container } = render(
        <NowPlaying nowPlaying={{ station: "Some Station", play_status: "PLAY_STATE" }} />
      );

      expect(container.querySelector(".ui-np-head .ui-avatar")).not.toBeInTheDocument();
    });
  });

  describe("Source names in the station line", () => {
    it('should show "Bluetooth" for BLUETOOTH source without station', () => {
      render(<NowPlaying nowPlaying={{ source: "BLUETOOTH", play_status: "PLAY_STATE" }} />);

      expect(screen.getByText("Bluetooth", { selector: ".ui-trunc-inner" })).toBeInTheDocument();
    });

    it("should show source and device name for BLUETOOTH source with station", () => {
      const nowPlaying = {
        station: "iPhone von Max",
        source: "BLUETOOTH",
        play_status: "PLAY_STATE",
      };

      render(<NowPlaying nowPlaying={nowPlaying} />);

      expect(screen.getByText("Bluetooth · iPhone von Max")).toBeInTheDocument();
    });

    it('should show "No station" for non-BLUETOOTH source without station', () => {
      render(<NowPlaying nowPlaying={{ source: "INTERNET_RADIO", play_status: "PLAY_STATE" }} />);

      expect(screen.getByText("No station")).toBeInTheDocument();
    });

    it.each([
      ["AUX", "AUX"],
      ["AIRPLAY", "AirPlay"],
      ["DLNA", "DLNA"],
      ["TV", "TV / HDMI"],
    ])("should show the name of %s", (source, label) => {
      render(<NowPlaying nowPlaying={{ source, play_status: "PLAY_STATE" }} />);

      expect(screen.getByText(label, { selector: ".ui-trunc-inner" })).toBeInTheDocument();
    });
  });

  describe("Feature Toggle (HAS_TUNEIN_SUPPORT)", () => {
    it("should not show a tile for TUNEIN source when HAS_TUNEIN_SUPPORT is false", async () => {
      vi.resetModules();
      vi.doMock("../../src/config/capabilities", () => ({ HAS_TUNEIN_SUPPORT: false }));
      const { default: NowPlayingGated } = await import("../../src/components/NowPlaying");

      const nowPlaying = {
        station: "TuneIn Station",
        source: "TUNEIN",
        play_status: "PLAY_STATE",
      };

      const { container } = render(<NowPlayingGated nowPlaying={nowPlaying} />);

      expect(container.querySelector(".ui-np-head .ui-avatar")).not.toBeInTheDocument();

      vi.doUnmock("../../src/config/capabilities");
    });

    it("should always show the Radio tile for INTERNET_RADIO regardless of flag", async () => {
      vi.resetModules();
      vi.doMock("../../src/config/capabilities", () => ({ HAS_TUNEIN_SUPPORT: false }));
      const { default: NowPlayingGated } = await import("../../src/components/NowPlaying");

      const nowPlaying = {
        station: "Radio FM",
        source: "INTERNET_RADIO",
        play_status: "PLAY_STATE",
      };

      render(<NowPlayingGated nowPlaying={nowPlaying} />);

      expect(screen.getByRole("img", { name: "Radio" })).toBeInTheDocument();

      vi.doUnmock("../../src/config/capabilities");
    });
  });
});
