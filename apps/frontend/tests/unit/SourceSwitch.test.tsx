import { describe, it, expect, vi } from "vitest";
import type { ComponentProps } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import SourceSwitch from "../../src/components/SourceSwitch";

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

const radio = (name: string) => screen.getByRole("radio", { name });

describe("SourceSwitch", () => {
  it("is a radio group of three options and checks the current source", () => {
    setup({ current: "bluetooth" });

    expect(screen.getByRole("radiogroup", { name: "Choose source" })).toBeInTheDocument();
    expect(radio("Presets")).toHaveAttribute("aria-checked", "false");
    expect(radio("Bluetooth")).toHaveAttribute("aria-checked", "true");
    expect(radio("AUX")).toHaveAttribute("aria-checked", "false");
  });

  it("selects another source, but not the one that is already checked", () => {
    const onSelect = setup({ current: "presets" });

    fireEvent.click(radio("Presets"));
    expect(onSelect).not.toHaveBeenCalled();

    fireEvent.click(radio("AUX"));
    expect(onSelect).toHaveBeenCalledWith("aux");
  });

  it("keeps the test ids of the options", () => {
    setup();
    expect(screen.getByTestId("source-presets")).toBe(radio("Presets"));
    expect(screen.getByTestId("source-bluetooth")).toBe(radio("Bluetooth"));
    expect(screen.getByTestId("source-aux")).toBe(radio("AUX"));
  });

  it("checks nothing when the device plays a source that cannot be chosen here", () => {
    setup({ current: null });

    for (const name of ["Presets", "Bluetooth", "AUX"]) {
      expect(radio(name)).toHaveAttribute("aria-checked", "false");
    }
  });

  it("marks the target busy during a switch, says so in the status line and ignores clicks", () => {
    const onSelect = setup({ current: "presets", switching: "aux" });

    expect(radio("AUX")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("status")).toHaveTextContent("Switching to AUX…");
    fireEvent.click(radio("AUX"));
    fireEvent.click(radio("Bluetooth"));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("marks a failed source and keeps it selectable for a retry", () => {
    const onSelect = setup({ current: "presets", failed: "bluetooth" });

    expect(radio("Bluetooth")).toHaveAttribute("data-state", "failed");
    expect(screen.getByRole("status")).toHaveTextContent("Bluetooth, not reachable. Try again");
    fireEvent.click(radio("Bluetooth"));
    expect(onSelect).toHaveBeenCalledWith("bluetooth");
  });

  it("is one tab stop (the checked option); arrow keys only move the focus", () => {
    const onSelect = setup({ current: "bluetooth" });

    const presets = radio("Presets");
    const bluetooth = radio("Bluetooth");
    const aux = radio("AUX");
    expect(bluetooth).toHaveAttribute("tabindex", "0");
    expect(presets).toHaveAttribute("tabindex", "-1");
    expect(aux).toHaveAttribute("tabindex", "-1");

    bluetooth.focus();
    fireEvent.keyDown(bluetooth, { key: "ArrowRight" });
    expect(aux).toHaveFocus();
    fireEvent.keyDown(aux, { key: "ArrowRight" });
    expect(presets).toHaveFocus();
    fireEvent.keyDown(presets, { key: "End" });
    expect(aux).toHaveFocus();
    // an expensive change: moving the focus does not switch
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("makes Presets the tab stop when the source cannot be chosen here", () => {
    setup({ current: null });
    expect(radio("Presets")).toHaveAttribute("tabindex", "0");
  });

  it("locks the options and explains why when a locked option has focus", () => {
    const onSelect = setup({ disabled: true, reason: "The source is set by master Kitchen." });

    const aux = radio("AUX");
    expect(aux).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(aux);
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("The source is set by master Kitchen.");
  });
});
