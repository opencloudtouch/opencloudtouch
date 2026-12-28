import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import DeviceSwiper from "../../src/components/DeviceSwiper";
import type { ReactNode, HTMLAttributes } from "react";

type PanInfo = {
  offset: { x: number; y: number };
  velocity: { x: number; y: number };
};
type Handlers = {
  onPan?: (e: PointerEvent, info: PanInfo) => void;
  onPanEnd?: (e: PointerEvent, info: PanInfo) => void;
  onPointerDownCapture?: (e: unknown) => void;
};

let handlers: Handlers = {};

const presence = vi.hoisted(() => ({ present: true }));
vi.mock("framer-motion", () => ({
  motion: {
    div: ({
      children,
      onPan,
      onPanEnd,
      onPointerDownCapture,
      /* eslint-disable @typescript-eslint/no-unused-vars */
      drag,
      custom,
      variants,
      initial,
      animate,
      exit,
      /* eslint-enable @typescript-eslint/no-unused-vars */
      ...rest
    }: { children: ReactNode } & Handlers &
      Record<string, unknown> &
      HTMLAttributes<HTMLDivElement>) => {
      handlers = { onPan, onPanEnd, onPointerDownCapture };
      return <div {...(rest as HTMLAttributes<HTMLDivElement>)}>{children}</div>;
    },
  },
  AnimatePresence: ({ children }: { children: ReactNode }) => <>{children}</>,
  useIsPresent: () => presence.present,
  useReducedMotion: () => false,
}));

/** Simulates one touch swipe: pointer down on `target`, a pan to `dx`, then release with the given velocity (px/s). */
function swipeTouch(dx: number, velocityX = 0, target?: Element, dy = 0) {
  const card = target ?? document.body;
  handlers.onPointerDownCapture!({
    currentTarget: card,
    target: card,
    pointerType: "touch",
    isPrimary: true,
  });
  const info = { offset: { x: dx, y: dy }, velocity: { x: velocityX, y: 0 } };
  handlers.onPan!({} as PointerEvent, info);
  handlers.onPanEnd!({} as PointerEvent, info);
}

describe("DeviceSwiper Component", () => {
  const mockDevices = [
    { device_id: "1", name: "Living Room", ip: "192.168.1.10" },
    { device_id: "2", name: "Küche", ip: "192.168.1.20" },
    { device_id: "3", name: "Schlafzimmer", ip: "192.168.1.30" },
  ];

  const mockOnIndexChange = vi.fn();

  beforeEach(() => {
    mockOnIndexChange.mockClear();
  });

  it("renders navigation arrows", () => {
    render(
      <DeviceSwiper devices={mockDevices} currentIndex={1} onIndexChange={mockOnIndexChange}>
        <div>Device Content</div>
      </DeviceSwiper>
    );

    expect(screen.getByLabelText("Previous device")).toBeInTheDocument();
    expect(screen.getByLabelText("Next device")).toBeInTheDocument();
  });

  it("renders dots for each device", () => {
    render(
      <DeviceSwiper devices={mockDevices} currentIndex={0} onIndexChange={mockOnIndexChange}>
        <div>Device Content</div>
      </DeviceSwiper>
    );

    const dots = within(screen.getByRole("group", { name: "Device selection" })).getAllByRole(
      "button"
    );
    expect(dots).toHaveLength(3);
  });

  it("keyboard: only the two arrows are tab stops, the dots are not", () => {
    render(
      <DeviceSwiper devices={mockDevices} currentIndex={1} onIndexChange={mockOnIndexChange}>
        <div>Device Content</div>
      </DeviceSwiper>
    );

    const dots = within(screen.getByRole("group", { name: "Device selection" })).getAllByRole(
      "button"
    );
    for (const dot of dots) expect(dot).toHaveAttribute("tabindex", "-1");
    expect(screen.getByLabelText("Previous device")).not.toHaveAttribute("tabindex");
    expect(screen.getByLabelText("Next device")).not.toHaveAttribute("tabindex");
    // the dots still work with the mouse or a finger
    fireEvent.click(dots[2]!);
    expect(mockOnIndexChange).toHaveBeenCalledWith(2);
  });

  it("disables previous arrow at first device", () => {
    render(
      <DeviceSwiper devices={mockDevices} currentIndex={0} onIndexChange={mockOnIndexChange}>
        <div>Device Content</div>
      </DeviceSwiper>
    );

    const prevButton = screen.getByLabelText("Previous device");
    expect(prevButton).toHaveAttribute("aria-disabled", "true");
  });

  it("disables next arrow at last device", () => {
    render(
      <DeviceSwiper devices={mockDevices} currentIndex={2} onIndexChange={mockOnIndexChange}>
        <div>Device Content</div>
      </DeviceSwiper>
    );

    const nextButton = screen.getByLabelText("Next device");
    expect(nextButton).toHaveAttribute("aria-disabled", "true");
  });

  it("calls onIndexChange with previous index when previous arrow clicked", () => {
    render(
      <DeviceSwiper devices={mockDevices} currentIndex={2} onIndexChange={mockOnIndexChange}>
        <div>Device Content</div>
      </DeviceSwiper>
    );

    const prevButton = screen.getByLabelText("Previous device");
    fireEvent.click(prevButton);

    expect(mockOnIndexChange).toHaveBeenCalledWith(1);
  });

  it("calls onIndexChange with next index when next arrow clicked", () => {
    render(
      <DeviceSwiper devices={mockDevices} currentIndex={0} onIndexChange={mockOnIndexChange}>
        <div>Device Content</div>
      </DeviceSwiper>
    );

    const nextButton = screen.getByLabelText("Next device");
    fireEvent.click(nextButton);

    expect(mockOnIndexChange).toHaveBeenCalledWith(1);
  });

  it("calls onIndexChange when dot clicked", () => {
    render(
      <DeviceSwiper devices={mockDevices} currentIndex={0} onIndexChange={mockOnIndexChange}>
        <div>Device Content</div>
      </DeviceSwiper>
    );

    const dots = within(screen.getByRole("group", { name: "Device selection" })).getAllByRole(
      "button"
    );
    fireEvent.click(dots[2]!);

    expect(mockOnIndexChange).toHaveBeenCalledWith(2);
  });

  it("renders children content", () => {
    render(
      <DeviceSwiper devices={mockDevices} currentIndex={0} onIndexChange={mockOnIndexChange}>
        <div data-testid="custom-content">Custom Device Content</div>
      </DeviceSwiper>
    );

    expect(screen.getByTestId("custom-content")).toBeInTheDocument();
    expect(screen.getByText("Custom Device Content")).toBeInTheDocument();
  });

  it("has correct aria labels for dots", () => {
    render(
      <DeviceSwiper devices={mockDevices} currentIndex={0} onIndexChange={mockOnIndexChange}>
        <div>Device Content</div>
      </DeviceSwiper>
    );

    expect(screen.getByLabelText("Switch to Living Room")).toBeInTheDocument();
    expect(screen.getByLabelText("Switch to Küche")).toBeInTheDocument();
    expect(screen.getByLabelText("Switch to Schlafzimmer")).toBeInTheDocument();
  });

  it("marks the current device dot with aria-current", () => {
    render(
      <DeviceSwiper devices={mockDevices} currentIndex={1} onIndexChange={mockOnIndexChange}>
        <div>Device Content</div>
      </DeviceSwiper>
    );

    const dots = within(screen.getByRole("group", { name: "Device selection" })).getAllByRole(
      "button"
    );
    expect(dots[0]).not.toHaveAttribute("aria-current");
    expect(dots[1]).toHaveAttribute("aria-current", "true");
    expect(dots[2]).not.toHaveAttribute("aria-current");
  });

  it("handles single device gracefully", () => {
    const singleDevice = [{ device_id: "1", name: "Solo", ip: "192.168.1.10" }];

    render(
      <DeviceSwiper devices={singleDevice} currentIndex={0} onIndexChange={mockOnIndexChange}>
        <div>Device Content</div>
      </DeviceSwiper>
    );

    const prevButton = screen.getByLabelText("Previous device");
    const nextButton = screen.getByLabelText("Next device");

    expect(prevButton).toHaveAttribute("aria-disabled", "true");
    expect(nextButton).toHaveAttribute("aria-disabled", "true");
  });

  const renderAt = (index: number) =>
    render(
      <DeviceSwiper devices={mockDevices} currentIndex={index} onIndexChange={mockOnIndexChange}>
        <div>Device Content</div>
      </DeviceSwiper>
    );

  it("swipes right (distance past the threshold) to the previous device", () => {
    renderAt(1);
    swipeTouch(100);
    expect(mockOnIndexChange).toHaveBeenCalledWith(0);
  });

  it("swipes right as a flick (short distance, fast) to the previous device", () => {
    renderAt(1);
    swipeTouch(30, 600);
    expect(mockOnIndexChange).toHaveBeenCalledWith(0);
  });

  it("a rightward swipe at the first device is a no-op (rubber band, snap back)", () => {
    renderAt(0);
    swipeTouch(100, 600);
    expect(mockOnIndexChange).not.toHaveBeenCalled();
  });

  it("swipes left (distance past the threshold) to the next device", () => {
    renderAt(1);
    swipeTouch(-100);
    expect(mockOnIndexChange).toHaveBeenCalledWith(2);
  });

  it("swipes left as a flick to the next device", () => {
    renderAt(1);
    swipeTouch(-30, -600);
    expect(mockOnIndexChange).toHaveBeenCalledWith(2);
  });

  it("a leftward swipe at the last device is a no-op", () => {
    renderAt(2);
    swipeTouch(-100, -600);
    expect(mockOnIndexChange).not.toHaveBeenCalled();
  });

  it("a short, slow drag snaps back without switching", () => {
    renderAt(1);
    swipeTouch(40, 100);
    swipeTouch(-40, -100);
    expect(mockOnIndexChange).not.toHaveBeenCalled();
  });

  it("a twitch (tiny distance, high speed) is not a flick", () => {
    renderAt(1);
    swipeTouch(8, 900);
    expect(mockOnIndexChange).not.toHaveBeenCalled();
  });

  it("a mostly vertical gesture belongs to the page (scrolling), not to the swipe", () => {
    renderAt(1);
    swipeTouch(40, 0, undefined, 100);
    expect(mockOnIndexChange).not.toHaveBeenCalled();
  });

  it("a mouse never swipes", () => {
    renderAt(1);
    handlers.onPointerDownCapture!({
      currentTarget: document.body,
      target: document.body,
      pointerType: "mouse",
      isPrimary: true,
    });
    const info = { offset: { x: -200, y: 0 }, velocity: { x: -900, y: 0 } };
    handlers.onPan!({} as PointerEvent, info);
    handlers.onPanEnd!({} as PointerEvent, info);
    expect(mockOnIndexChange).not.toHaveBeenCalled();
  });

  it("a second finger (pinch zoom) ends the swipe without a switch (UA-006)", () => {
    renderAt(1);
    const card = document.createElement("div");
    const down = { currentTarget: card, target: card, pointerType: "touch" };
    const info = { offset: { x: -200, y: 0 }, velocity: { x: -900, y: 0 } };
    handlers.onPointerDownCapture!({ ...down, isPrimary: true });
    handlers.onPan!({} as PointerEvent, info);
    handlers.onPointerDownCapture!({ ...down, isPrimary: false });
    handlers.onPan!({} as PointerEvent, info);
    handlers.onPanEnd!({} as PointerEvent, info);
    expect(card.style.getPropertyValue("--ds-x")).toBe("0px");
    expect(mockOnIndexChange).not.toHaveBeenCalled();
  });

  it("names the shown speaker, and the arrow at the end keeps the focus (UA-064)", () => {
    renderAt(2);
    expect(screen.getByRole("status")).toHaveTextContent("Schlafzimmer, device 3 of 3");
    const next = screen.getByRole("button", { name: "Next device" });
    next.focus();
    fireEvent.click(next);
    expect(next).toHaveFocus();
    expect(mockOnIndexChange).not.toHaveBeenCalled();
  });

  it("a gesture that starts on the volume slider does not swipe", () => {
    renderAt(1);
    const slider = document.createElement("div");
    slider.setAttribute("role", "slider");
    document.body.appendChild(slider);
    swipeTouch(-150, -900, slider);
    slider.remove();
    expect(mockOnIndexChange).not.toHaveBeenCalled();
  });

  it("clicking a dot before the current index sets the backward drag direction and switches", () => {
    render(
      <DeviceSwiper devices={mockDevices} currentIndex={2} onIndexChange={mockOnIndexChange}>
        <div>Device Content</div>
      </DeviceSwiper>
    );

    const dots = within(screen.getByRole("group", { name: "Device selection" })).getAllByRole(
      "button"
    );
    fireEvent.click(dots[0]!);

    expect(mockOnIndexChange).toHaveBeenCalledWith(0);
  });
});

describe("DeviceSwiper dots and leaving card", () => {
  const many = Array.from({ length: 12 }, (_, i) => ({
    device_id: `D${i}`,
    name: `Device ${i + 1}`,
    model: "SoundTouch 10",
    ip: `192.168.1.${i}`,
  })) as unknown as Parameters<typeof DeviceSwiper>[0]["devices"];

  afterEach(() => {
    presence.present = true;
    delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth;
  });

  it("shows only a window of dots around the current device when even 24px per dot does not fit", () => {
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, value: 184 });
    render(
      <DeviceSwiper devices={many} currentIndex={6} onIndexChange={vi.fn()}>
        <div>Card</div>
      </DeviceSwiper>
    );

    const group = screen.getByRole("group", { name: "Device selection" });
    const dots = within(group).getAllByRole("button");
    expect(dots).toHaveLength(7); // floor(184 / 24)
    expect(dots.filter((d) => d.getAttribute("aria-current") === "true")).toHaveLength(1);
    expect(screen.getByRole("status")).toHaveTextContent("Device 7, device 7 of 12");
  });

  it("keeps all dots (dense, no window) when 24px per dot fits", () => {
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, value: 456 });
    render(
      <DeviceSwiper devices={many} currentIndex={0} onIndexChange={vi.fn()}>
        <div>Card</div>
      </DeviceSwiper>
    );
    const group = screen.getByRole("group", { name: "Device selection" });
    expect(within(group).getAllByRole("button")).toHaveLength(12);
  });

  it("hides the leaving card from assistive technology and makes it inert", () => {
    presence.present = false;
    const { container } = render(
      <DeviceSwiper devices={many} currentIndex={0} onIndexChange={vi.fn()}>
        <div>Card</div>
      </DeviceSwiper>
    );
    const shell = container.querySelector(".ds-card-shell")!;
    expect(shell).toHaveAttribute("aria-hidden", "true");
    expect(shell).toHaveAttribute("data-state", "leaving");
    expect(shell.hasAttribute("inert")).toBe(true);
  });
});
