import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import TransportKeys from "../../src/components/TransportKeys";

const base = {
  playing: false,
  showSkip: true,
  noControl: false,
  disabled: false,
  busyKey: null,
  onKey: vi.fn(),
};

describe("TransportKeys", () => {
  it("shows previous, play and next for sources with tracks", () => {
    const onKey = vi.fn();
    render(<TransportKeys {...base} onKey={onKey} />);

    expect(screen.getByRole("group", { name: "Playback" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Previous track" }));
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    fireEvent.click(screen.getByRole("button", { name: "Next track" }));
    expect(onKey.mock.calls.map((c) => c[0])).toEqual(["PREV_TRACK", "PLAY_PAUSE", "NEXT_TRACK"]);
  });

  it("keeps the established test hooks of the keys", () => {
    render(<TransportKeys {...base} />);
    expect(document.querySelector('[data-test="dv-keys"]')).toBeInTheDocument();
    for (const key of ["PREV_TRACK", "PLAY_PAUSE", "NEXT_TRACK"]) {
      expect(document.querySelector(`[data-test="dv-${key}"]`)).toBeInTheDocument();
    }
  });

  it("shows only play/pause for radio and offers pause while playing", () => {
    render(<TransportKeys {...base} showSkip={false} playing />);

    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Previous track" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next track" })).not.toBeInTheDocument();
  });

  it("shows a note instead of keys for AUX", () => {
    render(<TransportKeys {...base} noControl />);

    expect(
      screen.getByText("Playback is controlled on the connected device.")
    ).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("locks all keys (announced as disabled, no click) and marks the busy key", () => {
    const onKey = vi.fn();
    const { rerender } = render(<TransportKeys {...base} onKey={onKey} disabled />);
    for (const button of screen.getAllByRole("button")) {
      expect(button).toHaveAttribute("aria-disabled", "true");
      fireEvent.click(button);
    }
    expect(onKey).not.toHaveBeenCalled();

    rerender(<TransportKeys {...base} onKey={onKey} busyKey="NEXT_TRACK" />);
    expect(screen.getByRole("button", { name: "Next track" })).toHaveAttribute(
      "aria-busy",
      "true"
    );
    // another key cannot start while one runs
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(onKey).not.toHaveBeenCalled();
  });
});
