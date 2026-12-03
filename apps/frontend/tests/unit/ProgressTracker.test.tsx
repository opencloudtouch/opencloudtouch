/**
 * Tests for ProgressTracker: the adapter between the wizard step list and the library Stepper
 * (ordered list, status as symbol plus hidden text, aria-current on the current step).
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import ProgressTracker, { WizardStep } from "../../src/components/wizard/ProgressTracker";

const steps: WizardStep[] = [
  { id: 1, label: "Prepare USB", status: "pending" },
  { id: 2, label: "Detect Device", description: "Detect the SoundTouch on the network", status: "pending" },
  { id: 3, label: "Backup Config", status: "in-progress" },
  { id: 4, label: "Modify Config", status: "skipped" },
  { id: 5, label: "Verify Setup", status: "completed" },
  { id: 6, label: "Finalize", description: "Write the final configuration", status: "completed" },
  { id: 7, label: "Reboot Device", status: "error" },
  { id: 8, label: "Confirm Redirect", status: "pending" },
];

describe("ProgressTracker", () => {
  it("renders the steps as an ordered list inside a named navigation landmark", () => {
    render(<ProgressTracker steps={steps} currentStep={3} />);

    expect(screen.getByRole("navigation", { name: "Setup progress" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(8);
    expect(screen.getByText("Prepare USB")).toBeInTheDocument();
  });

  it("tells the status of every step as hidden text, not only as a symbol", () => {
    const { container } = render(<ProgressTracker steps={steps} currentStep={3} />);

    const items = container.querySelectorAll(".ui-stepper-item");
    expect(items).toHaveLength(8);
    const hidden = (i: number) => items[i].querySelector(".visually-hidden")?.textContent;
    expect(hidden(0)).toBe(", open");
    expect(hidden(2)).toBe(", current step");
    expect(hidden(3)).toBe(", skipped");
    expect(hidden(4)).toBe(", done");
    expect(hidden(6)).toBe(", error");
  });

  it("selects the checkmark for completed, the cross for error, the dash for skipped and the number otherwise", () => {
    const { container } = render(<ProgressTracker steps={steps} currentStep={3} />);

    const marker = (i: number) =>
      container.querySelectorAll(".ui-stepper-item")[i].querySelector(".ui-stepper-marker");
    expect(marker(0)?.textContent).toBe("1");
    expect(marker(2)?.textContent).toBe("3");
    expect(marker(4)?.querySelector('path[d="M20 6 9 17l-5-5"]')).not.toBeNull();
    expect(marker(6)?.querySelector('path[d="M18 6 6 18"]')).not.toBeNull();
    expect(marker(3)?.querySelector("svg")).not.toBeNull();
    expect(marker(3)?.textContent).toBe("");
  });

  it("marks the step matching currentStep (and an error step) with aria-current", () => {
    const { container } = render(<ProgressTracker steps={steps} currentStep={3} />);

    const items = container.querySelectorAll(".ui-stepper-item");
    expect(items[2]).toHaveAttribute("aria-current", "step");
    expect(items[6]).toHaveAttribute("aria-current", "step");
    expect(items[0]).not.toHaveAttribute("aria-current");
    expect(items[7]).not.toHaveAttribute("aria-current");
  });

  it("shows the compact text for phones and lets the restore flow name its own landmark", () => {
    render(<ProgressTracker steps={steps} currentStep={3} ariaLabel="Restore progress" />);

    expect(screen.getByRole("navigation", { name: "Restore progress" })).toBeInTheDocument();
    expect(screen.getByText("Step 3 of 8 – Backup Config")).toBeInTheDocument();
  });
});
