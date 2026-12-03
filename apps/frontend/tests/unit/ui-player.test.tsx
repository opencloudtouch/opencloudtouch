/**
 * Component catalog, group B (player and devices), part 1: segmented control, icon toggle, transport,
 * volume, avatar, now playing and truncated text.
 * Behaviour under test: roles, accessible names, states, keyboard operation, busy/failed flows, overflow detection.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  Avatar,
  IconToggle,
  NowPlaying,
  SegmentedControl,
  TransportBar,
  TransportKey,
  TruncatedText,
  VolumeControl,
  avatarInitials,
  avatarTone,
  type SegmentedOption,
} from "../../src/ui/index-player";
import { Icon } from "../../src/ui";

let errorSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  expect(errorSpy).not.toHaveBeenCalled();
  errorSpy.mockRestore();
  vi.useRealTimers();
});

const focus = (el: HTMLElement) => act(() => el.focus());
const blur = (el: HTMLElement) => act(() => el.blur());

const settle = async (ms = 0) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

/* ------------------------------------------------------------------ SegmentedControl */
const SOURCES: SegmentedOption[] = [
  { value: "radio", label: "Radio", icon: Icon.Radio(18) },
  { value: "bt", label: "Bluetooth", icon: Icon.Bluetooth(18) },
  { value: "aux", label: "AUX", icon: Icon.Headphones(18) },
  {
    value: "air",
    label: "AirPlay",
    icon: Icon.Airplay(18),
    disabled: true,
    reason: "AirPlay is not available.",
  },
];

function Seg({
  options = SOURCES,
  activation,
  onChange,
  variant,
  note,
}: {
  options?: SegmentedOption[];
  activation?: "auto" | "manual";
  onChange?: (v: string) => void | Promise<unknown>;
  variant?: "icon" | "labels" | "text";
  note?: string;
}) {
  const [value, setValue] = useState("radio");
  return (
    <SegmentedControl
      label="Source"
      options={options}
      value={value}
      variant={variant}
      activation={activation}
      note={note}
      onChange={(v) => {
        const result = onChange?.(v);
        if (result && typeof (result as Promise<unknown>).then === "function") {
          return (result as Promise<unknown>).then(() => setValue(v));
        }
        setValue(v);
        return undefined;
      }}
    />
  );
}

describe("SegmentedControl", () => {
  it("is a radiogroup of radios with the label as accessible name and a roving tabindex", () => {
    render(<Seg />);
    const group = screen.getByRole("radiogroup", { name: "Source" });
    expect(group).toHaveClass("ui-seg", "ui-seg--icon");
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => r.getAttribute("aria-checked"))).toEqual([
      "true",
      "false",
      "false",
      "false",
    ]);
    expect(radios.map((r) => r.tabIndex)).toEqual([0, -1, -1, -1]);
    expect(screen.getByRole("radio", { name: "Bluetooth" })).toBeInTheDocument();
  });

  it("maps the variants to the class API", () => {
    const { rerender } = render(
      <SegmentedControl
        label="L"
        options={SOURCES}
        value="radio"
        onChange={() => {}}
        variant="labels"
      />
    );
    expect(screen.getByRole("radiogroup")).toHaveClass("ui-seg--icon", "ui-seg--labels");
    rerender(
      <SegmentedControl
        label="L"
        options={SOURCES}
        value="radio"
        onChange={() => {}}
        variant="text"
        block
      />
    );
    expect(screen.getByRole("radiogroup")).toHaveClass("ui-seg--text", "ui-seg--block");
    expect(document.querySelector(".ui-seg-icon")).toBeNull();
  });

  it("chooses on click and keeps the choice", () => {
    const onChange = vi.fn();
    render(<Seg onChange={onChange} />);
    fireEvent.click(screen.getByRole("radio", { name: "AUX" }));
    expect(onChange).toHaveBeenCalledWith("aux");
    expect(screen.getByRole("radio", { name: "AUX" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "AUX" }).tabIndex).toBe(0);
    fireEvent.click(screen.getByRole("radio", { name: "AUX" }));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("automatic activation: arrows choose, wrap around, Home and End jump", () => {
    const onChange = vi.fn();
    render(<Seg onChange={onChange} />);
    const radio = screen.getByRole("radio", { name: "Radio" });
    focus(radio);
    fireEvent.keyDown(radio, { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith("bt");
    expect(screen.getByRole("radio", { name: "Bluetooth" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("radio", { name: "Bluetooth" }), { key: "ArrowLeft" });
    expect(onChange).toHaveBeenLastCalledWith("radio");
    fireEvent.keyDown(screen.getByRole("radio", { name: "Radio" }), { key: "ArrowUp" });
    expect(screen.getByRole("radio", { name: "AirPlay" })).toHaveFocus(); // wrapped, disabled option takes focus only
    fireEvent.keyDown(screen.getByRole("radio", { name: "AirPlay" }), { key: "Home" });
    expect(screen.getByRole("radio", { name: "Radio" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("radio", { name: "Radio" }), { key: "End" });
    expect(screen.getByRole("radio", { name: "AirPlay" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("radio", { name: "AirPlay" }), { key: "ArrowDown" });
    expect(screen.getByRole("radio", { name: "Radio" })).toHaveFocus();
  });

  it("manual activation: arrows only move focus and the tab stop, Enter/click chooses", () => {
    const onChange = vi.fn();
    render(<Seg activation="manual" onChange={onChange} />);
    const radio = screen.getByRole("radio", { name: "Radio" });
    focus(radio);
    fireEvent.keyDown(radio, { key: "ArrowRight" });
    const bt = screen.getByRole("radio", { name: "Bluetooth" });
    expect(bt).toHaveFocus();
    expect(bt.tabIndex).toBe(0);
    expect(radio.tabIndex).toBe(-1);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(bt);
    expect(onChange).toHaveBeenCalledWith("bt");
  });

  it("an unavailable option stays focusable, does not choose and shows its reason", () => {
    const onChange = vi.fn();
    render(<Seg onChange={onChange} />);
    const air = screen.getByRole("radio", { name: "AirPlay" });
    expect(air).toHaveAttribute("aria-disabled", "true");
    expect(air).not.toBeDisabled();
    focus(air);
    expect(screen.getByRole("status")).toHaveTextContent("AirPlay is not available.");
    expect(air).toHaveAccessibleDescription("AirPlay is not available.");
    fireEvent.click(air);
    expect(onChange).not.toHaveBeenCalled();
    expect(air).toHaveAttribute("aria-checked", "false");
    blur(air);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("shows the group note", () => {
    render(<Seg note="Pick a source" />);
    expect(screen.getByRole("status")).toHaveTextContent("Pick a source");
  });

  it("busy then failed then retry: spinner, locked group, danger note, second try works", async () => {
    vi.useFakeTimers();
    let attempts = 0;
    const options: SegmentedOption[] = [
      { value: "radio", label: "Radio" },
      {
        value: "bt",
        label: "Bluetooth",
        busyText: "Switching to Bluetooth ...",
        failedText: "Bluetooth is not reachable.",
      },
      { value: "aux", label: "AUX" },
    ];
    const onChange = (v: string) => {
      if (v !== "bt") return undefined;
      attempts += 1;
      return new Promise<void>((resolve, reject) =>
        setTimeout(() => (attempts === 1 ? reject(new Error("no")) : resolve()), 900)
      );
    };
    render(<Seg options={options} onChange={onChange} />);
    const bt = screen.getByRole("radio", { name: "Bluetooth" });
    fireEvent.click(bt);
    await settle(0);
    expect(bt).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("radiogroup")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("status")).toHaveTextContent("Switching to Bluetooth ...");
    // the busy group ignores other choices
    fireEvent.click(screen.getByRole("radio", { name: "AUX" }));
    expect(screen.getByRole("radio", { name: "AUX" })).toHaveAttribute("aria-checked", "false");

    await settle(900);
    expect(bt).not.toHaveAttribute("aria-busy");
    expect(screen.getByRole("radiogroup")).not.toHaveAttribute("aria-busy");
    expect(bt).toHaveAttribute("data-state", "failed");
    expect(bt).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("status")).toHaveTextContent("Bluetooth is not reachable.");
    expect(screen.getByRole("status")).toHaveAttribute("data-tone", "danger");

    fireEvent.click(bt); // retry
    await settle(900);
    expect(bt).toHaveAttribute("aria-checked", "true");
    expect(bt).not.toHaveAttribute("data-state");
    expect(attempts).toBe(2);
  });

  it("accepts busy and failed from outside", () => {
    render(
      <SegmentedControl
        label="L"
        value="a"
        onChange={() => {}}
        options={[
          { value: "a", label: "A" },
          { value: "b", label: "B", busy: true },
          { value: "c", label: "C", failed: true },
        ]}
      />
    );
    expect(screen.getByRole("radio", { name: "B" })).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("radio", { name: "C" })).toHaveAttribute("data-state", "failed");
  });
});

/* ------------------------------------------------------------------ IconToggle */
describe("IconToggle", () => {
  it("is a toggle button with a static name and aria-pressed", () => {
    const onPressedChange = vi.fn();
    render(
      <IconToggle
        aria-label="Power Kitchen"
        pressed={false}
        iconOff={Icon.Power(22)}
        success
        mark
        onPressedChange={onPressedChange}
      />
    );
    const b = screen.getByRole("button", { name: "Power Kitchen" });
    expect(b).toHaveClass("ui-itoggle", "ui-itoggle--success", "ui-itoggle--mark");
    expect(b).toHaveAttribute("type", "button");
    expect(b).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(b);
    expect(onPressedChange).toHaveBeenCalledWith(true);
  });

  it("renders both icons and reports the opposite state when pressed", () => {
    const onPressedChange = vi.fn();
    render(
      <IconToggle
        aria-label="Mute"
        pressed
        iconOff={<i data-testid="off" />}
        iconOn={<i data-testid="on" />}
        onPressedChange={onPressedChange}
      />
    );
    expect(screen.getByTestId("off").parentElement).toHaveClass("ui-itoggle-icon--off");
    expect(screen.getByTestId("on").parentElement).toHaveClass("ui-itoggle-icon--on");
    fireEvent.click(screen.getByRole("button", { name: "Mute" }));
    expect(onPressedChange).toHaveBeenCalledWith(false);
  });

  it("labelled variant renders both texts", () => {
    render(
      <IconToggle pressed={false} iconOff={Icon.Power(20)} textOff="Off" textOn="On" success />
    );
    const b = screen.getByRole("button");
    expect(b).toHaveClass("ui-itoggle--labelled");
    expect(b.querySelector(".ui-itoggle-text--off")).toHaveTextContent("Off");
    expect(b.querySelector(".ui-itoggle-text--on")).toHaveTextContent("On");
  });

  it("ignores clicks while busy or unavailable, and stays focusable", () => {
    const onPressedChange = vi.fn();
    const { rerender } = render(
      <IconToggle
        aria-label="P"
        pressed={false}
        iconOff="x"
        busy
        onPressedChange={onPressedChange}
      />
    );
    const b = screen.getByRole("button", { name: "P" });
    expect(b).toHaveAttribute("aria-busy", "true");
    fireEvent.click(b);
    rerender(
      <IconToggle
        aria-label="P"
        pressed={false}
        iconOff="x"
        disabled
        onPressedChange={onPressedChange}
      />
    );
    expect(b).toHaveAttribute("aria-disabled", "true");
    expect(b).not.toBeDisabled();
    fireEvent.click(b);
    expect(onPressedChange).not.toHaveBeenCalled();
    rerender(<IconToggle aria-label="P" pressed={false} iconOff="x" nativeDisabled />);
    expect(b).toBeDisabled();
  });

  it("shows busy until a returned Promise settles", async () => {
    vi.useFakeTimers();
    function Demo() {
      const [on, setOn] = useState(true);
      return (
        <IconToggle
          aria-label="Power"
          pressed={on}
          iconOff="x"
          onPressedChange={(next) =>
            new Promise<void>((resolve) =>
              setTimeout(() => {
                setOn(next);
                resolve();
              }, 900)
            )
          }
        />
      );
    }
    render(<Demo />);
    const b = screen.getByRole("button", { name: "Power" });
    fireEvent.click(b);
    await settle(0);
    expect(b).toHaveAttribute("aria-busy", "true");
    fireEvent.click(b); // ignored while busy
    await settle(900);
    expect(b).not.toHaveAttribute("aria-busy");
    expect(b).toHaveAttribute("aria-pressed", "false");
  });
});

/* ------------------------------------------------------------------ Transport */
describe("TransportBar", () => {
  it("is a named group of keys with the matching class API", () => {
    render(
      <TransportBar label="Playback Living room" state="paused">
        <TransportKey kind="prev" label="Previous" />
        <TransportKey kind="play" label="Start playback" />
        <TransportKey kind="stop" label="Stop" />
        <TransportKey kind="next" label="Next" />
      </TransportBar>
    );
    const group = screen.getByRole("group", { name: "Playback Living room" });
    expect(group).toHaveClass("ui-transport");
    expect(group).toHaveAttribute("data-state", "paused");
    expect(screen.getByRole("button", { name: "Start playback" })).toHaveClass(
      "ui-transport-key--primary"
    );
    expect(screen.getByRole("button", { name: "Stop" })).toHaveClass("ui-transport-key--stop");
    expect(screen.getAllByRole("button")).toHaveLength(4);
  });

  it("one play button whose name switches and which has no aria-pressed", () => {
    function Demo() {
      const [playing, setPlaying] = useState(false);
      return (
        <TransportBar label="Playback" state={playing ? "playing" : "paused"}>
          <TransportKey
            kind="play"
            playing={playing}
            label={playing ? "Pause" : "Start playback"}
            onClick={() => setPlaying((p) => !p)}
          />
        </TransportBar>
      );
    }
    render(<Demo />);
    const play = screen.getByRole("button", { name: "Start playback" });
    expect(play).not.toHaveAttribute("aria-pressed");
    fireEvent.click(play);
    expect(screen.getByRole("button", { name: "Pause" })).toBe(play);
  });

  it("small bar uses the small class", () => {
    render(
      <TransportBar label="Mini" small>
        <TransportKey kind="play" label="Play" />
      </TransportBar>
    );
    expect(screen.getByRole("group")).toHaveClass("ui-transport--sm");
  });

  it("buffering makes only the play key busy; a busy or locked key ignores clicks", () => {
    const onPrev = vi.fn();
    const onPlay = vi.fn();
    const onNext = vi.fn();
    render(
      <TransportBar label="Playback" state="buffering">
        <TransportKey kind="prev" label="Previous" onClick={onPrev} />
        <TransportKey kind="play" label="Starting" onClick={onPlay} />
        <TransportKey kind="next" label="Next" disabled onClick={onNext} />
      </TransportBar>
    );
    expect(screen.getByRole("button", { name: "Starting" })).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "Previous" })).not.toHaveAttribute("aria-busy");
    fireEvent.click(screen.getByRole("button", { name: "Starting" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(onPlay).not.toHaveBeenCalled();
    expect(onNext).not.toHaveBeenCalled();
    expect(onPrev).toHaveBeenCalledTimes(1);
    const next = screen.getByRole("button", { name: "Next" });
    expect(next).toHaveAttribute("aria-disabled", "true");
    expect(next).not.toBeDisabled();
  });

  it("a key can be busy on its own", () => {
    render(
      <TransportBar label="Playback">
        <TransportKey kind="next" label="Loading next" busy />
      </TransportBar>
    );
    expect(screen.getByRole("button", { name: "Loading next" })).toHaveAttribute(
      "aria-busy",
      "true"
    );
  });

  it("noControl replaces the keys with a note in the reserved row", () => {
    render(
      <TransportBar label="Playback AUX" noControl="Controlled on the connected device.">
        <TransportKey kind="play" label="Play" />
      </TransportBar>
    );
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("group", { name: "Playback AUX" })).toHaveTextContent(
      "Controlled on the connected device."
    );
    expect(document.querySelector(".ui-transport-note")).toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ VolumeControl */
describe("VolumeControl", () => {
  const valueText = (v: number, muted: boolean) => (muted ? `Muted, ${v} percent` : `${v} percent`);

  function Vol(props: { initialMuted?: boolean; onChange?: (v: number) => void }) {
    const [value, setValue] = useState(42);
    const [muted, setMuted] = useState(props.initialMuted ?? false);
    return (
      <VolumeControl
        label="Volume Living room"
        muteLabel="Mute"
        value={value}
        muted={muted}
        valueText={valueText}
        mutedText="Muted"
        onChange={(v) => {
          props.onChange?.(v);
          setValue(v);
        }}
        onMutedChange={setMuted}
      />
    );
  }

  it("is a mute toggle plus a native range slider with value text and fill", () => {
    render(<Vol />);
    const slider = screen.getByRole("slider", { name: "Volume Living room" });
    expect(slider).toHaveAttribute("type", "range");
    expect(slider).toHaveAttribute("aria-valuetext", "42 percent");
    expect(slider.style.getPropertyValue("--pct")).toContain("0.42");
    expect(screen.getByRole("button", { name: "Mute" })).toHaveAttribute("aria-pressed", "false");
    expect(document.querySelector(".ui-vol")).toHaveAttribute("data-no-swipe");
    expect(document.querySelector(".ui-vol-value")).toHaveTextContent("42");
  });

  it("changing the slider reports a number and updates the value text", () => {
    const onChange = vi.fn();
    render(<Vol onChange={onChange} />);
    const slider = screen.getByRole("slider");
    fireEvent.change(slider, { target: { value: "70" } });
    expect(onChange).toHaveBeenCalledWith(70);
    expect(slider).toHaveAttribute("aria-valuetext", "70 percent");
  });

  it("mute toggles the muted look and text; moving the slider unmutes", () => {
    render(<Vol />);
    const mute = screen.getByRole("button", { name: "Mute" });
    fireEvent.click(mute);
    expect(mute).toHaveAttribute("aria-pressed", "true");
    expect(document.querySelector(".ui-vol")).toHaveClass("ui-vol--muted");
    expect(document.querySelector(".ui-vol-value")).toHaveTextContent("Muted");
    expect(screen.getByRole("slider")).toHaveAttribute("aria-valuetext", "Muted, 42 percent");
    fireEvent.change(screen.getByRole("slider"), { target: { value: "50" } });
    expect(mute).toHaveAttribute("aria-pressed", "false");
    expect(document.querySelector(".ui-vol")).not.toHaveClass("ui-vol--muted");
    expect(document.querySelector(".ui-vol-value")).toHaveTextContent("50");
  });

  it("inert (standby) is shown but cannot be operated", () => {
    render(
      <VolumeControl
        label="Volume"
        muteLabel="Mute"
        value={55}
        valueText={valueText}
        onChange={() => {}}
        inert
      />
    );
    const root = document.querySelector(".ui-vol");
    expect(root).toHaveClass("ui-vol--inert");
    expect(root).toHaveAttribute("inert");
    expect(screen.getByRole("slider", { hidden: true })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Mute", hidden: true })).toHaveAttribute(
      "aria-disabled",
      "true"
    );
    expect(document.querySelector(".ui-vol-value")).toHaveTextContent("–");
  });

  it("disabled (zone member) disables both natively", () => {
    render(
      <VolumeControl
        label="Volume"
        muteLabel="Mute"
        value={48}
        valueText={valueText}
        onChange={() => {}}
        disabled
      />
    );
    expect(screen.getByRole("slider")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Mute" })).toBeDisabled();
  });

  it("honours min, max and step", () => {
    render(
      <VolumeControl
        label="V"
        muteLabel="M"
        value={10}
        min={0}
        max={20}
        step={5}
        valueText={valueText}
        onChange={() => {}}
      />
    );
    const slider = screen.getByRole("slider");
    expect(slider).toHaveAttribute("max", "20");
    expect(slider).toHaveAttribute("step", "5");
    expect(slider.style.getPropertyValue("--pct")).toContain("0.5");
  });
});

/* ------------------------------------------------------------------ Avatar */
describe("Avatar", () => {
  it("derives initials: two words give two first letters, one word two letters", () => {
    expect(avatarInitials("Radio Paradise")).toBe("RP");
    expect(avatarInitials("WDR 2")).toBe("W2");
    expect(avatarInitials("SWR3")).toBe("SW");
    expect(avatarInitials("Deutschlandfunk")).toBe("DE");
    expect(avatarInitials("  x ")).toBe("X");
    expect(avatarInitials("")).toBe("");
  });

  it("derives a deterministic tone 0..7", () => {
    expect(avatarTone("Radio Paradise")).toBe(avatarTone("radio paradise "));
    const tones = new Set(
      ["A", "B", "C", "D", "E", "F", "G", "H", "Radio", "SWR3", "NDR 2"].map(avatarTone)
    );
    for (const t of tones) {
      expect(t).toBeGreaterThanOrEqual(0);
      expect(t).toBeLessThan(8);
    }
    expect(tones.size).toBeGreaterThan(1);
  });

  it("renders initials with the tone class and a name when labelled", () => {
    render(<Avatar name="Radio Paradise" label="Radio Paradise" size={44} />);
    const a = screen.getByRole("img", { name: "Radio Paradise" });
    expect(a).toHaveClass(
      "ui-avatar",
      "ui-avatar--44",
      `ui-avatar--t${avatarTone("Radio Paradise")}`
    );
    expect(a.querySelector(".ui-avatar-text")).toHaveTextContent("RP");
  });

  it("is decorative without a label", () => {
    const { container } = render(<Avatar name="SWR3" />);
    const a = container.querySelector(".ui-avatar");
    expect(a).toHaveAttribute("aria-hidden", "true");
    expect(a).toHaveClass("ui-avatar--40");
  });

  it("falls back to the initials when the image fails and recovers with a new source", () => {
    const { container, rerender } = render(<Avatar name="SWR3" src="logo.png" label="SWR3" />);
    const a = container.querySelector(".ui-avatar");
    expect(a).not.toHaveAttribute("data-failed");
    fireEvent.error(container.querySelector(".ui-avatar-img") as Element);
    expect(a).toHaveAttribute("data-failed");
    expect(a?.querySelector(".ui-avatar-text")).toHaveTextContent("SW");
    rerender(<Avatar name="SWR3" src="other.png" label="SWR3" />);
    expect(container.querySelector(".ui-avatar")).not.toHaveAttribute("data-failed");
  });

  it("source tile, round, cover and forced tone", () => {
    const { container } = render(
      <>
        <Avatar icon={Icon.Radio(20)} label="Radio" />
        <Avatar name="1LIVE" round tone={6} />
        <Avatar size="cover" src="cover.png" label="Cover" />
      </>
    );
    const tiles = container.querySelectorAll(".ui-avatar");
    expect(tiles[0]).toHaveClass("ui-avatar--source");
    expect(tiles[0]?.className).not.toMatch(/--t\d/);
    expect(tiles[1]).toHaveClass("ui-avatar--round", "ui-avatar--t6");
    expect(tiles[2]).toHaveClass("ui-avatar--cover");
    expect(tiles[2]?.querySelector(".ui-avatar-text")).toBeNull();
  });
});

/* ------------------------------------------------------------------ NowPlaying */
describe("NowPlaying", () => {
  it("renders source, station, cover, title, artist and a state line", () => {
    const { container } = render(
      <NowPlaying
        state="playing"
        source={{ icon: Icon.Radio(20), label: "Internet radio" }}
        station="Radio Paradise"
        art={{ name: "Radio Paradise", label: "Cover" }}
        title="Hotel California"
        artist="Eagles"
        stateText="Playing"
        announce
      />
    );
    expect(container.querySelector(".ui-np")).toHaveAttribute("data-state", "playing");
    expect(screen.getByRole("img", { name: "Internet radio" })).toHaveClass("ui-avatar--source");
    expect(screen.getByRole("img", { name: "Cover" })).toHaveClass("ui-avatar--cover", "ui-np-art");
    expect(container.querySelector(".ui-np-title")).toHaveTextContent("Hotel California");
    expect(container.querySelector(".ui-np-artist")).toHaveTextContent("Eagles");
    expect(screen.getByRole("status")).toHaveTextContent("Playing");
  });

  it("every state keeps the same silhouette (title and artist slots exist even when empty)", () => {
    const states = [
      "playing",
      "paused",
      "buffering",
      "standby",
      "none",
      "aux",
      "bluetooth",
    ] as const;
    for (const state of states) {
      const { container, unmount } = render(<NowPlaying state={state} stateText="x" />);
      expect(container.querySelector(".ui-np")).toHaveAttribute("data-state", state);
      expect(container.querySelector(".ui-np-meta .ui-np-title")).toBeInTheDocument();
      expect(container.querySelector(".ui-np-meta .ui-np-artist")).toBeInTheDocument();
      expect(container.querySelector(".ui-np-state svg")).toBeInTheDocument();
      unmount();
    }
  });

  it("empty states show the dashed silhouette instead of the cover", () => {
    const { container } = render(
      <NowPlaying
        state="standby"
        art={{ name: "x", label: "Cover" }}
        empty={{ icon: Icon.Power(28), title: "Standby", text: "Device is in standby." }}
      />
    );
    expect(container.querySelector(".ui-np-empty strong")).toHaveTextContent("Standby");
    expect(container.querySelector(".ui-np-empty small")).toHaveTextContent(
      "Device is in standby."
    );
    expect(screen.queryByRole("img", { name: "Cover" })).toBeNull();
  });

  it("compact is one row with a small tile, and can show a standby line", () => {
    const { container } = render(
      <NowPlaying
        compact
        state="standby"
        art={{ icon: Icon.Radio(18), label: "Standby" }}
        line={<span>Standby</span>}
      />
    );
    expect(container.querySelector(".ui-np")).toHaveClass("ui-np--compact");
    expect(screen.getByRole("img", { name: "Standby" })).toHaveClass("ui-avatar--32");
    expect(container.querySelector(".ui-np-line")).toHaveTextContent("Standby");
    expect(container.querySelector(".ui-np-state")).toBeNull();
  });

  it("a marquee title gets a pause button", () => {
    render(<NowPlaying state="playing" title="A very long title" pauseLabel="Pause scrolling" />);
    expect(document.querySelector(".ui-trunc-pause")).toHaveAttribute(
      "aria-label",
      "Pause scrolling"
    );
  });
});

/* ------------------------------------------------------------------ TruncatedText */
describe("TruncatedText", () => {
  let observers: Array<() => void> = [];
  const dims = { scrollWidth: 100, clientWidth: 100, scrollHeight: 20, clientHeight: 20 };
  const originals = new Map<string, PropertyDescriptor | undefined>();

  beforeEach(() => {
    observers = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(cb: () => void) {
          observers.push(cb);
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    for (const key of Object.keys(dims) as Array<keyof typeof dims>) {
      originals.set(key, Object.getOwnPropertyDescriptor(Element.prototype, key));
      Object.defineProperty(Element.prototype, key, { configurable: true, get: () => dims[key] });
    }
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    for (const [key, desc] of originals) {
      if (desc) Object.defineProperty(Element.prototype, key, desc);
      else delete (Element.prototype as unknown as Record<string, unknown>)[key];
    }
    dims.scrollWidth = dims.clientWidth = 100;
    dims.scrollHeight = dims.clientHeight = 20;
  });

  const resize = () =>
    act(() => {
      for (const cb of observers) cb();
    });

  it("keeps the full text in the DOM and has no tooltip, focus or marquee when it fits", () => {
    const { container } = render(<TruncatedText>SWR3</TruncatedText>);
    const t = container.querySelector(".ui-trunc");
    expect(t).not.toHaveAttribute("data-overflow");
    expect(t).not.toHaveAttribute("tabindex");
    expect(container.querySelector(".ui-trunc-inner")).toHaveTextContent("SWR3");
    expect(container.querySelector(".ui-trunc-tip")).toHaveTextContent("SWR3");
  });

  it("detects overflow: marks it, becomes focusable and sets the marquee distance", () => {
    dims.scrollWidth = 340;
    dims.clientWidth = 200;
    const { container } = render(
      <TruncatedText mode="marquee" pauseLabel="Pause scrolling">
        A long station name that does not fit
      </TruncatedText>
    );
    const t = container.querySelector(".ui-trunc") as HTMLElement;
    expect(t).toHaveClass("ui-trunc--marquee");
    expect(t).toHaveAttribute("data-overflow");
    expect(t).toHaveAttribute("tabindex", "0");
    expect(t.style.getPropertyValue("--ui-trunc-shift")).toBe("-140px");
    expect(t.style.getPropertyValue("--ui-trunc-dur")).toBe("11s");
    expect(screen.getByRole("button", { name: "Pause scrolling" })).toBeVisible();
  });

  it("re-measures when the box is resized", () => {
    dims.scrollWidth = 340;
    dims.clientWidth = 200;
    const { container } = render(<TruncatedText>Some long text</TruncatedText>);
    const t = container.querySelector(".ui-trunc") as HTMLElement;
    expect(t).toHaveAttribute("data-overflow");
    dims.clientWidth = 400;
    resize();
    expect(t).not.toHaveAttribute("data-overflow");
    expect(t).not.toHaveAttribute("tabindex");
    dims.clientWidth = 100;
    resize();
    expect(t).toHaveAttribute("data-overflow");
  });

  it("clamp2 measures the height instead of the width", () => {
    dims.scrollHeight = 60;
    dims.clientHeight = 40;
    const { container } = render(
      <TruncatedText mode="clamp2">Two lines of text maybe</TruncatedText>
    );
    const t = container.querySelector(".ui-trunc") as HTMLElement;
    expect(t).toHaveClass("ui-trunc--clamp2");
    expect(t).toHaveAttribute("data-overflow");
    expect(t.style.getPropertyValue("--ui-trunc-shift")).toBe("");
  });

  it("the pause button is hidden without overflow and toggles aria-pressed and data-paused", () => {
    const { container, rerender } = render(
      <TruncatedText mode="marquee" pauseLabel="Pause scrolling">
        Short
      </TruncatedText>
    );
    expect(document.querySelector(".ui-trunc-pause")).not.toBeVisible();
    dims.scrollWidth = 300;
    dims.clientWidth = 100;
    rerender(
      <TruncatedText mode="marquee" pauseLabel="Pause scrolling">
        A much longer text
      </TruncatedText>
    );
    const pause = screen.getByRole("button", { name: "Pause scrolling" });
    expect(pause).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(pause);
    expect(pause).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelector(".ui-trunc")).toHaveAttribute("data-paused");
    fireEvent.click(pause);
    expect(container.querySelector(".ui-trunc")).not.toHaveAttribute("data-paused");
  });

  it("Escape hides the tooltip until the pointer or focus leaves", () => {
    dims.scrollWidth = 300;
    const { container } = render(<TruncatedText>A text that is too long</TruncatedText>);
    const wrap = container.querySelector(".ui-trunc-wrap") as HTMLElement;
    const t = container.querySelector(".ui-trunc") as HTMLElement;
    fireEvent.keyDown(t, { key: "Escape" });
    expect(wrap).toHaveAttribute("data-tip-off");
    fireEvent.mouseLeave(wrap);
    expect(wrap).not.toHaveAttribute("data-tip-off");
    fireEvent.keyDown(t, { key: "Escape" });
    fireEvent.blur(t);
    expect(wrap).not.toHaveAttribute("data-tip-off");
  });

  it("bare text never becomes focusable and renders no tooltip or button", () => {
    dims.scrollWidth = 300;
    const { container } = render(
      <button type="button" title="Long name">
        <TruncatedText bare className="extra">
          A text that is too long
        </TruncatedText>
      </button>
    );
    const t = container.querySelector(".ui-trunc") as HTMLElement;
    expect(t).toHaveAttribute("data-overflow");
    expect(t).not.toHaveAttribute("tabindex");
    expect(t).toHaveClass("extra");
    expect(container.querySelector(".ui-trunc-tip")).toBeNull();
    expect(container.querySelector(".ui-trunc-wrap")).toBeNull();
  });

  it("inside a button or link the text is not made focusable even with the wrapper", () => {
    dims.scrollWidth = 300;
    const { container } = render(
      <a href="#x">
        <TruncatedText>A text that is too long</TruncatedText>
      </a>
    );
    expect(container.querySelector(".ui-trunc")).not.toHaveAttribute("tabindex");
  });
});
