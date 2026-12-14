/**
 * Tests for WizardStep: the static step warning is a plain callout (WIZ-09).
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import React from "react";

vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => (
      <div {...props}>{children}</div>
    ),
  },
  AnimatePresence: ({ children }: React.PropsWithChildren) => children,
}));

import WizardStep from "../../src/components/wizard/WizardStep";

describe("WizardStep", () => {
  it("renders the static warning as visible text without role=alert", () => {
    render(
      <WizardStep stepNumber={1} title="Title" warning="Data on the stick will be erased">
        <p>content</p>
      </WizardStep>
    );

    expect(screen.getByText("Data on the stick will be erased")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("moves focus to the step title on mount", () => {
    render(
      <WizardStep stepNumber={1} title="Title">
        <p>content</p>
      </WizardStep>
    );

    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Title" }));
  });
});
