/**
 * Tests for RestoreChoice component — Clean/Backup restore selection
 */
import { describe, it, expect, vi } from "vitest";
import { render as renderPlain, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import React from "react";
import RestoreChoice from "../../src/components/wizard/RestoreChoice";

vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => (
      <div {...props}>{children}</div>
    ),
    button: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => {
      const { whileHover, whileTap, ...rest } = props as Record<string, unknown>;
      void whileHover;
      void whileTap;
      return (
        <button {...(rest as React.ButtonHTMLAttributes<HTMLButtonElement>)}>{children}</button>
      );
    },
  },
  AnimatePresence: ({ children }: React.PropsWithChildren) => children,
}));

const render = (ui: React.ReactElement) => renderPlain(ui, { wrapper: MemoryRouter });

describe("RestoreChoice", () => {
  const defaultProps = {
    onCleanRestore: vi.fn(),
    onBackupRestore: vi.fn(),
    onPrevious: vi.fn(),
  };

  it("renders title, description, both restore options, and their descriptions", () => {
    render(<RestoreChoice {...defaultProps} />);
    expect(screen.getByText("Choose restore type")).toBeInTheDocument();
    expect(screen.getByText("Select how you want to restore the device.")).toBeInTheDocument();
    expect(screen.getByText("Clean restore")).toBeInTheDocument();
    expect(screen.getByText("Restore from backup")).toBeInTheDocument();
    expect(
      screen.getByText("Removes OCT and deletes all presets on the speaker. No backup needed.")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Replaces configuration and presets with those of the USB backup.")
    ).toBeInTheDocument();
  });

  it("offers the two options as radio rows with the clean restore preselected", () => {
    render(<RestoreChoice {...defaultProps} />);
    expect(screen.getByRole("radiogroup", { name: "Choose restore type" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Clean restore/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /Restore from backup/ })).not.toBeChecked();
  });

  it("chooses nothing by itself: the button asks for the clean restore", () => {
    const onClean = vi.fn();
    render(<RestoreChoice {...defaultProps} onCleanRestore={onClean} />);
    expect(onClean).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(onClean).toHaveBeenCalledOnce();
  });

  it("goes on with the backup choice after it was selected", () => {
    const onBackup = vi.fn();
    const onClean = vi.fn();
    render(<RestoreChoice {...defaultProps} onBackupRestore={onBackup} onCleanRestore={onClean} />);
    fireEvent.click(screen.getByRole("radio", { name: /Restore from backup/ }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(onBackup).toHaveBeenCalledOnce();
    expect(onClean).not.toHaveBeenCalled();
  });
});

vi.mock("../../src/api/restore", () => ({ getRestoreRun: vi.fn() }));
import { getRestoreRun } from "../../src/api/restore";

describe("RestoreChoice – last restore run (Milestone 4, task 17)", () => {
  const props = {
    deviceId: "AABBCC",
    onCleanRestore: vi.fn(),
    onBackupRestore: vi.fn(),
    onPrevious: vi.fn(),
  };
  const entry = (event: string, timestamp: string) => ({
    device_id: "AABBCC",
    category: "restore_operation",
    event,
    timestamp,
  });

  it("shows the outcome of the last run", async () => {
    vi.mocked(getRestoreRun).mockResolvedValue([
      entry("started", "2026-12-05T10:00:00Z"),
      entry("reboot:completed", "2026-12-05T10:00:30Z"),
      entry("succeeded", "2026-12-05T10:02:00Z"),
    ]);
    render(<RestoreChoice {...props} />);
    expect(await screen.findByText(/Last restore: confirmed/)).toBeInTheDocument();
  });

  it("calls a run without an outcome interrupted", async () => {
    vi.mocked(getRestoreRun).mockResolvedValue([
      entry("succeeded", "2026-12-04T09:00:00Z"),
      entry("started", "2026-12-05T10:00:00Z"),
      entry("config:completed", "2026-12-05T10:00:05Z"),
    ]);
    render(<RestoreChoice {...props} />);
    expect(await screen.findByText(/Last restore: interrupted/)).toBeInTheDocument();
  });

  it("shows the time in the language of the page, not of the browser (UA-187)", async () => {
    const { i18next } = await import("../../src/i18n");
    await i18next.changeLanguage("de");
    vi.mocked(getRestoreRun).mockResolvedValue([entry("succeeded", "2026-12-05T10:02:00Z")]);
    render(<RestoreChoice {...props} />);
    expect(await screen.findByText(/05\.12\.26/)).toBeInTheDocument();
    await i18next.changeLanguage("en");
  });

  it("the link to the emergency guide stays inside the app and looks like a link (UA-049, UA-178)", async () => {
    vi.mocked(getRestoreRun).mockResolvedValue([]);
    render(<RestoreChoice {...props} />);
    const link = screen.getByRole("link");
    expect(link).toHaveClass("ui-link");
    // A router link handles the click itself: the page is not loaded again
    expect(fireEvent.click(link)).toBe(false);
  });

  it("shows nothing without a recorded run", async () => {
    vi.mocked(getRestoreRun).mockResolvedValue([]);
    render(<RestoreChoice {...props} />);
    await Promise.resolve();
    expect(screen.queryByText(/Last restore/)).toBeNull();
  });
});
