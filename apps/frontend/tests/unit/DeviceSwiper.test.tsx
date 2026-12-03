import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import DeviceSwiper from "../../src/components/DeviceSwiper";

const mockDevices = [
  { device_id: "1", name: "Living Room", ip: "192.168.1.10" },
  { device_id: "2", name: "Küche", ip: "192.168.1.20" },
  { device_id: "3", name: "Schlafzimmer", ip: "192.168.1.30" },
];

const mockOnIndexChange = vi.fn();

const renderAt = (index: number, devices = mockDevices) =>
  render(
    <DeviceSwiper devices={devices} currentIndex={index} onIndexChange={mockOnIndexChange}>
      <div data-testid="card">Device Content</div>
    </DeviceSwiper>
  );

const dotsOf = () =>
  within(screen.getByRole("group", { name: "Device selection" })).getAllByRole("button", {
    hidden: true,
  });

describe("DeviceSwiper Component (library carousel)", () => {
  beforeEach(() => {
    mockOnIndexChange.mockClear();
  });

  it("is a carousel region named Devices with previous and next buttons", () => {
    renderAt(1);

    const region = screen.getByRole("region", { name: "Devices" });
    expect(region).toHaveAttribute("aria-roledescription", "carousel");
    expect(screen.getByLabelText("Previous device")).toBeInTheDocument();
    expect(screen.getByLabelText("Next device")).toBeInTheDocument();
  });

  it("announces the position of the current device", () => {
    renderAt(1);
    expect(screen.getAllByText("Device 2 of 3").length).toBeGreaterThan(0);
  });

  it("renders a dot per device, labelled with the device name, and marks the current one", () => {
    renderAt(1);

    const dots = dotsOf();
    expect(dots).toHaveLength(3);
    expect(screen.getByLabelText("Switch to Living Room")).toBeInTheDocument();
    expect(screen.getByLabelText("Switch to Küche")).toBeInTheDocument();
    expect(screen.getByLabelText("Switch to Schlafzimmer")).toBeInTheDocument();
    expect(dots[0]).not.toHaveAttribute("aria-current");
    expect(dots[1]).toHaveAttribute("aria-current", "true");
    expect(dots[2]).not.toHaveAttribute("aria-current");
  });

  it("only the current slide holds the card; the others are empty, inert and hidden", () => {
    const { container } = renderAt(1);

    expect(screen.getAllByTestId("card")).toHaveLength(1);
    const slides = container.querySelectorAll(".ui-carousel-slide");
    expect(slides).toHaveLength(3);
    expect(slides[1]).not.toHaveAttribute("aria-hidden");
    expect(slides[1]).toContainElement(screen.getByTestId("card"));
    expect(slides[0]).toHaveAttribute("aria-hidden", "true");
    expect(slides[0]).toBeEmptyDOMElement();
  });

  it("shows the name of the current device in the sticky bar", () => {
    const { container } = renderAt(2);
    expect(container.querySelector(".ui-carousel-name")).toHaveTextContent("Schlafzimmer");
  });

  it("uses the name of a stereo pair instead of the speaker name", () => {
    const pair = [{ device_id: "1", name: "Left", stereo_pair_name: "Pair TV", ip: "1.1.1.1" }];
    renderAt(0, pair as unknown as typeof mockDevices);
    expect(screen.getByLabelText("Switch to Pair TV")).toBeInTheDocument();
  });

  it("marks the previous arrow as unavailable at the first device and the next at the last", () => {
    const { unmount } = renderAt(0);
    expect(screen.getByLabelText("Previous device")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByLabelText("Next device")).toHaveAttribute("aria-disabled", "false");
    unmount();

    renderAt(2);
    expect(screen.getByLabelText("Next device")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByLabelText("Previous device")).toHaveAttribute("aria-disabled", "false");
  });

  it("calls onIndexChange with the previous or next index when an arrow is clicked", () => {
    const { unmount } = renderAt(2);
    fireEvent.click(screen.getByLabelText("Previous device"));
    expect(mockOnIndexChange).toHaveBeenCalledWith(1);
    unmount();

    renderAt(0);
    fireEvent.click(screen.getByLabelText("Next device"));
    expect(mockOnIndexChange).toHaveBeenCalledWith(1);
  });

  it("does not call onIndexChange at the ends", () => {
    renderAt(0);
    fireEvent.click(screen.getByLabelText("Previous device"));
    expect(mockOnIndexChange).not.toHaveBeenCalled();
  });

  it("calls onIndexChange when a dot is clicked (forwards and backwards)", () => {
    const { unmount } = renderAt(0);
    fireEvent.click(dotsOf()[2]!);
    expect(mockOnIndexChange).toHaveBeenCalledWith(2);
    unmount();

    renderAt(2);
    fireEvent.click(dotsOf()[0]!);
    expect(mockOnIndexChange).toHaveBeenCalledWith(0);
  });

  it("arrow keys on a dot switch the device", () => {
    renderAt(1);
    fireEvent.keyDown(dotsOf()[1]!, { key: "ArrowRight" });
    expect(mockOnIndexChange).toHaveBeenCalledWith(2);
    fireEvent.keyDown(dotsOf()[1]!, { key: "ArrowLeft" });
    expect(mockOnIndexChange).toHaveBeenCalledWith(0);
  });

  it("handles a single device gracefully", () => {
    renderAt(0, [{ device_id: "1", name: "Solo", ip: "192.168.1.10" }]);

    expect(screen.getByLabelText("Previous device")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByLabelText("Next device")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByTestId("card")).toBeInTheDocument();
  });

  it("shows a window of dots around the current device when there are many", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({
      device_id: `D${i}`,
      name: `Device ${i + 1}`,
      ip: `192.168.1.${i}`,
    }));
    renderAt(6, many);

    const shown = dotsOf().filter((dot) => !dot.hidden);
    expect(shown.length).toBeLessThan(12);
    expect(shown.some((dot) => dot.getAttribute("aria-current") === "true")).toBe(true);
  });

  it("keeps the test hooks of the end-to-end specs on dots, arrows and the current slide", () => {
    const { container } = renderAt(1);

    expect(screen.getByTestId("card").closest("[data-test='device-swiper']")).not.toBeNull();
    expect(container.querySelectorAll(".ds-dot")).toHaveLength(3);
    expect(container.querySelector(".ds-arrow--prev")).toHaveAttribute("data-test", "device-prev");
    expect(container.querySelector(".ds-arrow--next")).toHaveAttribute("data-test", "device-next");
    const current = container.querySelectorAll(".ds-card-shell");
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAttribute("data-state", "current");
    expect(current[0]).toContainElement(screen.getByTestId("card"));
  });

  it("moves the current-slide hook with the index", () => {
    const { container, rerender } = renderAt(0);
    rerender(
      <DeviceSwiper devices={mockDevices} currentIndex={2} onIndexChange={mockOnIndexChange}>
        <div data-testid="card">Device Content</div>
      </DeviceSwiper>
    );
    const current = container.querySelectorAll(".ds-card-shell");
    expect(current).toHaveLength(1);
    expect(current[0]).toBe(container.querySelectorAll(".ui-carousel-slide")[2]);
  });
});
