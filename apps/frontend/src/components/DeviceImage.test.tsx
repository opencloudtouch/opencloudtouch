/**
 * DeviceImage Component Tests
 *
 * User Story: Als User sehe ich ein Bild meines Gerätetyps
 *
 * Focus: Correct image rendering based on device type (library Avatar)
 */
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import DeviceImage from "./DeviceImage";

const imageOf = (container: HTMLElement) => container.querySelector("img");

describe("DeviceImage Component", () => {
  it("renders correct image for known device types", () => {
    const { container, rerender } = render(<DeviceImage deviceType="SoundTouch 10" />);
    expect(imageOf(container)).toHaveAttribute("src", "/images/devices/st10.svg");

    rerender(<DeviceImage deviceType="SoundTouch 20" />);
    expect(imageOf(container)).toHaveAttribute("src", "/images/devices/st20.svg");

    rerender(<DeviceImage deviceType="SoundTouch 30" />);
    expect(imageOf(container)).toHaveAttribute("src", "/images/devices/st30.svg");
  });

  it("falls back to default image for unknown device types", () => {
    const { container } = render(<DeviceImage deviceType="Unknown Model XYZ" />);
    expect(imageOf(container)).toHaveAttribute("src", "/images/devices/default.svg");
  });

  it("names the image with the model name for assistive technology", () => {
    render(<DeviceImage deviceType="SoundTouch 20" />);
    expect(screen.getByRole("img", { name: "SoundTouch 20" })).toBeInTheDocument();
  });

  it("displays device label when showLabel is true", () => {
    const { rerender } = render(<DeviceImage deviceType="SoundTouch 20" showLabel={true} />);
    expect(screen.getByText("SoundTouch 20")).toBeInTheDocument();

    rerender(<DeviceImage deviceType="SoundTouch 30" showLabel={false} />);
    expect(screen.queryByText("SoundTouch 30")).not.toBeInTheDocument();
  });

  it("uses provided alt text for accessibility", () => {
    render(<DeviceImage deviceType="ST10" alt="Living Room Speaker" />);
    expect(screen.getByRole("img", { name: "Living Room Speaker" })).toBeInTheDocument();
  });

  it("shows the initials of the model name when the image cannot be loaded", () => {
    const { container } = render(<DeviceImage deviceType="SoundTouch 10" />);
    fireEvent.error(imageOf(container)!);
    expect(container.querySelector(".ui-avatar")).toHaveAttribute("data-failed");
    expect(container.querySelector(".ui-avatar-text")?.textContent).toBeTruthy();
  });

  it("maps the sizes to avatar sizes", () => {
    const { container, rerender } = render(<DeviceImage deviceType="ST10" size="small" />);
    expect(container.querySelector(".ui-avatar")).toHaveClass("ui-avatar--44");
    rerender(<DeviceImage deviceType="ST10" size="full" />);
    expect(container.querySelector(".ui-avatar")).toHaveClass("ui-avatar--cover");
  });
});
