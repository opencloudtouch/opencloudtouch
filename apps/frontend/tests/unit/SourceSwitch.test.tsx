import { describe, it, expect, vi } from "vitest";
import type { ComponentProps } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import SourceSwitch, { sourcesFromCapabilities } from "../../src/components/SourceSwitch";
import type { DeviceCapabilities } from "../../src/api/devices";

/** Only the fields sourcesFromCapabilities reads. */
const caps = (fields: Partial<DeviceCapabilities>) => fields as DeviceCapabilities;

const setup = (props: Partial<ComponentProps<typeof SourceSwitch>> = {}) => {
  const onSelect = vi.fn();
  render(
    <SourceSwitch
      current="presets"
      switching={null}
      disabled={false}
      onSelect={onSelect}
      {...props}
    />
  );
  return onSelect;
};

describe("SourceSwitch", () => {
  it("is a group of three buttons and presses the current source", () => {
    setup({ current: "bluetooth" });

    expect(screen.getByRole("group", { name: "Choose source" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Presets" })).toHaveAttribute(
      "aria-pressed",
      "false"
    );
    expect(screen.getByRole("button", { name: "Bluetooth" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(screen.getByRole("button", { name: "AUX" })).toHaveAttribute("aria-pressed", "false");
  });

  it("selects another source, but not the one that is already pressed", () => {
    const onSelect = setup({ current: "presets" });

    fireEvent.click(screen.getByRole("button", { name: "Presets" }));
    expect(onSelect).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "AUX" }));
    expect(onSelect).toHaveBeenCalledWith("aux");
  });

  it("presses nothing when the device plays a source that cannot be chosen here", () => {
    setup({ current: null });

    for (const name of ["Presets", "Bluetooth", "AUX"]) {
      expect(screen.getByRole("button", { name })).toHaveAttribute("aria-pressed", "false");
    }
  });

  it("marks the target busy during a switch and ignores clicks", () => {
    const onSelect = setup({ current: "presets", switching: "aux", disabled: true });

    const aux = screen.getByRole("button", { name: "AUX" });
    expect(aux).toHaveAttribute("aria-busy", "true");
    expect(aux).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(aux);
    fireEvent.click(screen.getByRole("button", { name: "Bluetooth" }));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("is one tab stop (the pressed button) and moves with the arrow keys", () => {
    setup({ current: "bluetooth" });

    const presets = screen.getByRole("button", { name: "Presets" });
    const bluetooth = screen.getByRole("button", { name: "Bluetooth" });
    const aux = screen.getByRole("button", { name: "AUX" });
    expect(bluetooth).toHaveAttribute("tabindex", "0");
    expect(presets).toHaveAttribute("tabindex", "-1");
    expect(aux).toHaveAttribute("tabindex", "-1");

    bluetooth.focus();
    fireEvent.keyDown(bluetooth, { key: "ArrowRight" });
    expect(aux).toHaveFocus();
    fireEvent.keyDown(aux, { key: "ArrowRight" });
    expect(presets).toHaveFocus();
    fireEvent.keyDown(presets, { key: "ArrowLeft" });
    expect(aux).toHaveFocus();
    fireEvent.keyDown(aux, { key: "Home" });
    expect(presets).toHaveFocus();
    fireEvent.keyDown(presets, { key: "End" });
    expect(aux).toHaveFocus();
  });

  it("makes Presets the tab stop when the source cannot be chosen here", () => {
    setup({ current: null });
    expect(screen.getByRole("button", { name: "Presets" })).toHaveAttribute("tabindex", "0");
  });

  it("points to the explanation why it is disabled", () => {
    setup({ disabled: true, describedBy: "why" });
    expect(screen.getByRole("button", { name: "AUX" })).toHaveAttribute("aria-describedby", "why");
  });
});

// Fleet captures: the ST300 lists no AUX and the Portable no BLUETOOTH in /sources. A key the
// device cannot play must not look like a working control. Unknown keeps every key.
describe("SourceSwitch shows only sources the device has", () => {
  it("hides a source the device does not list", () => {
    setup({ available: ["presets", "bluetooth"] });

    expect(screen.queryByRole("button", { name: "AUX" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Bluetooth" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Presets" })).toBeInTheDocument();
  });

  it("shows every source while the device's sources are unknown", () => {
    setup({ available: null });

    expect(screen.getAllByRole("button")).toHaveLength(3);
  });

  it("keeps the source the device plays now visible", () => {
    setup({ current: "aux", available: ["presets"] });

    expect(screen.getByRole("button", { name: "AUX" })).toHaveAttribute("aria-pressed", "true");
  });

  it("moves the keyboard focus over the visible keys only", () => {
    setup({ available: ["presets", "bluetooth"] });

    fireEvent.keyDown(screen.getByRole("button", { name: "Presets" }), { key: "End" });
    expect(screen.getByRole("button", { name: "Bluetooth" })).toHaveFocus();
  });
});

describe("sourcesFromCapabilities", () => {
  it("maps the listed sources, whatever their status", () => {
    expect(
      sourcesFromCapabilities(caps({ listed_sources: ["AUX", "SPOTIFY", "BLUETOOTH"] }))
    ).toEqual(["presets", "bluetooth", "aux"]);
    expect(sourcesFromCapabilities(caps({ listed_sources: ["PRODUCT", "BLUETOOTH"] }))).toEqual([
      "presets",
      "bluetooth",
    ]);
  });

  it("is unknown when the device's sources were not detected", () => {
    expect(sourcesFromCapabilities(caps({ listed_sources: null }))).toBeNull();
    expect(sourcesFromCapabilities(caps({ sources: ["AUX"] }))).toBeNull();
    expect(sourcesFromCapabilities(undefined)).toBeNull();
  });
});
