/** ProgressTracker: one segment per step, filled up to the current one, read as one progress bar. */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import ProgressTracker, { WizardStep } from "../../src/components/wizard/ProgressTracker";

const steps: WizardStep[] = ["USB", "Restart", "Backup", "Connection", "Done"].map(
  (label, index) => ({ id: index + 1, label, status: "pending" })
);

describe("ProgressTracker", () => {
  it("is one progress bar that names the current step, without empty list items (UA-179)", () => {
    render(<ProgressTracker name="Setup wizard" steps={steps} currentStep={4} />);
    const bar = screen.getByRole("progressbar", { name: "Setup wizard" });
    expect(bar).toHaveAttribute("aria-valuemin", "1");
    expect(bar).toHaveAttribute("aria-valuenow", "4");
    expect(bar).toHaveAttribute("aria-valuemax", "5");
    expect(bar).toHaveAttribute("aria-valuetext", "Step 4 of 5: Connection");
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });

  it("fills the segments up to the current step", () => {
    const { container } = render(<ProgressTracker name="Setup" steps={steps} currentStep={3} />);
    const segments = [...container.querySelectorAll(".progress-segment")];
    expect(segments.map((s) => s.classList.contains("done"))).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
  });
});
