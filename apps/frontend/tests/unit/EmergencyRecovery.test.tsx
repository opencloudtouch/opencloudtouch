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
    expect(screen.getByRole("list", { name: "Steps" })).toHaveClass("em-steps");
    expect(steps).toHaveLength(5);
    expect(screen.getByRole("link", { name: "Open Diagnostics" })).toHaveAttribute(
      "href",
      "/diagnostics"
    );
  });

  it("says first, in an info notice, that OCT runs nothing here", () => {
    renderPage();
    const notice = screen.getByTestId("em-not-oct");
    expect(notice).toHaveAttribute("role", "note");
    expect(notice).not.toHaveClass("wz-status--warning");
    expect(notice.querySelector("svg")).not.toBeNull();
    expect(notice).toHaveTextContent("OCT does not run this procedure and ships no firmware.");
    // directly after the intro, before every section
    expect(notice.nextElementSibling).toBe(
      screen.getByRole("region", { name: "When this applies" })
    );
  });

  it("shows the two variants as two cards, the destructive one marked", () => {
    renderPage();
    const [keep, erase] = screen.getAllByTestId("em-variant");
    expect(keep).toHaveTextContent("Keep data: Volume minus + Preset 4");
    expect(erase).toHaveTextContent("Erase everything: Volume minus + Preset 1");
    expect(erase).toHaveClass("em-variant--danger");
    expect(keep).not.toHaveClass("em-variant--danger");
    expect(erase?.querySelector("svg")).not.toBeNull();
  });

  it("puts the risks in a warning notice after the steps", () => {
    renderPage();
    const risks = screen.getByTestId("em-risk");
    expect(risks).toHaveAttribute("role", "note");
    expect(risks).toHaveClass("wz-status--warning");
    expect(risks).toHaveTextContent("Risks");
    expect(risks).toHaveTextContent("Do not unplug the speaker while its lights change.");
    expect(
      screen.getByTestId("em-steps").compareDocumentPosition(risks) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("offers the check in OCT as the single action", () => {
    renderPage();
    expect(screen.getByRole("link", { name: "Open Diagnostics" })).toHaveClass("btn-primary");
  });

  it("leads back to Diagnostics (UA-195)", () => {
    renderPage();
    const back = screen.getByRole("link", { name: "Diagnostics" });
    expect(back).toHaveAttribute("href", "/diagnostics");
    expect(back.nextElementSibling).toBe(screen.getByRole("heading", { level: 1 }));
    for (const link of [back, screen.getByRole("link", { name: "Backups on the OCT server" })])
      expect(link).toHaveClass("ui-link");
  });

  it("never contacts the backend or a speaker", () => {
    renderPage();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});
