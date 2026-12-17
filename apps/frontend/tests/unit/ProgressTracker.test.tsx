/** Tests for ProgressTracker: one segment per step, filled up to the current one, announced as "Step n of N". */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import ProgressTracker, { WizardStep } from "../../src/components/wizard/ProgressTracker";

const steps: WizardStep[] = [1, 2, 3, 4, 5].map((id) => ({
  id,
  label: `Step ${id}`,
  status: "pending",
}));

describe("ProgressTracker", () => {
  it("announces the current step with its count", () => {
    render(<ProgressTracker steps={steps} currentStep={4} />);
    expect(screen.getByRole("list", { name: /4.*5/ })).toBeInTheDocument();
  });

  it("fills the segments up to the current step and marks only that one as current", () => {
    const { container } = render(<ProgressTracker steps={steps} currentStep={3} />);
    const segments = [...container.querySelectorAll(".progress-segment")];
    expect(segments).toHaveLength(5);
    expect(segments.map((s) => s.classList.contains("done"))).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
    expect(segments.map((s) => s.getAttribute("aria-current"))).toEqual([
      null,
      null,
      "step",
      null,
      null,
    ]);
  });
});
