/**
 * Tests for WizardChoice component — Setup/Restore entry screen
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import WizardChoice from "../../src/components/wizard/WizardChoice";

describe("WizardChoice", () => {
  const defaultProps = {
    onSelectSetup: vi.fn(),
    onSelectRestore: vi.fn(),
  };

  it("renders both choice cards with their descriptions (the title is the page heading of SetupWizard)", () => {
    render(<WizardChoice {...defaultProps} />);
    expect(screen.getByText("Setup Wizard")).toBeInTheDocument();
    expect(screen.getByText("Restore Wizard")).toBeInTheDocument();
    expect(screen.getByText("Configure device for OpenCloudTouch")).toBeInTheDocument();
    expect(screen.getByText("Undo all OCT changes and restore factory state")).toBeInTheDocument();
  });

  it("names every card by its title and describes it by its description", () => {
    render(<WizardChoice {...defaultProps} />);
    const setup = screen.getByRole("button", { name: "Setup Wizard" });
    expect(setup).toHaveAccessibleDescription("Configure device for OpenCloudTouch");
    expect(screen.getByRole("button", { name: "Restore Wizard" })).toHaveAccessibleDescription(
      "Undo all OCT changes and restore factory state"
    );
  });

  it("calls onSelectSetup when setup card is clicked", () => {
    const onSetup = vi.fn();
    render(<WizardChoice onSelectSetup={onSetup} onSelectRestore={vi.fn()} />);
    fireEvent.click(screen.getByText("Setup Wizard"));
    expect(onSetup).toHaveBeenCalledOnce();
  });

  it("calls onSelectRestore when restore card is clicked", () => {
    const onRestore = vi.fn();
    render(<WizardChoice onSelectSetup={vi.fn()} onSelectRestore={onRestore} />);
    fireEvent.click(screen.getByText("Restore Wizard"));
    expect(onRestore).toHaveBeenCalledOnce();
  });
});
