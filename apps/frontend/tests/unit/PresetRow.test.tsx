import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import PresetRow from "../../src/components/PresetRow";
import { PresetList } from "../../src/ui";

const preset = { station_name: "SWR3" };

/** A preset tile is an `li`: it lives in a PresetList. */
const renderRow = (props: Partial<React.ComponentProps<typeof PresetRow>> = {}) =>
  render(
    <PresetList label="Saved Stations" grid>
      <PresetRow
        number={2}
        preset={preset}
        state="idle"
        onToggle={vi.fn()}
        onChange={vi.fn()}
        {...props}
      />
    </PresetList>
  );

describe("PresetRow", () => {
  it("is a toggle with its own change button", () => {
    const onToggle = vi.fn();
    const onChange = vi.fn();
    renderRow({ onToggle, onChange });

    fireEvent.click(screen.getByTestId("preset-play-2"));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Change station for preset 2" }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("keeps the established test ids on the tile, the toggle and the change button", () => {
    renderRow({ number: 3 });
    expect(screen.getByTestId("preset-3").tagName).toBe("LI");
    expect(screen.getByTestId("preset-play-3")).toHaveAccessibleName(/SWR3/);
    expect(screen.getByTestId("preset-change-3")).toHaveAttribute(
      "aria-label",
      "Change station for preset 3"
    );
  });

  it("shows the station name, its initials as logo fallback and the number", () => {
    renderRow();
    const main = screen.getByTestId("preset-play-2");
    expect(main).toHaveTextContent("SWR3");
    expect(main).toHaveTextContent("SW");
    expect(main).toHaveTextContent("2");
  });

  it("is pressed while the preset plays and not pressed when it is paused", () => {
    const { rerender } = renderRow({ number: 1, state: "playing" });
    expect(screen.getByTestId("preset-play-1")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Playing")).toBeInTheDocument();

    rerender(
      <PresetList label="Saved Stations" grid>
        <PresetRow number={1} preset={preset} state="paused" onToggle={vi.fn()} onChange={vi.fn()} />
      </PresetList>
    );
    expect(screen.getByTestId("preset-play-1")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText("Paused")).toBeInTheDocument();
  });

  it.each([
    ["starting", "Starting…"],
    ["failed", "Could not start"],
  ] as const)("shows the %s state as a word, not only as a colour", (state, word) => {
    renderRow({ number: 3, state });
    expect(screen.getByText(word)).toBeInTheDocument();
  });

  it("ignores taps while the preset is starting (busy)", () => {
    const onToggle = vi.fn();
    renderRow({ number: 1, state: "starting", onToggle });

    const main = screen.getByTestId("preset-play-1");
    expect(main).toHaveAttribute("aria-busy", "true");
    fireEvent.click(main);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it("does not show a busy state of its own while the toggle handler runs (the page owns the state)", () => {
    const onToggle = vi.fn(() => new Promise<void>(() => {}));
    renderRow({ number: 1, state: "playing", onToggle });

    fireEvent.click(screen.getByTestId("preset-play-1"));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("preset-play-1")).not.toHaveAttribute("aria-busy");
  });

  it("a disabled row (zone member) cannot be started, but its station can still be changed", () => {
    const onToggle = vi.fn();
    const onChange = vi.fn();
    renderRow({ number: 1, disabled: true, onToggle, onChange });

    const main = screen.getByTestId("preset-play-1");
    const edit = screen.getByRole("button", { name: "Change station for preset 1" });
    expect(main).toHaveAttribute("aria-disabled", "true");
    expect(edit).not.toHaveAttribute("aria-disabled");
    fireEvent.click(main);
    expect(onToggle).not.toHaveBeenCalled();
    fireEvent.click(edit);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("an empty row goes straight to the assignment", () => {
    const onChange = vi.fn();
    renderRow({ number: 4, preset: null, onChange });

    expect(screen.getByTestId("preset-4")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("preset-empty-4"));
    expect(screen.getByTestId("preset-empty-4")).toHaveTextContent("Assign preset 4");
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: /Change station/ })).not.toBeInTheDocument();
  });
});
