/**
 * Component catalog, group B (player and devices), part 2: preset tiles, device card, carousel,
 * inline edit, selectable card and action card.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { act, createEvent, fireEvent, render, screen, within } from "@testing-library/react";
import {
  ActionCard,
  Carousel,
  DeviceCard,
  DeviceWhen,
  InlineEdit,
  PresetList,
  PresetTile,
  SelectableCard,
  SelectableCardGroup,
  type CarouselItem,
  type PresetState,
} from "../../src/ui/index-player";
import { Icon } from "../../src/ui";

let errorSpy: ReturnType<typeof vi.spyOn>;
beforeAll(() => {
  // jsdom has no PointerEvent: a MouseEvent with the pointer fields is enough for the swipe handlers
  if (typeof window.PointerEvent === "undefined") {
    class PointerEventPolyfill extends MouseEvent {
      pointerId: number;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 0;
      }
    }
    Object.defineProperty(window, "PointerEvent", {
      configurable: true,
      value: PointerEventPolyfill,
    });
  }
});
beforeEach(() => {
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  expect(errorSpy).not.toHaveBeenCalled();
  errorSpy.mockRestore();
  vi.useRealTimers();
});

const settle = async (ms = 0) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};
const focus = (el: HTMLElement) => act(() => el.focus());

/* ------------------------------------------------------------------ PresetTile / PresetList */
describe("PresetTile and PresetList", () => {
  const tile = (state: PresetState, extra: Partial<Parameters<typeof PresetTile>[0]> = {}) => (
    <PresetList label="Saved stations">
      <PresetTile
        number={2}
        name="SWR3"
        state={state}
        stateText="State text"
        editLabel="Change station for preset 2"
        {...extra}
      />
    </PresetList>
  );

  it("is a labelled list; the tile is a toggle button named by its visible content", () => {
    render(tile("playing", { stateText: "Playing" }));
    expect(screen.getByRole("list", { name: "Saved stations" })).toHaveClass("ui-presets");
    const main = screen.getByRole("button", { name: /^SWR3\s*Playing$/ });
    expect(main).toHaveAttribute("aria-pressed", "true");
    expect(main).toHaveAttribute("title", "SWR3");
    expect(main.closest("li")).toHaveAttribute("data-state", "playing");
    expect(screen.getByRole("button", { name: "Change station for preset 2" })).toHaveClass(
      "ui-preset-edit"
    );
    expect(main.querySelector(".ui-preset-num")).toHaveAttribute("aria-hidden", "true");
    expect(main.querySelector(".ui-avatar")).toHaveAttribute("aria-hidden", "true");
  });

  it("grid modifier", () => {
    render(
      <PresetList label="x" grid>
        <PresetTile number={1} name="A" />
      </PresetList>
    );
    expect(screen.getByRole("list")).toHaveClass("ui-presets--grid");
  });

  it.each([
    ["idle", "false", undefined],
    ["paused", "false", undefined],
    ["failed", "false", undefined],
    ["starting", "false", "true"],
  ] as const)("state %s: aria-pressed=%s, aria-busy=%s", (state, pressed, busy) => {
    render(tile(state));
    const main = screen.getAllByRole("button")[0] as HTMLElement;
    expect(main).toHaveAttribute("aria-pressed", pressed);
    if (busy) expect(main).toHaveAttribute("aria-busy", busy);
    else expect(main).not.toHaveAttribute("aria-busy");
    expect(main.closest("li")).toHaveAttribute("data-state", state);
  });

  it("shows an icon and the text for playing, paused, failed and disabled", () => {
    for (const state of ["playing", "paused", "failed", "disabled"] as const) {
      const { container, unmount } = render(tile(state, { stateText: `is ${state}` }));
      expect(container.querySelector(".ui-preset-state-icon svg")).toBeInTheDocument();
      expect(container.querySelector(".ui-preset-state-text")).toHaveTextContent(`is ${state}`);
      unmount();
    }
  });

  it("disabled: aria-disabled, no aria-pressed, no select, but the change button still works", () => {
    const onSelect = vi.fn();
    const onEdit = vi.fn();
    render(tile("disabled", { onSelect, onEdit }));
    const main = screen.getAllByRole("button")[0] as HTMLElement;
    expect(main).toHaveAttribute("aria-disabled", "true");
    expect(main).not.toHaveAttribute("aria-pressed");
    expect(main).not.toBeDisabled();
    fireEvent.click(main);
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Change station for preset 2" }));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it("empty: a plus and the assign text, no pressed state, no change button", () => {
    const onSelect = vi.fn();
    render(
      <PresetList label="x">
        <PresetTile
          number={5}
          state="empty"
          emptyText="Assign preset 5"
          editLabel="Change"
          onSelect={onSelect}
        />
      </PresetList>
    );
    const main = screen.getByRole("button", { name: "Assign preset 5" });
    expect(main).not.toHaveAttribute("aria-pressed");
    expect(screen.queryByRole("button", { name: "Change" })).toBeNull();
    fireEvent.click(main);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("does not select while starting", () => {
    const onSelect = vi.fn();
    render(tile("starting", { onSelect }));
    fireEvent.click(screen.getAllByRole("button")[0] as HTMLElement);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("a Promise from onSelect shows starting, then hands back to the parent state or shows failed", async () => {
    vi.useFakeTimers();
    let attempt = 0;
    const onSelect = () => {
      attempt += 1;
      return new Promise<void>((resolve, reject) =>
        setTimeout(() => (attempt === 1 ? reject(new Error("x")) : resolve()), 900)
      );
    };
    render(tile("idle", { onSelect }));
    const main = screen.getAllByRole("button")[0] as HTMLElement;
    fireEvent.click(main);
    await settle(0);
    expect(main.closest("li")).toHaveAttribute("data-state", "starting");
    expect(main).toHaveAttribute("aria-busy", "true");
    await settle(900);
    expect(main.closest("li")).toHaveAttribute("data-state", "failed");
    fireEvent.click(main); // retry
    await settle(900);
    expect(main.closest("li")).toHaveAttribute("data-state", "idle");
    expect(attempt).toBe(2);
  });

  it("renders the optional status region", () => {
    render(
      <PresetList label="x" status="SWR3 is playing">
        <PresetTile number={1} name="SWR3" />
      </PresetList>
    );
    expect(screen.getByRole("status")).toHaveTextContent("SWR3 is playing");
  });
});

/* ------------------------------------------------------------------ DeviceCard */
describe("DeviceCard", () => {
  it("is an article named by its heading", () => {
    render(
      <DeviceCard
        name="Living room"
        variant="full"
        state="online"
        model="SoundTouch 30"
        ip="192.168.1.20"
      />
    );
    const article = screen.getByRole("article", { name: "Living room" });
    expect(article).toHaveClass("ui-dev", "ui-dev--full");
    expect(article).toHaveAttribute("data-state", "online");
    expect(screen.getByRole("heading", { level: 3, name: "Living room" })).toHaveClass(
      "ui-dev-name"
    );
    expect(article.querySelector(".ui-dev-model")).toHaveTextContent("SoundTouch 30");
    expect(article.querySelector(".ui-dev-ip")).toHaveTextContent("192.168.1.20");
    expect(article.querySelector(".ui-dev-head")).toHaveClass("ui-dev-head--no-power");
  });

  it("heading level and list variant", () => {
    render(<DeviceCard name="Kitchen" state="standby" headingLevel={2} />);
    expect(screen.getByRole("heading", { level: 2 })).toBeInTheDocument();
    expect(screen.getByRole("article")).toHaveClass("ui-dev--list");
  });

  it("power toggle is an IconToggle with the dev-power class and drives the callback", () => {
    const onPressedChange = vi.fn();
    render(
      <DeviceCard
        name="Living room"
        state="online"
        power={{
          "aria-label": "Power Living room",
          pressed: true,
          iconOff: Icon.Power(22),
          success: true,
          mark: true,
          onPressedChange,
        }}
        powerAnnouncement="On: Living room"
      />
    );
    const power = screen.getByRole("button", { name: "Power Living room" });
    expect(power).toHaveClass("ui-itoggle", "ui-dev-power");
    expect(power).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(power);
    expect(onPressedChange).toHaveBeenCalledWith(false);
    expect(screen.getByRole("status")).toHaveTextContent("On: Living room");
    expect(document.querySelector(".ui-dev-head")).not.toHaveClass("ui-dev-head--no-power");
  });

  it("shows the setup status as a link badge with icon and text", () => {
    const onClick = vi.fn((e) => e.preventDefault());
    render(
      <DeviceCard
        name="D"
        state="online"
        setup={{
          label: "Set up",
          href: "/wizard",
          variant: "warning",
          icon: Icon.Settings(16),
          busy: true,
          onClick,
        }}
      />
    );
    const link = screen.getByRole("link", { name: "Set up" });
    expect(link).toHaveAttribute("href", "/wizard");
    expect(link).toHaveClass("ui-badge", "ui-badge--warning", "ui-dev-setup");
    expect(link).toHaveAttribute("aria-busy", "true");
    fireEvent.click(link);
    expect(onClick).toHaveBeenCalled();
  });

  it("zone, pair, selected (with visible text) and blocked (with reason)", () => {
    const { rerender } = render(
      <DeviceCard name="D" state="online" zone="master" pair selected selectedLabel="Selected" />
    );
    const article = screen.getByRole("article");
    expect(article).toHaveAttribute("data-zone", "master");
    expect(article).toHaveAttribute("data-pair");
    expect(article).toHaveClass("ui-dev--selected");
    expect(article.querySelector(".ui-dev-selected-flag")).toHaveTextContent("Selected");
    rerender(
      <DeviceCard name="D" state="online" zone="member" blocked reason="Part of a stereo pair." />
    );
    const blocked = screen.getByRole("article");
    expect(blocked).toHaveAttribute("data-zone", "member");
    expect(blocked).toHaveClass("ui-dev--blocked");
    expect(blocked.querySelector(".ui-dev-reason")).toHaveTextContent("Part of a stereo pair.");
    expect(blocked.querySelector(".ui-dev-reason svg")).toBeInTheDocument();
  });

  it("renders badges and the slots in order", () => {
    const { container } = render(
      <DeviceCard
        name="D"
        state="online"
        variant="full"
        badges={<span>Online</span>}
        nowPlaying={<span>np</span>}
        body={<span>body</span>}
        actions={<button type="button">Action</button>}
        foot={<span>foot</span>}
      />
    );
    const classes = Array.from(container.querySelector("article")?.children ?? []).map(
      (c) => c.className
    );
    expect(classes).toEqual([
      "ui-dev-head ui-dev-head--no-power",
      "ui-dev-badges",
      "ui-dev-np",
      "ui-dev-body",
      "ui-dev-actions",
      "ui-dev-foot",
    ]);
  });

  it("bodyByState renders only the content of the current state, marked with data-when", () => {
    const body = {
      online: <p>online content</p>,
      standby: <p>standby content</p>,
      offline: <p>offline content</p>,
    };
    const { rerender, container } = render(
      <DeviceCard name="D" state="online" bodyByState={body} />
    );
    expect(screen.getByText("online content")).toBeInTheDocument();
    expect(screen.queryByText("standby content")).toBeNull();
    expect(container.querySelector("[data-when]")).toHaveAttribute("data-when", "online");
    expect(container.querySelector("[data-when]")).not.toHaveAttribute("inert");
    rerender(<DeviceCard name="D" state="standby" bodyByState={body} />);
    expect(container.querySelector("[data-when]")).toHaveAttribute("data-when", "standby");
    expect(container.querySelector("[data-when]")).toHaveAttribute("inert");
    rerender(<DeviceCard name="D" state="offline" bodyByState={body} />);
    expect(screen.getByText("offline content")).toBeInTheDocument();
  });

  it("DeviceWhen works as a span inside the badge row", () => {
    const { container } = render(
      <DeviceCard
        name="D"
        state="offline"
        badges={
          <DeviceWhen state="offline" as="span">
            Offline
          </DeviceWhen>
        }
      />
    );
    expect(container.querySelector("span[data-when='offline']")).toHaveTextContent("Offline");
  });
});

/* ------------------------------------------------------------------ Carousel */
const ITEMS = (n: number): CarouselItem[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `d${i}`,
    name: `Device ${i + 1}`,
    content: (
      <div>
        <h3>{`Slide ${i + 1}`}</h3>
        <button type="button" data-testid={`btn${i}`}>
          inside
        </button>
        <div data-no-swipe="" data-testid={`ns${i}`}>
          no swipe
        </div>
      </div>
    ),
  }));

function Car({
  n = 3,
  sticky,
  onIndexChange,
  index,
  defaultIndex,
}: {
  n?: number;
  sticky?: boolean;
  onIndexChange?: (i: number) => void;
  index?: number;
  defaultIndex?: number;
}) {
  return (
    <Carousel
      items={ITEMS(n)}
      label="Devices"
      roleDescription="carousel"
      prevLabel="Previous device"
      nextLabel="Next device"
      dotsLabel="Choose device"
      dotLabel={(i, name) => `Device ${i + 1}: ${name}`}
      statusText={(i, count) => `Device ${i + 1} of ${count}`}
      sticky={sticky}
      index={index}
      defaultIndex={defaultIndex}
      onIndexChange={onIndexChange}
    />
  );
}

describe("Carousel", () => {
  it("is a named region with role description, live position, nav buttons, dots and slides", () => {
    render(<Car />);
    const region = screen.getByRole("region", { name: "Devices" });
    expect(region).toHaveAttribute("aria-roledescription", "carousel");
    expect(screen.getByRole("status")).toHaveTextContent("Device 1 of 3");
    expect(screen.getByRole("status")).toHaveAttribute("aria-live", "polite");
    expect(screen.getByRole("group", { name: "Choose device" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Device \d: Device \d$/ })).toHaveLength(3);
    expect(screen.getByRole("button", { name: "Previous device" })).toHaveAttribute(
      "aria-disabled",
      "true"
    );
    expect(screen.getByRole("button", { name: "Next device" })).toHaveAttribute(
      "aria-disabled",
      "false"
    );
  });

  it("only the active slide is reachable (the others are inert and aria-hidden)", () => {
    const { container } = render(<Car />);
    const slides = container.querySelectorAll(".ui-carousel-slide");
    expect(slides[0]).not.toHaveAttribute("inert");
    expect(slides[0]).not.toHaveAttribute("aria-hidden");
    expect(slides[1]).toHaveAttribute("inert");
    expect(slides[1]).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelector<HTMLElement>(".ui-carousel-track")?.style.transform).toContain(
      "calc(0% + 0px)"
    );
  });

  it("next, previous and dots switch the slide and the status; ends are aria-disabled", () => {
    const onIndexChange = vi.fn();
    const { container } = render(<Car onIndexChange={onIndexChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Next device" }));
    expect(screen.getByRole("status")).toHaveTextContent("Device 2 of 3");
    expect(onIndexChange).toHaveBeenLastCalledWith(1);
    expect(container.querySelector<HTMLElement>(".ui-carousel-track")?.style.transform).toContain(
      "-100%"
    );
    expect(container.querySelectorAll(".ui-carousel-slide")[1]).not.toHaveAttribute("inert");
    fireEvent.click(screen.getByRole("button", { name: "Device 3: Device 3" }));
    expect(screen.getByRole("status")).toHaveTextContent("Device 3 of 3");
    expect(screen.getByRole("button", { name: "Next device" })).toHaveAttribute(
      "aria-disabled",
      "true"
    );
    fireEvent.click(screen.getByRole("button", { name: "Next device" }));
    expect(onIndexChange).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Previous device" }));
    expect(screen.getByRole("status")).toHaveTextContent("Device 2 of 3");
  });

  it("the current dot has aria-current and the only tab stop", () => {
    render(<Car defaultIndex={1} />);
    const dots = screen.getAllByRole("button", { name: /^Device \d: / });
    expect(dots.map((d) => d.getAttribute("aria-current"))).toEqual([null, "true", null]);
    expect(dots.map((d) => d.tabIndex)).toEqual([-1, 0, -1]);
  });

  it("is controlled by index and reports changes without moving by itself", () => {
    const onIndexChange = vi.fn();
    const { rerender } = render(<Car index={0} onIndexChange={onIndexChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Next device" }));
    expect(onIndexChange).toHaveBeenCalledWith(1);
    expect(screen.getByRole("status")).toHaveTextContent("Device 1 of 3");
    rerender(<Car index={2} onIndexChange={onIndexChange} />);
    expect(screen.getByRole("status")).toHaveTextContent("Device 3 of 3");
  });

  it("arrow keys on the bar switch, on a dot they also keep the focus on the dot; Home and End jump", () => {
    render(<Car />);
    const next = screen.getByRole("button", { name: "Next device" });
    fireEvent.keyDown(next, { key: "ArrowRight" });
    expect(screen.getByRole("status")).toHaveTextContent("Device 2 of 3");
    expect(next).not.toHaveFocus();
    const dot2 = screen.getByRole("button", { name: "Device 2: Device 2" });
    focus(dot2);
    fireEvent.keyDown(dot2, { key: "ArrowRight" });
    expect(screen.getByRole("button", { name: "Device 3: Device 3" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("button", { name: "Device 3: Device 3" }), { key: "Home" });
    expect(screen.getByRole("button", { name: "Device 1: Device 1" })).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent("Device 1 of 3");
    fireEvent.keyDown(screen.getByRole("button", { name: "Device 1: Device 1" }), { key: "End" });
    expect(screen.getByRole("button", { name: "Device 3: Device 3" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("button", { name: "Device 3: Device 3" }), {
      key: "ArrowLeft",
    });
    expect(screen.getByRole("status")).toHaveTextContent("Device 2 of 3");
    // other keys are not swallowed
    const keyEvent = createEvent.keyDown(next, { key: "a" });
    fireEvent(next, keyEvent);
    expect(keyEvent.defaultPrevented).toBe(false);
  });

  it("keys inside a slide do not switch the carousel", () => {
    render(<Car />);
    fireEvent.keyDown(screen.getByTestId("btn0"), { key: "ArrowRight" });
    expect(screen.getByRole("status")).toHaveTextContent("Device 1 of 3");
  });

  it("with many devices only a window of 5 dots is visible and follows the current one", () => {
    const { container } = render(<Car n={12} />);
    const visible = () =>
      Array.from(container.querySelectorAll<HTMLElement>(".ui-carousel-dot"))
        .map((d, i) => (d.hidden ? -1 : i))
        .filter((i) => i >= 0);
    expect(visible()).toEqual([0, 1, 2, 3, 4]);
    expect(screen.getByRole("status")).toHaveTextContent("Device 1 of 12");
    for (let k = 0; k < 6; k += 1)
      fireEvent.click(screen.getByRole("button", { name: "Next device" }));
    expect(visible()).toEqual([4, 5, 6, 7, 8]);
    const dots = container.querySelectorAll(".ui-carousel-dot");
    expect(dots[4]).toHaveAttribute("data-edge");
    expect(dots[8]).toHaveAttribute("data-edge");
    expect(dots[6]).not.toHaveAttribute("data-edge");
    fireEvent.keyDown(screen.getByRole("button", { name: "Next device" }), { key: "End" });
    fireEvent.click(dots[11] as Element);
    expect(visible()).toEqual([7, 8, 9, 10, 11]);
  });

  it("up to 6 devices show all dots without edge marks", () => {
    const { container } = render(<Car n={6} />);
    expect(container.querySelectorAll(".ui-carousel-dot:not([hidden])")).toHaveLength(6);
    expect(container.querySelector("[data-edge]")).toBeNull();
  });

  it("sticky variant shows the slide name in the bar", () => {
    const { container } = render(<Car sticky />);
    expect(container.querySelector(".ui-carousel")).toHaveClass("ui-carousel--sticky");
    expect(container.querySelector(".ui-carousel-name")).toHaveTextContent("Device 1");
    fireEvent.click(screen.getByRole("button", { name: "Next device" }));
    expect(container.querySelector(".ui-carousel-name")).toHaveTextContent("Device 2");
  });

  it("sticky bar is marked stuck once it reaches the top of the scrolled container", () => {
    const { container } = render(
      <div data-testid="scroller" style={{ overflowY: "auto" }}>
        <Car sticky />
      </div>
    );
    const scroller = screen.getByTestId("scroller");
    const bar = container.querySelector(".ui-carousel-bar") as HTMLElement;
    vi.spyOn(scroller, "getBoundingClientRect").mockReturnValue({ top: 100 } as DOMRect);
    vi.spyOn(bar, "getBoundingClientRect").mockReturnValue({ top: 100 } as DOMRect);
    expect(bar).not.toHaveAttribute("data-stuck");
    scroller.scrollTop = 50;
    fireEvent.scroll(scroller);
    expect(bar).toHaveAttribute("data-stuck");
    scroller.scrollTop = 0;
    fireEvent.scroll(scroller);
    expect(bar).not.toHaveAttribute("data-stuck");
  });

  describe("swipe", () => {
    const setup = (n = 3, defaultIndex = 0) => {
      const result = render(<Car n={n} defaultIndex={defaultIndex} />);
      const view = result.container.querySelector(".ui-carousel-viewport") as HTMLElement;
      Object.defineProperty(view, "clientWidth", { configurable: true, value: 400 });
      const track = result.container.querySelector(".ui-carousel-track") as HTMLElement;
      return { view, track, ...result };
    };
    const ptr = (
      el: Element,
      type: "pointerDown" | "pointerMove" | "pointerUp" | "pointerCancel",
      x: number,
      y = 0,
      t = 0
    ) => {
      const ev = createEvent[type](el, {
        clientX: x,
        clientY: y,
        pointerId: 1,
        button: 0,
        bubbles: true,
      });
      Object.defineProperty(ev, "timeStamp", { value: 1000 + t }); // 0 would be replaced by Date.now()
      fireEvent(el, ev);
    };
    const status = () => screen.getByRole("status").textContent;

    it("a drag past min(80px, 25% width) switches to the next slide", () => {
      const { view } = setup();
      ptr(view, "pointerDown", 300, 0, 0);
      ptr(view, "pointerMove", 250, 0, 300);
      expect(view).not.toHaveAttribute("data-armed");
      ptr(view, "pointerMove", 200, 0, 600);
      expect(view).toHaveAttribute("data-armed");
      ptr(view, "pointerUp", 200, 0, 1000);
      expect(status()).toBe("Device 2 of 3");
      expect(view).not.toHaveAttribute("data-armed");
    });

    it("dragging right goes back", () => {
      const { view } = setup(3, 1);
      ptr(view, "pointerDown", 100, 0, 0);
      ptr(view, "pointerMove", 250, 0, 500);
      ptr(view, "pointerUp", 250, 0, 900);
      expect(status()).toBe("Device 1 of 3");
    });

    it("the threshold shrinks with a narrow carousel (25% of the width)", () => {
      const { view } = setup();
      Object.defineProperty(view, "clientWidth", { configurable: true, value: 200 }); // threshold 50
      ptr(view, "pointerDown", 300, 0, 0);
      ptr(view, "pointerMove", 245, 0, 500);
      ptr(view, "pointerUp", 245, 0, 1000);
      expect(status()).toBe("Device 2 of 3");
    });

    it("a short slow drag springs back", () => {
      const { view, track } = setup();
      ptr(view, "pointerDown", 300, 0, 0);
      ptr(view, "pointerMove", 270, 0, 500);
      expect(track.style.transform).toContain("-30px");
      expect(track).toHaveAttribute("data-dragging");
      ptr(view, "pointerUp", 270, 0, 2000);
      expect(status()).toBe("Device 1 of 3");
      expect(track.style.transform).toContain("+ 0px");
      expect(track).not.toHaveAttribute("data-dragging");
    });

    it("a quick flick of 30px switches even below the threshold", () => {
      const { view } = setup();
      ptr(view, "pointerDown", 300, 0, 0);
      ptr(view, "pointerMove", 270, 0, 20);
      ptr(view, "pointerUp", 270, 0, 40);
      expect(status()).toBe("Device 2 of 3");
    });

    it("less than 10px does not lock or move", () => {
      const { view, track } = setup();
      ptr(view, "pointerDown", 300, 0, 0);
      ptr(view, "pointerMove", 295, 3, 10);
      expect(track).not.toHaveAttribute("data-dragging");
      ptr(view, "pointerUp", 295, 3, 20);
      expect(status()).toBe("Device 1 of 3");
    });

    it("a mostly vertical gesture locks to y and never switches", () => {
      const { view, track } = setup();
      ptr(view, "pointerDown", 300, 0, 0);
      ptr(view, "pointerMove", 280, 60, 20);
      expect(track).not.toHaveAttribute("data-dragging");
      ptr(view, "pointerMove", 100, 80, 40);
      ptr(view, "pointerUp", 100, 80, 60);
      expect(status()).toBe("Device 1 of 3");
    });

    it("is elastic at the ends: moves at most 32px and does not switch", () => {
      const { view, track } = setup();
      ptr(view, "pointerDown", 100, 0, 0);
      ptr(view, "pointerMove", 400, 0, 10);
      expect(track.style.transform).toContain("32px");
      expect(view).not.toHaveAttribute("data-armed");
      ptr(view, "pointerUp", 400, 0, 20);
      expect(status()).toBe("Device 1 of 3");
    });

    it("ignores drags that start on data-no-swipe, buttons and inputs", () => {
      const { view, track, container } = setup();
      for (const target of [
        screen.getByTestId("ns0"),
        screen.getByTestId("btn0"),
        container.querySelector(".ui-carousel-slide h3") as Element,
      ]) {
        ptr(target, "pointerDown", 300, 0, 0);
        ptr(view, "pointerMove", 100, 0, 10);
        ptr(view, "pointerUp", 100, 0, 20);
      }
      // the first two are ignored; a drag from the heading is a real swipe
      expect(status()).toBe("Device 2 of 3");
      expect(track).not.toHaveAttribute("data-dragging");
    });

    it("ignores the secondary mouse button and other pointers", () => {
      const { view } = setup();
      const down = createEvent.pointerDown(view, { clientX: 300, pointerId: 1, button: 2 });
      fireEvent(view, down);
      ptr(view, "pointerMove", 100, 0, 10);
      ptr(view, "pointerUp", 100, 0, 20);
      expect(status()).toBe("Device 1 of 3");
      ptr(view, "pointerDown", 300, 0, 0);
      fireEvent(view, createEvent.pointerMove(view, { clientX: 100, clientY: 0, pointerId: 2 }));
      ptr(view, "pointerUp", 300, 0, 20);
      expect(status()).toBe("Device 1 of 3");
    });

    it("pointercancel springs back", () => {
      const { view } = setup();
      ptr(view, "pointerDown", 300, 0, 0);
      ptr(view, "pointerMove", 100, 0, 10);
      ptr(view, "pointerCancel", 100, 0, 20);
      expect(status()).toBe("Device 1 of 3");
    });

    it("swallows the click that ends a swipe", () => {
      vi.useFakeTimers();
      const { view } = setup();
      const onClick = vi.fn();
      const slide = screen.getByRole("heading", { name: "Slide 1" });
      slide.addEventListener("click", onClick);
      ptr(slide, "pointerDown", 300, 0, 0);
      ptr(view, "pointerMove", 100, 0, 100);
      ptr(view, "pointerUp", 100, 0, 200);
      fireEvent.click(slide);
      expect(onClick).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(60);
      });
      fireEvent.click(slide);
      expect(onClick).toHaveBeenCalledTimes(1);
    });
  });
});

/* ------------------------------------------------------------------ InlineEdit */
describe("InlineEdit", () => {
  const edit = (props: Partial<Parameters<typeof InlineEdit>[0]> = {}) => (
    <InlineEdit
      value="Living room"
      label="Device name"
      editHint="Change name"
      saveLabel="Save name"
      cancelLabel="Cancel"
      hint="Enter saves, Esc cancels"
      savingHint="Saving ..."
      saveError="Saving failed."
      validate={(v) => (v === "" ? "The name must not be empty." : null)}
      onSave={() => {}}
      {...props}
    />
  );

  const open = () => {
    fireEvent.click(screen.getByRole("button", { name: /Living room/ }));
    return screen.getByRole("textbox", { name: "Device name" }) as HTMLInputElement;
  };

  it("display mode: a button named '<value> – <hint>' with the pencil, the form is hidden", () => {
    const { container } = render(edit());
    const display = screen.getByRole("button", { name: /^Living room\s*– Change name$/ });
    expect(display).toHaveClass("ui-edit-display");
    expect(display).toHaveAttribute("title", "Living room");
    expect(container.querySelector(".ui-edit")).toHaveAttribute("data-mode", "display");
    expect(container.querySelector(".ui-edit-form")).toHaveAttribute("hidden");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("opens with the value selected and focused, and shows hint, counter and the icon buttons", () => {
    const { container } = render(edit());
    const input = open();
    expect(container.querySelector(".ui-edit")).toHaveAttribute("data-mode", "edit");
    expect(input).toHaveValue("Living room");
    expect(input).toHaveFocus();
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe("Living room".length);
    expect(input).toHaveAttribute("maxlength", "30");
    expect(input).toHaveAccessibleDescription("Enter saves, Esc cancels");
    expect(screen.getByRole("button", { name: "Save name" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    expect(container.querySelector(".ui-edit-count")).toHaveTextContent("11/30");
    expect(container.querySelector(".ui-edit-count")).toHaveAttribute("aria-hidden", "true");
  });

  it("the counter turns near the limit", () => {
    const { container } = render(edit());
    const input = open();
    expect(container.querySelector(".ui-edit-count")).not.toHaveAttribute("data-near");
    fireEvent.change(input, { target: { value: "x".repeat(26) } });
    expect(container.querySelector(".ui-edit-count")).toHaveTextContent("26/30");
    expect(container.querySelector(".ui-edit-count")).toHaveAttribute("data-near");
  });

  it("Enter saves the trimmed value and returns the focus to the display button", async () => {
    const onSave = vi.fn();
    render(edit({ onSave, savedAnnouncement: (v) => `Saved: ${v}` }));
    const input = open();
    fireEvent.change(input, { target: { value: "  Kitchen  " } });
    fireEvent.keyDown(input, { key: "Enter" });
    await act(async () => {});
    expect(onSave).toHaveBeenCalledWith("Kitchen");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("button", { name: /Living room/ })).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent("Saved: Kitchen");
  });

  it("the save button saves as well", async () => {
    const onSave = vi.fn();
    render(edit({ onSave }));
    open();
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    await act(async () => {});
    expect(onSave).toHaveBeenCalledWith("Living room");
  });

  it("Escape and the cancel button cancel without saving and give the focus back", () => {
    const onSave = vi.fn();
    render(edit({ onSave }));
    let input = open();
    fireEvent.change(input, { target: { value: "Changed" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Living room/ })).toHaveFocus();
    input = open();
    expect(input).toHaveValue("Living room"); // the draft was discarded
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("leaving the field does NOT save", () => {
    const onSave = vi.fn();
    render(edit({ onSave }));
    const input = open();
    fireEvent.change(input, { target: { value: "Changed" } });
    fireEvent.blur(input);
    act(() => document.body.focus());
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", { name: "Device name" })).toBeInTheDocument();
  });

  it("ignores Enter while an IME composition is running", () => {
    const onSave = vi.fn();
    render(edit({ onSave }));
    const input = open();
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(onSave).not.toHaveBeenCalled();
  });

  it("an invalid value shows the error with aria-invalid and aria-describedby, and typing clears it", async () => {
    const onSave = vi.fn();
    const { container } = render(edit({ onSave }));
    const input = open();
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.keyDown(input, { key: "Enter" });
    await act(async () => {});
    expect(onSave).not.toHaveBeenCalled();
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("The name must not be empty.");
    expect(container.querySelector(".ui-field-error")).not.toHaveAttribute("hidden");
    expect(container.querySelector(".ui-edit-hint")).toHaveAttribute("hidden");
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: "Ok" } });
    expect(input).not.toHaveAttribute("aria-invalid");
    expect(input).toHaveAccessibleDescription("Enter saves, Esc cancels");
    expect(container.querySelector(".ui-field-error")).toHaveAttribute("hidden");
  });

  it("saving locks the field (aria-busy), disables the buttons and ignores a second save", async () => {
    vi.useFakeTimers();
    const onSave = vi.fn(() => new Promise<void>((resolve) => setTimeout(resolve, 900)));
    const { container } = render(edit({ onSave }));
    const input = open();
    fireEvent.keyDown(input, { key: "Enter" });
    await settle(0);
    expect(input).toBeDisabled();
    expect(input).toHaveAttribute("aria-busy", "true");
    expect(container.querySelector(".ui-edit-field")).toHaveAttribute("data-saving", "true");
    expect(screen.getByRole("button", { name: "Save name" })).toHaveAttribute(
      "aria-disabled",
      "true"
    );
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveAttribute("aria-disabled", "true");
    expect(container.querySelector(".ui-edit-hint")).toHaveTextContent("Saving ...");
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await settle(0);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("textbox", { name: "Device name" })).toBeInTheDocument();
    await settle(900);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("button", { name: /Living room/ })).toHaveFocus();
  });

  it("a rejected save keeps the form, shows the error and refocuses the field", async () => {
    vi.useFakeTimers();
    const onSave = vi.fn(
      () =>
        new Promise<void>((_, reject) =>
          setTimeout(() => reject(new Error("Device unreachable")), 900)
        )
    );
    render(edit({ onSave }));
    const input = open();
    fireEvent.change(input, { target: { value: "Fail" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await settle(900);
    await settle(0);
    expect(input).not.toBeDisabled();
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Saving failed.");
    expect(input).toHaveFocus();
    expect(input).toHaveValue("Fail");
  });

  it("uses saveError (text or function) for a rejected save", async () => {
    const { rerender } = render(
      edit({ onSave: () => Promise.reject(new Error("x")), saveError: "Could not save." })
    );
    let input = open();
    fireEvent.keyDown(input, { key: "Enter" });
    await act(async () => {});
    expect(input).toHaveAccessibleDescription("Could not save.");
    rerender(
      edit({
        onSave: () => Promise.reject(new Error("boom")),
        saveError: (e) => `Failed: ${(e as Error).message}`,
      })
    );
    input = screen.getByRole("textbox", { name: "Device name" }) as HTMLInputElement;
    fireEvent.keyDown(input, { key: "Enter" });
    await act(async () => {});
    expect(input).toHaveAccessibleDescription("Failed: boom");
  });

  it("can start open (static state) without grabbing the focus", () => {
    render(edit({ defaultEditing: true, maxLength: 12 }));
    const input = screen.getByRole("textbox", { name: "Device name" });
    expect(input).not.toHaveFocus();
    expect(input).toHaveAttribute("maxlength", "12");
  });
});

/* ------------------------------------------------------------------ SelectableCard and ActionCard */
describe("SelectableCard", () => {
  it("is a label around a native checkbox: the whole card toggles it", () => {
    const onChange = vi.fn();
    render(
      <SelectableCard
        label="Living room"
        meta="SoundTouch 10 · 192.168.1.20"
        badges={<span>Online</span>}
        onChange={onChange}
      />
    );
    const box = screen.getByRole("checkbox", { name: /Living room/ });
    expect(box).toHaveClass("ui-selcard-input");
    expect(box.closest("label")).toHaveClass("ui-selcard");
    fireEvent.click(screen.getByText("Living room"));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(box).toBeChecked();
  });

  it("blocked: disabled input, dashed card via :disabled and a visible reason", () => {
    render(
      <SelectableCard label="Bedroom" disabled reason="Not selectable: the device is offline." />
    );
    const box = screen.getByRole("checkbox", { name: /Bedroom/ });
    expect(box).toBeDisabled();
    expect(box.closest("label")).toHaveTextContent("Not selectable: the device is offline.");
    expect(box.closest("label")?.querySelector(".ui-selcard-reason svg")).toBeInTheDocument();
  });

  it("radio cards form a group with the large variant", () => {
    function Wizard() {
      const [v, setV] = useState("new");
      return (
        <SelectableCardGroup legend="How to continue?">
          {[
            ["new", "Set up new"],
            ["restore", "Restore backup"],
          ].map(([value, label]) => (
            <SelectableCard
              key={value}
              type="radio"
              large
              name="wiz"
              value={value}
              label={label}
              checked={v === value}
              onChange={() => setV(value as string)}
            />
          ))}
        </SelectableCardGroup>
      );
    }
    render(<Wizard />);
    const group = screen.getByRole("group", { name: "How to continue?" });
    const radios = within(group).getAllByRole("radio");
    expect(radios).toHaveLength(2);
    expect(radios[0]).toBeChecked();
    expect(radios[0]?.closest("label")).toHaveClass("ui-selcard--lg");
    fireEvent.click(radios[1] as HTMLElement);
    expect(radios[1]).toBeChecked();
    expect(radios[0]).not.toBeChecked();
  });

  it("a card that becomes full gets disabled with its reason (controlled by the parent)", () => {
    function Pair() {
      const [picked, setPicked] = useState<string[]>(["b", "c"]);
      return (
        <SelectableCardGroup legend="Pick two">
          {["a", "b", "c"].map((id) => {
            const checked = picked.includes(id);
            const full = picked.length >= 2 && !checked;
            return (
              <SelectableCard
                key={id}
                label={`Speaker ${id}`}
                checked={checked}
                disabled={full}
                reason={full ? "Two are already chosen." : undefined}
                onChange={() =>
                  setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
                }
              />
            );
          })}
        </SelectableCardGroup>
      );
    }
    render(<Pair />);
    expect(screen.getByRole("checkbox", { name: /Speaker a/ })).toBeDisabled();
    expect(screen.getByText("Two are already chosen.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: /Speaker b/ }));
    expect(screen.getByRole("checkbox", { name: /Speaker a/ })).toBeEnabled();
    expect(screen.queryByText("Two are already chosen.")).toBeNull();
  });
});

describe("ActionCard", () => {
  it("is one button with a short name, described by the description", () => {
    const onAction = vi.fn();
    const { container } = render(
      <ActionCard
        label="Set up device"
        description="Prepares a new SoundTouch."
        onAction={onAction}
      />
    );
    const b = screen.getByRole("button", { name: "Set up device" });
    expect(b).toHaveClass("ui-actcard-btn");
    expect(b).toHaveAccessibleDescription("Prepares a new SoundTouch.");
    expect(container.querySelector(".ui-actcard-chevron svg")).toBeInTheDocument();
    fireEvent.click(b);
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it("disabled: aria-disabled and focusable, the description is the visible reason, no action", () => {
    const onAction = vi.fn();
    render(
      <ActionCard
        label="Create pair"
        description="You need two free speakers."
        disabled
        onAction={onAction}
      />
    );
    const b = screen.getByRole("button", { name: "Create pair" });
    expect(b).toHaveAttribute("aria-disabled", "true");
    expect(b).not.toBeDisabled();
    fireEvent.click(b);
    expect(onAction).not.toHaveBeenCalled();
    expect(b).toHaveAccessibleDescription(/You need two free speakers\./);
  });

  it("busy and current states", () => {
    const onAction = vi.fn();
    const { container, rerender } = render(
      <ActionCard label="Search" description="Searching ..." busy onAction={onAction} />
    );
    expect(container.querySelector(".ui-actcard")).toHaveAttribute("aria-busy", "true");
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(onAction).not.toHaveBeenCalled();
    rerender(<ActionCard label="Search" description="Chosen" current />);
    expect(container.querySelector(".ui-actcard")).toHaveAttribute("data-current");
    expect(screen.getByRole("button", { name: "Search" })).toHaveAttribute("aria-current", "true");
  });

  it("a Promise from onAction shows busy until it settles and blocks a second click", async () => {
    vi.useFakeTimers();
    const onAction = vi.fn(() => new Promise<void>((resolve) => setTimeout(resolve, 900)));
    const { container } = render(<ActionCard label="Open" description="d" onAction={onAction} />);
    const b = screen.getByRole("button", { name: "Open" });
    fireEvent.click(b);
    await settle(0);
    expect(container.querySelector(".ui-actcard")).toHaveAttribute("aria-busy", "true");
    fireEvent.click(b);
    expect(onAction).toHaveBeenCalledTimes(1);
    await settle(900);
    expect(container.querySelector(".ui-actcard")).not.toHaveAttribute("aria-busy");
  });
});
