/**
 * EmergencyRecovery (Milestone 4, task 18): the USB emergency update as a guide only.
 * OCT never runs it, ships no firmware and never contacts a speaker from this page.
 */
import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import "@testing-library/jest-dom";
import EmergencyRecovery from "../../src/pages/EmergencyRecovery";
import { addRecoveryStrings } from "./helpers/recoveryI18nFixture";

describe("EmergencyRecovery", () => {
  const fetchSpy = vi.fn();
  beforeAll(() => {
    addRecoveryStrings();
  });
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
    expect(
      screen.getByRole("heading", { name: /Keep data: Volume minus \+ Preset 4/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /Erase everything: Volume minus \+ Preset 1/ })
    ).toBeInTheDocument();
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
    expect(screen.getByRole("link", { name: /diagnostics/i })).toHaveAttribute(
      "href",
      "/diagnostics"
    );
  });

  it("never contacts the backend or a speaker", () => {
    renderPage();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("numbers the five steps visibly", () => {
    renderPage();
    const steps = within(screen.getByRole("list", { name: "Steps" })).getAllByRole("listitem");
    expect(steps.map((li) => li.querySelector(".em-step-num")?.textContent)).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
    ]);
  });

  it("emphasises the key combinations in the variants and in the key step", () => {
    renderPage();
    const keepKeys = screen.getByRole("heading", { name: /Keep data/ }).querySelectorAll("kbd");
    expect(Array.from(keepKeys).map((k) => k.textContent)).toEqual(["Volume minus", "Preset 4"]);
    const steps = within(screen.getByRole("list", { name: "Steps" })).getAllByRole("listitem");
    expect(steps[2]?.querySelectorAll("kbd")).toHaveLength(4);
  });
  it("shows the two variants as separate cards and marks erasing as dangerous (REC-15)", () => {
    renderPage();
    const keepCard = screen.getByRole("heading", { name: /Keep data/ }).closest(".em-variant");
    const eraseCard = screen
      .getByRole("heading", { name: /Erase everything/ })
      .closest(".em-variant");
    expect(keepCard).not.toBeNull();
    expect(eraseCard).not.toBeNull();
    expect(keepCard).not.toBe(eraseCard);
    expect(keepCard).not.toHaveClass("em-variant--danger");
    expect(eraseCard).toHaveClass("em-variant--danger");
    expect(eraseCard?.querySelector("svg")).not.toBeNull();
    expect(keepCard?.querySelector("svg")).toBeNull();
  });

  it("shows the risks, including do-not-unplug, as a warning notice after the steps (REC-16)", () => {
    renderPage();
    const notice = screen.getByText(/Do not unplug the speaker/).closest(".wz-status");
    expect(notice).toHaveClass("wz-status--warning");
    expect(notice).toHaveAttribute("role", "note");
    expect(notice?.querySelector(".wz-icon svg")).not.toBeNull();
    const steps = screen.getByRole("list", { name: "Steps" });
    expect(
      steps.compareDocumentPosition(notice as Node) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });
});
