import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import TransportKeys from "../../src/components/TransportKeys";

const base = {
  playing: false,
  showModes: true,
  canPrev: true,
  canNext: true,
  noControl: false,
  disabled: false,
  busyKey: null,
  onKey: vi.fn(),
};

describe("TransportKeys", () => {
  it("shows previous, play and next for sources with tracks", () => {
    const onKey = vi.fn();
    render(<TransportKeys {...base} onKey={onKey} />);

    fireEvent.click(screen.getByRole("button", { name: "Previous track" }));
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    fireEvent.click(screen.getByRole("button", { name: "Next track" }));
    expect(onKey.mock.calls.map((c) => c[0])).toEqual(["PREV_TRACK", "PLAY_PAUSE", "NEXT_TRACK"]);
  });

  it("puts shuffle and repeat in their own row below previous, play and next", () => {
    render(<TransportKeys {...base} shuffle="SHUFFLE_OFF" repeat="REPEAT_OFF" />);

    const group = screen.getByRole("group", { name: "Playback" });
    const rows = group.querySelectorAll(":scope > button, :scope > .tp-row");
    expect(
      [...rows].map((r) =>
        r.classList.contains("tp-row")
          ? [...r.querySelectorAll("button")].map((b) => b.getAttribute("data-test"))
          : r.getAttribute("data-test")
      )
    ).toEqual(["dv-PREV_TRACK", "dv-PLAY_PAUSE", "dv-NEXT_TRACK", ["dv-SHUFFLE", "dv-REPEAT"]]);
  });

  it("keeps previous/next visible but disabled for radio and offers pause while playing", () => {
    render(<TransportKeys {...base} showModes={false} canPrev={false} canNext={false} playing />);

    expect(screen.getByRole("button", { name: "Pause" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Previous track" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next track" })).toBeDisabled();
  });

  it("shows a note instead of keys for AUX", () => {
    render(<TransportKeys {...base} noControl />);

    expect(screen.getByText("Playback is controlled on the connected device.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("disables all keys when locked and marks the busy key", () => {
    const { rerender } = render(<TransportKeys {...base} disabled />);
    for (const button of screen.getAllByRole("button")) expect(button).toBeDisabled();

    rerender(<TransportKeys {...base} busyKey="NEXT_TRACK" />);
    expect(screen.getByRole("button", { name: "Next track" })).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "Play" })).toHaveAttribute("aria-disabled", "true");
  });

  it("keeps focus on the pressed key while it runs and ignores further taps", () => {
    const onKey = vi.fn();
    const { rerender } = render(
      <TransportKeys {...base} onKey={onKey} shuffle="SHUFFLE_OFF" repeat="REPEAT_OFF" />
    );
    const play = screen.getByRole("button", { name: "Play" });
    play.focus();
    fireEvent.click(play);
    expect(onKey).toHaveBeenCalledTimes(1);

    rerender(
      <TransportKeys
        {...base}
        onKey={onKey}
        shuffle="SHUFFLE_OFF"
        repeat="REPEAT_OFF"
        busyKey="PLAY_PAUSE"
      />
    );
    expect(play).not.toBeDisabled();
    expect(play).toHaveAttribute("aria-disabled", "true");
    expect(play).toHaveAttribute("aria-busy", "true");
    expect(document.activeElement).toBe(play);
    for (const button of screen.getAllByRole("button")) {
      expect(button).not.toBeDisabled();
      fireEvent.click(button);
    }
    expect(onKey).toHaveBeenCalledTimes(1);

    rerender(
      <TransportKeys {...base} onKey={onKey} shuffle="SHUFFLE_OFF" repeat="REPEAT_OFF" playing />
    );
    expect(document.activeElement).toHaveAccessibleName("Pause");
    expect(document.activeElement).not.toHaveAttribute("aria-disabled");
  });

  it("enables previous and next each only when the speaker allows it", () => {
    const { rerender } = render(<TransportKeys {...base} canPrev={false} />);
    expect(screen.getByRole("button", { name: "Previous track" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next track" })).toBeEnabled();

    rerender(<TransportKeys {...base} canNext={false} />);
    expect(screen.getByRole("button", { name: "Previous track" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Next track" })).toBeDisabled();
  });

  it("disables play when there is nothing to start", () => {
    render(<TransportKeys {...base} canPlay={false} />);
    expect(screen.getByRole("button", { name: "Play" })).toBeDisabled();
  });

  it("explains a disabled play and links the hint to the key", () => {
    const hint = "Nothing played recently. Start a preset, then Play continues here.";
    const { rerender } = render(<TransportKeys {...base} canPlay={false} />);
    expect(screen.getByRole("button", { name: "Play" })).toHaveAccessibleDescription(hint);

    rerender(<TransportKeys {...base} />);
    expect(screen.queryByText(hint)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Play" })).not.toHaveAttribute("aria-describedby");
  });
  it("controls stay visible but disabled without settings", () => {
    const onKey = vi.fn();
    render(<TransportKeys {...base} onKey={onKey} shuffle={null} repeat={null} />);
    const shuffle = screen.getByRole("button", { name: "Shuffle" });
    const repeat = screen.getByRole("button", { name: /^Repeat/ });
    expect(shuffle).toBeDisabled();
    expect(shuffle).toHaveAttribute("aria-pressed", "false");
    expect(repeat).toBeDisabled();
    fireEvent.click(shuffle);
    fireEvent.click(repeat);
    expect(onKey).not.toHaveBeenCalled();
  });

  it("radio shows all keys but disables skip, shuffle and repeat", () => {
    render(
      <TransportKeys
        {...base}
        showModes={false}
        canPrev={false}
        canNext={false}
        shuffle="SHUFFLE_ON"
        repeat="REPEAT_ALL"
      />
    );
    expect(screen.getByRole("button", { name: "Shuffle" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Repeat: all" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next track" })).toBeDisabled();
  });

  it("buttons have accessible names and aria-pressed", () => {
    const onKey = vi.fn();
    const { rerender } = render(
      <TransportKeys {...base} onKey={onKey} shuffle="SHUFFLE_OFF" repeat="REPEAT_OFF" />
    );
    expect(screen.getByRole("button", { name: "Shuffle" })).toHaveAttribute(
      "aria-pressed",
      "false"
    );
    expect(screen.getByRole("button", { name: "Repeat: off" })).toBeInTheDocument();

    rerender(<TransportKeys {...base} onKey={onKey} shuffle="SHUFFLE_ON" repeat="REPEAT_ONE" />);
    expect(screen.getByRole("button", { name: "Shuffle" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Shuffle" }));
    fireEvent.click(screen.getByRole("button", { name: "Repeat: one" }));
    expect(onKey.mock.calls.map((c) => c[0])).toEqual(["SHUFFLE", "REPEAT"]);
  });

  it("enables only the setting the speaker reports and locks it while a key runs", () => {
    const onKey = vi.fn();
    render(<TransportKeys {...base} onKey={onKey} repeat="REPEAT_ALL" busyKey="REPEAT" />);
    expect(screen.getByRole("button", { name: "Shuffle" })).toBeDisabled();
    const repeat = screen.getByRole("button", { name: "Repeat: all" });
    expect(repeat).toHaveAttribute("aria-disabled", "true");
    expect(repeat).toHaveAttribute("aria-busy", "true");
    fireEvent.click(repeat);
    expect(onKey).not.toHaveBeenCalled();
  });
});
