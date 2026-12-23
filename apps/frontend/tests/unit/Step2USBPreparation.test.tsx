/**
 * Tests for Step2USBPreparation wizard component
 *
 * BUG-17 Regression: USB connector type for SoundTouch 10 was shown as "USB-A"
 * instead of "Micro-USB".
 *
 * BUG-20 Regression: UI showed "remote_services" file should contain "SSH=ENABLE".
 * Fix: File must be EMPTY (BusyBox checks file existence, not content).
 *
 * USB types now fetched from backend ModelInstructions API.
 * When API is unavailable (tests), falls back to Micro-USB as default.
 */

import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import Step2USBPreparation from "../../src/components/wizard/Step2USBPreparation";
import { WizardMemoryContext } from "../../src/hooks/useWizardState";

// Mock framer-motion to avoid issues in jsdom
vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => (
      <div {...props}>{children}</div>
    ),
  },
  AnimatePresence: ({ children }: React.PropsWithChildren) => children,
}));

// Mock the setup API to return model-specific instructions
vi.mock("../../src/api/setup", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/api/setup")>();
  return {
    ...actual,
    getModelInstructions: vi.fn((model: string) => {
      const db: Record<string, { usb_port_type: string; usb_port_types: string[] }> = {
        "SoundTouch 10": { usb_port_type: "micro-usb", usb_port_types: ["micro-usb"] },
        "SoundTouch 20": {
          usb_port_type: "micro-usb",
          usb_port_types: ["micro-usb", "usb-a"],
        },
        "SoundTouch 30": {
          usb_port_type: "micro-usb",
          usb_port_types: ["micro-usb", "usb-a"],
        },
        "SoundTouch 300": { usb_port_type: "usb-a", usb_port_types: ["usb-a"] },
      };
      const entry = db[model] ?? { usb_port_type: "micro-usb", usb_port_types: ["micro-usb"] };
      return Promise.resolve({
        model_name: model,
        display_name: `Bose ${model}`,
        usb_port_type: entry.usb_port_type,
        usb_port_types: entry.usb_port_types,
        usb_port_location: "Rückseite",
        adapter_needed: entry.usb_port_type === "micro-usb",
        adapter_recommendation: "",
        notes: [],
      });
    }),
  };
});

const defaultProps = {
  onNext: vi.fn(),
  onPrevious: vi.fn(),
};

function getPageText(): string {
  return document.body.textContent ?? "";
}

describe("Step2USBPreparation - BUG-17: USB connector type", () => {
  it.each([
    {
      title: "shows Micro-USB for SoundTouch 10 model (BUG-17 regression)",
      model: "SoundTouch 10",
      text: "MICRO-USB",
    },
    { title: "shows USB-A for SoundTouch 300 model", model: "SoundTouch 300", text: "USB-A" },
    {
      title: "displays the device model name in the page",
      model: "SoundTouch 10",
      text: "SoundTouch 10",
    },
  ])("$title", async ({ model, text }) => {
    const { unmount } = render(<Step2USBPreparation deviceModel={model} {...defaultProps} />);
    await waitFor(() => expect(getPageText()).toContain(text));
    unmount();
  });

  it("shows both USB types for SoundTouch 20 (has both types)", async () => {
    const { unmount } = render(
      <Step2USBPreparation deviceModel="SoundTouch 20" {...defaultProps} />
    );
    await waitFor(() => expect(getPageText()).toContain("MICRO-USB"));
    expect(getPageText()).toContain("USB-A");
    unmount();
  });
});

describe("Step2USBPreparation - BUG-20: remote_services must be empty", () => {
  it("shows that remote_services file must be empty (not SSH=ENABLE)", async () => {
    const { unmount } = render(
      <Step2USBPreparation deviceModel="SoundTouch 30" {...defaultProps} />
    );
    await waitFor(() => expect(getPageText()).toMatch(/empty/i));
    unmount();
  });

  it("does not instruct user to write SSH=ENABLE content", async () => {
    const { unmount } = render(
      <Step2USBPreparation deviceModel="SoundTouch 30" {...defaultProps} />
    );
    await waitFor(() => expect(getPageText()).toContain("remote_services"));
    expect(getPageText()).not.toContain("SSH=ENABLE");
    expect(getPageText()).not.toContain("TELNET=ENABLE");
    unmount();
  });
});

describe("Step2USBPreparation - General functionality", () => {
  it("renders the step title", async () => {
    const { unmount } = render(
      <Step2USBPreparation deviceModel="SoundTouch 30" {...defaultProps} />
    );
    expect(screen.getByText("Prepare USB drive")).toBeInTheDocument();
    unmount();
  });

  it("shows FAT32 format requirement", async () => {
    const { unmount } = render(
      <Step2USBPreparation deviceModel="SoundTouch 30" {...defaultProps} />
    );
    await waitFor(() => expect(getPageText()).toContain("FAT32"));
    unmount();
  });
});

describe("Step2USBPreparation - createFileDesc markup", () => {
  it("renders the <0>/<1> tags of the translation as <code>/<strong>, not as raw text", async () => {
    const { container, unmount } = render(
      <Step2USBPreparation deviceModel="SoundTouch 30" {...defaultProps} />
    );
    await waitFor(() => expect(getPageText()).toContain("remote_services"));

    const description = container.querySelector(".usb-section-description");
    expect(description).not.toBeNull();
    // Raw i18next component placeholders must never reach the user.
    expect(description?.textContent).not.toMatch(/<\/?\d+>/);
    expect(description?.querySelector("code")?.textContent).toBe("remote_services");
    expect(description?.querySelector("strong")).not.toBeNull();
    unmount();
  });
});

describe("Step2USBPreparation - going back keeps the step as it was left (plan W8)", () => {
  it("keeps the ticked checkboxes and the chosen operating system", async () => {
    const memory = new Map<string, unknown>();
    const ui = (
      <WizardMemoryContext value={memory}>
        <Step2USBPreparation deviceModel="SoundTouch 10" {...defaultProps} />
      </WizardMemoryContext>
    );
    const first = render(ui);
    fireEvent.change(screen.getByLabelText("Select operating system"), {
      target: { value: "linux" },
    });
    fireEvent.click(screen.getByLabelText("USB drive is formatted with FAT32"));
    fireEvent.click(screen.getByLabelText("USB drive is ready to insert into the device"));
    first.unmount();

    render(ui);
    expect(screen.getByLabelText("Select operating system")).toHaveValue("linux");
    expect(screen.getByLabelText("USB drive is formatted with FAT32")).toBeChecked();
    expect(screen.getByLabelText("USB drive is ready to insert into the device")).toBeChecked();
    expect(screen.getByRole("button", { name: /next/i })).toBeEnabled();
    await waitFor(() => expect(getPageText()).toContain("MICRO-USB"));
  });
});
