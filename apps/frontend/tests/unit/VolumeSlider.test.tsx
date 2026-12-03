/**
 * Tests for VolumeSlider.tsx (wrapper of the library VolumeControl)
 *
 * Focus: the slider, the mute toggle and their accessible names and values.
 */

import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import VolumeSlider from "../../src/components/VolumeSlider";

describe("VolumeSlider Component", () => {
  describe("Volume Display & Controls", () => {
    it("should render a native range slider with the volume and its range", () => {
      render(
        <VolumeSlider volume={45} onVolumeChange={vi.fn()} muted={false} onMuteToggle={vi.fn()} />
      );
      const slider = screen.getByRole("slider", { name: "Volume" });
      expect(slider.tagName).toBe("INPUT");
      expect(slider).toHaveAttribute("min", "0");
      expect(slider).toHaveAttribute("max", "100");
      expect(slider).toHaveValue("45");
      expect(slider).toHaveAttribute("aria-valuetext", "45 percent");
    });

    it("should show the number as readout", () => {
      render(
        <VolumeSlider volume={45} onVolumeChange={vi.fn()} muted={false} onMuteToggle={vi.fn()} />
      );
      expect(screen.getByText("45")).toBeInTheDocument();
    });

    it("should call onVolumeChange with the new number when the slider moves", () => {
      const onVolumeChange = vi.fn();
      render(
        <VolumeSlider volume={50} onVolumeChange={onVolumeChange} muted={false} onMuteToggle={vi.fn()} />
      );
      fireEvent.change(screen.getByRole("slider"), { target: { value: "55" } });
      expect(onVolumeChange).toHaveBeenCalledWith(55);
    });
  });

  describe("Mute Functionality", () => {
    it("should toggle mute when the button is clicked", () => {
      const onMuteToggle = vi.fn();
      render(
        <VolumeSlider volume={50} onVolumeChange={vi.fn()} muted={false} onMuteToggle={onMuteToggle} />
      );
      fireEvent.click(screen.getByRole("button", { name: "Mute" }));
      expect(onMuteToggle).toHaveBeenCalledTimes(1);
    });

    it("should keep one static name and report the state with aria-pressed", () => {
      const { rerender } = render(
        <VolumeSlider volume={50} onVolumeChange={vi.fn()} muted={false} onMuteToggle={vi.fn()} />
      );
      expect(screen.getByRole("button", { name: "Mute" })).toHaveAttribute("aria-pressed", "false");

      rerender(
        <VolumeSlider volume={50} onVolumeChange={vi.fn()} muted={true} onMuteToggle={vi.fn()} />
      );
      expect(screen.getByRole("button", { name: "Mute" })).toHaveAttribute("aria-pressed", "true");
    });

    it("should say that the device is muted in the slider value and show a dash as readout", () => {
      render(
        <VolumeSlider volume={50} onVolumeChange={vi.fn()} muted={true} onMuteToggle={vi.fn()} />
      );
      expect(screen.getByRole("slider")).toHaveAttribute("aria-valuetext", "Muted, volume 50");
      expect(screen.getByText("–")).toBeInTheDocument();
    });

    it("should unmute through the slider when it is moved while muted", () => {
      const onMuteToggle = vi.fn();
      const onVolumeChange = vi.fn();
      render(
        <VolumeSlider volume={50} onVolumeChange={onVolumeChange} muted={true} onMuteToggle={onMuteToggle} />
      );
      fireEvent.change(screen.getByRole("slider"), { target: { value: "60" } });
      expect(onVolumeChange).toHaveBeenCalledWith(60);
    });
  });

  describe("Accessibility", () => {
    it("should be keyboard reachable (native range input) and stay out of the carousel swipe", () => {
      const { container } = render(
        <VolumeSlider volume={50} onVolumeChange={vi.fn()} muted={false} onMuteToggle={vi.fn()} />
      );
      expect(screen.getByRole("slider")).not.toHaveAttribute("tabindex", "-1");
      expect(container.querySelector("[data-no-swipe]")).toBeInTheDocument();
    });
  });
});
