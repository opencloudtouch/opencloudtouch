/** WizardStep: while an action runs, Back is locked and the reason stands beside it. */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import WizardStep from "../../src/components/wizard/WizardStep";

vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => (
      <div {...props}>{children}</div>
    ),
  },
}));

describe("WizardStep", () => {
  it("names why Back is locked and links the reason to the button", () => {
    render(
      <WizardStep title="Backup" onPrevious={vi.fn()} isPreviousDisabled>
        <p>content</p>
      </WizardStep>
    );
    const back = screen.getByRole("button", { name: "Back" });
    expect(back).toBeDisabled();
    expect(back).toHaveAccessibleDescription("Back is possible as soon as this step is finished.");
  });

  it("uses the reason of the step when it gives one", () => {
    render(
      <WizardStep
        title="Restart"
        onPrevious={vi.fn()}
        isPreviousDisabled
        previousDisabledReason="Not now"
      >
        <p>content</p>
      </WizardStep>
    );
    expect(screen.getByRole("button", { name: "Back" })).toHaveAccessibleDescription("Not now");
  });

  it("shows no lock hint while Back is free", () => {
    render(
      <WizardStep title="Backup" onPrevious={vi.fn()}>
        <p>content</p>
      </WizardStep>
    );
    expect(screen.getByRole("button", { name: "Back" })).toBeEnabled();
    expect(screen.queryByText(/as soon as this step is finished/)).toBeNull();
  });
});
