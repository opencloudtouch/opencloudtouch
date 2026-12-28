/** WizardStep: the frame every wizard step has. */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import WizardStep, { type WizardStepProps } from "../../src/components/wizard/WizardStep";

const step = (props: Partial<WizardStepProps> = {}) => (
  <main id="main-content">
    <WizardStep title="Backup" {...props}>
      <p>content</p>
    </WizardStep>
  </main>
);

describe("WizardStep", () => {
  it("names why Back is locked and links the reason to the button", () => {
    render(step({ onPrevious: vi.fn(), busy: true }));
    const back = screen.getByRole("button", { name: "Back" });
    expect(back).toHaveAttribute("aria-disabled", "true");
    expect(back).toHaveAccessibleDescription("Back is possible as soon as this step is finished.");
  });

  it("uses the reason of the step when it gives one", () => {
    render(step({ onPrevious: vi.fn(), busy: true, previousDisabledReason: "Not now" }));
    expect(screen.getByRole("button", { name: "Back" })).toHaveAccessibleDescription("Not now");
  });

  it("shows no lock hint while Back is free", () => {
    render(step({ onPrevious: vi.fn() }));
    expect(screen.getByRole("button", { name: "Back" })).not.toHaveAttribute("aria-disabled");
    expect(screen.queryByText(/as soon as this step is finished/)).toBeNull();
  });

  it("keeps the focus on a button that is locked while an action runs, and sends nothing (UA-009)", () => {
    const actions = { onPrevious: vi.fn(), onSkip: vi.fn(), onNext: vi.fn() };
    const { rerender } = render(step(actions));
    for (const [name, action] of [
      ["Back", actions.onPrevious],
      ["Skip", actions.onSkip],
      ["Next", actions.onNext],
    ] as const) {
      const control = screen.getByRole("button", { name });
      control.focus();
      rerender(step({ ...actions, busy: true }));
      expect(control).toHaveFocus();
      fireEvent.click(control);
      expect(action).not.toHaveBeenCalled();
      rerender(step(actions));
      expect(control).toHaveFocus();
    }
  });

  it("shows the progress of Next in the button itself", () => {
    const onNext = vi.fn();
    render(step({ onNext, nextBusyLabel: "Saving …" }));
    const next = screen.getByRole("button", { name: "Saving …" });
    expect(next).toHaveAttribute("aria-busy", "true");
    expect(next.querySelectorAll(".spinner-small")).toHaveLength(1);
    fireEvent.click(next);
    expect(onNext).not.toHaveBeenCalled();
  });

  it("the constant warning is no alert but describes the title (UA-090)", () => {
    render(step({ warning: "The drive is erased." }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("heading", { name: "Backup" })).toHaveAccessibleDescription(
      "The drive is erased."
    );
  });

  it("starts at the top with the focus on its title (UA-091)", () => {
    const main = document.body.appendChild(document.createElement("main"));
    main.id = "main-content";
    main.scrollTop = 900;
    render(<WizardStep title="Restart">content</WizardStep>, {
      container: main.appendChild(document.createElement("div")),
    });
    expect(main.scrollTop).toBe(0);
    expect(screen.getByRole("heading", { name: "Restart" })).toHaveFocus();
    main.remove();
  });

  it("reads the result of the action from a region that was there before (UA-028)", () => {
    const { rerender } = render(step());
    const region = screen.getByTestId("wizard-step-status");
    expect(region).toBeEmptyDOMElement();
    rerender(step({ status: "Backup created" }));
    expect(screen.getByTestId("wizard-step-status")).toBe(region);
    expect(region).toHaveTextContent("Backup created");
  });

  it("Next is the second choice while the action of the step is open (UA-094)", () => {
    const { rerender } = render(step({ onNext: vi.fn(), actionPending: true }));
    expect(screen.getByRole("button", { name: "Next" })).toHaveClass("btn-secondary");
    rerender(step({ onNext: vi.fn() }));
    expect(screen.getByRole("button", { name: "Next" })).toHaveClass("btn-primary");
  });
});
