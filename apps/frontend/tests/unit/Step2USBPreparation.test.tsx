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

describe("Step2USBPreparation - texts follow the language and the computer", () => {
  it("names the port in the page language, not with the German text of the server (UA-026)", async () => {
    render(<Step2USBPreparation deviceModel="SoundTouch 10" {...defaultProps} />);
    expect(await screen.findByText(/next to the AUX input, labelled SETUP/)).toBeInTheDocument();
    expect(getPageText()).not.toContain("Rückseite");
  });

  it("falls back to the labels to look for when the model is not known", async () => {
    render(<Step2USBPreparation deviceModel="Something new" {...defaultProps} />);
    expect(await screen.findByText(/look for the SERVICE or SETUP label/)).toBeInTheDocument();
  });

  it.each([
    ["Android", "Mozilla/5.0 (Linux; Android 15; Pixel 9)", "Linux armv8l", 5],
    ["iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)", "iPhone", 5],
    ["iPad", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 5],
  ])("asks for the computer on a phone or tablet: %s (UA-102)", (_name, ua, platform, touch) => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(ua);
    vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
    Object.defineProperty(navigator, "maxTouchPoints", { value: touch, configurable: true });
    render(<Step2USBPreparation deviceModel="SoundTouch 10" {...defaultProps} />);
    const select = screen.getByLabelText("Computer used for the stick:");
    expect(select).toHaveValue("unknown");
    expect(select).toHaveDisplayValue("Other or not sure");
    vi.restoreAllMocks();
    Object.defineProperty(navigator, "maxTouchPoints", { value: 0, configurable: true });
  });

  it("gives each system its own help for the file (UA-101)", () => {
    render(<Step2USBPreparation deviceModel="SoundTouch 10" {...defaultProps} />);
    const choose = (value: string) =>
      fireEvent.change(screen.getByLabelText("Computer used for the stick:"), {
        target: { value },
      });
    choose("windows");
    expect(getPageText()).toMatch(/file name extensions/);
    expect(getPageText()).toMatch(/no FAT32 above 32 GB/);
    choose("macos");
    expect(getPageText()).not.toMatch(/file name extensions/);
    expect(screen.getByText("touch /Volumes/SOUNDTOUCH/remote_services")).toBeInTheDocument();
    choose("linux");
    expect(screen.getByText(/^touch .*findmnt/)).toBeInTheDocument();
    choose("unknown");
    expect(screen.queryByRole("button", { name: "Copy command" })).toBeNull();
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
    fireEvent.change(screen.getByLabelText("Computer used for the stick:"), {
      target: { value: "linux" },
    });
    fireEvent.click(screen.getByLabelText("USB drive is formatted with FAT32"));
    fireEvent.click(screen.getByLabelText("USB drive is ready to insert into the device"));
    // two of three: the reason says "all steps", and Next means it (UA-097)
    expect(screen.getByRole("button", { name: /next/i })).toBeDisabled();
    expect(screen.getByText(/check all steps above/)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/File 'remote_services' is in the root directory/));
    first.unmount();

    render(ui);
    expect(screen.getByLabelText("Computer used for the stick:")).toHaveValue("linux");
    expect(screen.getByLabelText("USB drive is formatted with FAT32")).toBeChecked();
    expect(screen.getByLabelText("USB drive is ready to insert into the device")).toBeChecked();
    expect(screen.getByRole("button", { name: /next/i })).toBeEnabled();
    await waitFor(() => expect(getPageText()).toContain("MICRO-USB"));
  });
});
