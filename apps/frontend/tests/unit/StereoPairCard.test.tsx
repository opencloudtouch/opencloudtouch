import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import StereoPairCard from "../../src/components/StereoPairCard";
import type { StereoPair } from "../../src/api/stereoPairs";
import { registerZonesBatch2I18n } from "./helpers/zonesBatch2I18n";
import { registerZonesBatch3I18n } from "./helpers/zonesBatch3I18n";

registerZonesBatch2I18n();
registerZonesBatch3I18n();

/** The components carry Cypress-style `data-test` attributes (not `data-testid`). */
const byTest = (name: string): HTMLElement => {
  const element = document.querySelector<HTMLElement>(`[data-test="${name}"]`);
  if (!element) throw new Error(`No element with data-test="${name}"`);
  return element;
};

const pair = (over: Partial<StereoPair> = {}): StereoPair => ({
  id: 7,
  name: "Office",
  status: "active",
  source: "oct",
  members: [
    { device_id: "L1", name: "Office left", role: "LEFT", reachable: true },
    { device_id: "R1", name: "Office right", role: "RIGHT", reachable: true },
  ],
  warnings: [],
  ...over,
});

const handlers = () => ({ onRename: vi.fn(), onDissolve: vi.fn(), onRepair: vi.fn() });

describe("StereoPairCard", () => {
  it("shows both speakers with their side and names no main speaker", () => {
    render(<StereoPairCard pair={pair()} busy={false} {...handlers()} />);

    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("Office left");
    expect(items[0]).toHaveTextContent("Left");
    expect(items[1]).toHaveTextContent("Office right");
    expect(items[1]).toHaveTextContent("Right");
    expect(screen.queryByText(/Main speaker/)).not.toBeInTheDocument();
    expect(byTest("stereo-status")).toHaveTextContent("Active");
  });

  it("dissolves via the action button", () => {
    const h = handlers();
    render(<StereoPairCard pair={pair()} busy={false} {...h} />);

    fireEvent.click(screen.getByRole("button", { name: "Dissolve" }));

    expect(h.onDissolve).toHaveBeenCalledTimes(1);
  });

  it("renames on Enter and cancels on Escape", () => {
    const h = handlers();
    render(<StereoPairCard pair={pair()} busy={false} {...h} />);

    fireEvent.click(screen.getByRole("button", { name: /Office/ }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Living room" } });
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(h.onRename).toHaveBeenCalledWith("Living room");

    fireEvent.click(screen.getByRole("button", { name: /Office/ }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Other" } });
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
    expect(h.onRename).toHaveBeenCalledTimes(1);
  });

  it("uses the shared rename pattern: named button, hint, focus back to the button", () => {
    const h = handlers();
    render(<StereoPairCard pair={pair()} busy={false} {...h} />);

    fireEvent.click(screen.getByRole("button", { name: "Rename Office" }));
    const input = screen.getByRole("textbox", { name: "Stereo pair name" });
    expect(input).toHaveAccessibleDescription("Enter saves, Esc cancels.");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Rename Office" }));

    fireEvent.click(screen.getByRole("button", { name: "Rename Office" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "  " } });
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(h.onRename).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Rename Office" }));
  });

  it("keeps the rename button focusable while the pair is busy", () => {
    render(<StereoPairCard pair={pair()} busy {...handlers()} />);

    const rename = screen.getByRole("button", { name: "Rename Office" });
    expect(rename).not.toBeDisabled();
    expect(rename).toHaveAttribute("aria-disabled", "true");
  });

  it("disables dissolve with a visible reason when a member is offline", () => {
    const members = pair().members.map((m) =>
      m.role === "RIGHT" ? { ...m, reachable: false } : m
    );
    render(<StereoPairCard pair={pair({ members })} busy={false} {...handlers()} />);

    const button = screen.getByRole("button", { name: "Dissolve" });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(/Office right is offline/);
  });

  it("offers only repair on a degraded pair and blocks renaming", () => {
    const h = handlers();
    render(<StereoPairCard pair={pair({ status: "degraded" })} busy={false} {...h} />);

    expect(screen.getByText("Only one speaker is paired")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Dissolve" })).not.toBeInTheDocument();
    const rename = screen.getByRole("button", { name: "Rename Office" });
    expect(rename).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(rename);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    const repair = screen.getByRole("button", { name: "Repair" });
    expect(repair).not.toHaveClass("btn-primary");
    fireEvent.click(repair);
    expect(h.onRepair).toHaveBeenCalledTimes(1);
  });

  it("shows a degraded pair as a static warning without announcing it on load (ZONE-05)", () => {
    const { rerender } = render(
      <StereoPairCard pair={pair({ status: "degraded" })} busy={false} {...handlers()} />
    );

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(byTest("stereo-degraded-status")).toBeEmptyDOMElement();

    // a refresh with the same state announces nothing either
    rerender(<StereoPairCard pair={pair({ status: "degraded" })} busy={false} {...handlers()} />);
    expect(byTest("stereo-degraded-status")).toBeEmptyDOMElement();
  });

  it("announces a pair once when it newly becomes degraded (ZONE-05)", () => {
    const { rerender } = render(<StereoPairCard pair={pair()} busy={false} {...handlers()} />);

    const status = byTest("stereo-degraded-status");
    expect(status.tagName).toBe("OUTPUT"); // implicit role="status"
    expect(status).toBeEmptyDOMElement();

    rerender(<StereoPairCard pair={pair({ status: "degraded" })} busy={false} {...handlers()} />);
    expect(byTest("stereo-degraded-status")).toBe(status);
    expect(status).toHaveTextContent("Office: only one speaker is paired");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    rerender(<StereoPairCard pair={pair()} busy={false} {...handlers()} />);
    expect(status).toBeEmptyDOMElement();
  });

  it("keeps the busy repair button focusable and ignores clicks while it runs", () => {
    const h = handlers();
    render(<StereoPairCard pair={pair({ status: "degraded" })} busy {...h} />);

    const repair = screen.getByRole("button", { name: /Repairing/ });
    expect(repair).not.toBeDisabled();
    expect(repair).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(repair);
    expect(h.onRepair).not.toHaveBeenCalled();
  });

  it("shows progress and a way back to the dialog while creating", () => {
    const onShowProgress = vi.fn();
    render(
      <StereoPairCard
        pair={pair({ id: -1, status: "creating" })}
        busy={false}
        progress={{ done: 2, total: 4 }}
        onShowProgress={onShowProgress}
        {...handlers()}
      />
    );

    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "2");
    expect(screen.queryByRole("button", { name: "Dissolve" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show progress" }));
    expect(onShowProgress).toHaveBeenCalledTimes(1);
  });

  it("marks pairs that were created outside OCT", () => {
    render(<StereoPairCard pair={pair({ source: "device" })} busy={false} {...handlers()} />);

    expect(screen.getByText("Imported")).toBeInTheDocument();
  });
});
