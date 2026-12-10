/**
 * EmergencyRecovery (Milestone 4, task 18): the USB emergency update as a guide only.
 * OCT never runs it, ships no firmware and never contacts a speaker from this page.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import "@testing-library/jest-dom";
import EmergencyRecovery from "../../src/pages/EmergencyRecovery";

describe("EmergencyRecovery", () => {
  const fetchSpy = vi.fn();
  beforeEach(() => {
    fetchSpy.mockReset();
    vi.stubGlobal("fetch", fetchSpy);
  });

  function renderPage() {
    return render(
      <MemoryRouter>
        <EmergencyRecovery />
      </MemoryRouter>
    );
  }

  it("explains both key variants and what keeping the data cannot fix", () => {
    renderPage();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Emergency recovery");
    expect(screen.getByText(/Volume minus \+ Preset 4/)).toBeInTheDocument();
    expect(screen.getByText(/Volume minus \+ Preset 1/)).toBeInTheDocument();
    expect(screen.getByText(/does not help when a faulty OCT configuration/)).toBeInTheDocument();
  });

  it("is honest about applicability, firmware and authenticity", () => {
    renderPage();
    expect(screen.getByText(/Tried on: SoundTouch 10/)).toBeInTheDocument();
    expect(screen.getByText(/Other models: not checked/)).toBeInTheDocument();
    expect(
      screen.getByText(/OCT does not run this procedure and ships no firmware/)
    ).toBeInTheDocument();
    expect(screen.getByText(/checks only checksums, no signature/)).toBeInTheDocument();
  });

  it("lists the steps in order and ends with the read-only check in OCT", () => {
    renderPage();
    const steps = within(screen.getByRole("list", { name: "Steps" })).getAllByRole("listitem");
    expect(steps).toHaveLength(5);
    expect(screen.getByRole("link", { name: /Diagnostics/ })).toHaveAttribute(
      "href",
      "/diagnostics"
    );
  });

  it("never contacts the backend or a speaker", () => {
    renderPage();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});
