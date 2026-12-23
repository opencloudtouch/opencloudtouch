/**
 * Accessibility regressions: document language, landmark labels, wizard focus management,
 * tracker semantics and text alternatives for status icons.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import React from "react";
import { i18next } from "../../src/i18n";
import Navigation from "../../src/components/Navigation";

const mockRestore = vi.fn();
let mockRestoreData: unknown = null;

vi.mock("../../src/hooks/useRestore", () => ({
  useExecuteRestore: () => ({
    mutate: mockRestore,
    data: mockRestoreData,
    isPending: false,
    error: null,
  }),
}));

// RestoreExecution listens for the speaker's restart (plan W7)
vi.mock("../../src/contexts/DeviceEventContext", () => ({
  useDeviceEventContext: () => ({ subscribe: () => () => undefined }),
}));

vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => (
      <div {...props}>{children}</div>
    ),
  },
  AnimatePresence: ({ children }: React.PropsWithChildren) => children,
}));

afterEach(async () => {
  await i18next.changeLanguage("en");
});

describe("document language", () => {
  it("keeps <html lang> in sync with the UI language", async () => {
    await i18next.changeLanguage("de");
    expect(document.documentElement.lang).toBe("de");
    await i18next.changeLanguage("ja");
    expect(document.documentElement.lang).toBe("ja");
  });
});

describe("Navigation", () => {
  it("is a labelled navigation landmark and hides the decorative icons from screen readers", async () => {
    await i18next.changeLanguage("de");
    const { container } = render(
      <MemoryRouter>
        <Navigation />
      </MemoryRouter>
    );
    expect(screen.getByRole("navigation", { name: "Hauptnavigation" })).toBeInTheDocument();
    const icons = container.querySelectorAll(".nav-icon");
    expect(icons.length).toBeGreaterThan(0);
    icons.forEach((icon) => expect(icon).toHaveAttribute("aria-hidden", "true"));
  });
});

describe("WizardStep focus management", () => {
  it("moves focus to the step title when a step appears", async () => {
    const { default: WizardStep } = await import("../../src/components/wizard/WizardStep");
    render(
      <WizardStep title="USB-Stick vorbereiten">
        <p>content</p>
      </WizardStep>
    );
    const title = screen.getByRole("heading", { name: "USB-Stick vorbereiten" });
    expect(title).toHaveAttribute("tabindex", "-1");
    expect(document.activeElement).toBe(title);
  });
});

describe("RestoreExecution status icons", () => {
  beforeEach(() => {
    mockRestore.mockClear();
  });

  it("gives every status icon a translated text alternative", async () => {
    await i18next.changeLanguage("de");
    mockRestoreData = {
      success: false,
      restore_type: "clean",
      pre_restore_snapshot: null,
      snapshot_skipped: false,
      device_rebooted: false,
      total_duration_seconds: 3,
      steps: [
        { name: "config", status: "completed", message: "ok", error: null, duration_seconds: 1 },
        { name: "hosts", status: "skipped", message: "clean", error: null, duration_seconds: 0 },
        { name: "ntp", status: "failed", message: "boom", error: "boom", duration_seconds: 1 },
      ],
    };
    const { default: RestoreExecution } =
      await import("../../src/components/wizard/RestoreExecution");
    const { container } = render(
      <RestoreExecution
        deviceIp="1.2.3.4"
        deviceId="X"
        restoreType="clean"
        backupSet={null}
        onComplete={vi.fn()}
        onPrevious={vi.fn()}
      />
    );
    const labels = Array.from(container.querySelectorAll(".restore-execution__icon")).map((el) => {
      expect(el).toHaveAttribute("role", "img");
      return el.getAttribute("aria-label");
    });
    expect(labels).toEqual(["Abgeschlossen", "Übersprungen", "Fehlgeschlagen"]);
  });
});
