/**
 * Tests for BackupScan component — scan results display
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import React from "react";
import { expectNoRawText } from "./helpers/translatedError";

// Mock the restore API hook
const mockScan = vi.fn();
vi.mock("../../src/hooks/useRestore", () => ({
  useScanBackups: () => ({
    mutate: mockScan,
    data: mockScanData,
    isPending: mockIsPending,
    error: mockError,
  }),
}));

vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => (
      <div {...props}>{children}</div>
    ),
  },
  AnimatePresence: ({ children }: React.PropsWithChildren) => children,
}));

let mockScanData: unknown = null;
let mockIsPending = false;
let mockError: Error | null = null;

describe("BackupScan", () => {
  const defaultProps = {
    stepNumber: 2,
    deviceIp: "192.168.1.100",
    deviceId: "ABC123",
    onBackupSelected: vi.fn(),
    onPrevious: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockScanData = null;
    mockIsPending = false;
    mockError = null;
  });

  it("triggers scan on mount", async () => {
    const { default: BackupScan } = await import("../../src/components/wizard/BackupScan");
    render(<BackupScan {...defaultProps} />);
    expect(mockScan).toHaveBeenCalledWith({
      device_ip: "192.168.1.100",
      device_id: "ABC123",
    });
  });

  it("shows loading state when scanning", async () => {
    mockIsPending = true;
    const { default: BackupScan } = await import("../../src/components/wizard/BackupScan");
    render(<BackupScan {...defaultProps} />);
    expect(screen.getByText("Scanning USB stick...")).toBeInTheDocument();
  });

  it("shows error when scan fails", async () => {
    mockError = new Error("Connection refused");
    const { default: BackupScan } = await import("../../src/components/wizard/BackupScan");
    render(<BackupScan {...defaultProps} />);
    expectNoRawText(document, "Connection refused");
    const alert = screen.getByRole("alert");
    // a full sentence with a next step, not the fragment "Scan failed: ..."
    expect(alert).toHaveTextContent(/USB stick could not be searched.*try again/);
    expect(alert).not.toHaveTextContent(/Scan failed:/);
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(mockScan).toHaveBeenCalledTimes(2);
  });

  it("translates 'no backup files' from the scan and offers a retry", async () => {
    mockScanData = {
      usb_mounted: true,
      selected_set: null,
      all_sets: [],
      error: "No backup files found in /media/sda1/oct-backup/.",
    };
    const { default: BackupScan } = await import("../../src/components/wizard/BackupScan");
    render(<BackupScan {...defaultProps} />);
    expect(screen.getByRole("alert")).toHaveTextContent(/No backup files were found/);
    expectNoRawText(document, "/media/sda1");
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(mockScan).toHaveBeenCalledTimes(2);
  });

  it("translates 'no matching backup' and points to the clean restore", async () => {
    mockScanData = {
      usb_mounted: true,
      selected_set: null,
      all_sets: [],
      error:
        "No matching backup found for device ABC123. Please provide the correct backup or choose Clean Restore.",
    };
    const { default: BackupScan } = await import("../../src/components/wizard/BackupScan");
    render(<BackupScan {...defaultProps} />);
    expect(screen.getByRole("alert")).toHaveTextContent(/no backup of this speaker.*clean restore/);
    expectNoRawText(document, "Please provide");
  });

  it("shows an unknown scan error as a translated sentence, the raw text only as details", async () => {
    mockScanData = {
      usb_mounted: true,
      selected_set: null,
      all_sets: [],
      error: "tar: short read",
    };
    const { default: BackupScan } = await import("../../src/components/wizard/BackupScan");
    render(<BackupScan {...defaultProps} />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/Something went wrong while searching the USB stick/);
    expect(alert).not.toHaveTextContent("short read");
    expect(screen.getByRole("group")).toHaveTextContent("tar: short read");
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
  });

  it("shows no-USB warning when USB not mounted", async () => {
    mockScanData = { usb_mounted: false, selected_set: null, error: null };
    const { default: BackupScan } = await import("../../src/components/wizard/BackupScan");
    render(<BackupScan {...defaultProps} />);
    expect(screen.getByText(/No USB stick detected/)).toBeInTheDocument();
  });

  it("shows backup set when found", async () => {
    mockScanData = {
      usb_mounted: true,
      error: null,
      selected_set: {
        device_id: "ABC123",
        backup_date: "2026-01-15",
        is_legacy: false,
        files: [
          {
            filename: "oct-rootfs-ABC123-20260115.tar.gz",
            file_path: "/mnt/USB/oct-backup/oct-rootfs-ABC123-20260115.tar.gz",
            volume_type: "rootfs",
            validation_status: "valid",
            validation_message: null,
          },
        ],
      },
    };
    const { default: BackupScan } = await import("../../src/components/wizard/BackupScan");
    const { container } = render(<BackupScan {...defaultProps} />);
    expect(container.textContent).toContain("Backup found");
    expect(container.textContent).toContain("rootfs");
  });

  it("shows mismatch warning for files with validation warnings", async () => {
    mockScanData = {
      usb_mounted: true,
      error: null,
      selected_set: {
        device_id: "ABC123",
        backup_date: "2026-01-15",
        is_legacy: false,
        files: [
          {
            filename: "oct-rootfs-OTHER-20260115.tar.gz",
            file_path: "/mnt/USB/oct-backup/oct-rootfs-OTHER-20260115.tar.gz",
            volume_type: "rootfs",
            validation_status: "warning",
            validation_message: "Device ID mismatch",
          },
        ],
      },
    };
    const { default: BackupScan } = await import("../../src/components/wizard/BackupScan");
    const { container } = render(<BackupScan {...defaultProps} />);
    expect(container.textContent).toContain("Device ID mismatch");
  });

  // corrupt or empty archives
  const files = (status: string) => [
    {
      filename: "b-rootfs.tar",
      file_path: "/m/b-rootfs.tar",
      volume_type: "rootfs",
      validation_status: "invalid",
      validation_message: "Archive is corrupt or unreadable",
      validation_code: "archive_corrupt",
    },
    {
      filename: "b-nv.tar",
      file_path: "/m/b-nv.tar",
      volume_type: "persistent",
      validation_status: status,
      validation_message: "",
    },
  ];

  it("shows the message of an invalid archive and disables 'Use This Backup'", async () => {
    mockScanData = {
      usb_mounted: true,
      error: null,
      selected_set: {
        device_id: "ABC123",
        backup_date: "20261105",
        is_legacy: false,
        files: files("valid"),
      },
    };
    const { default: BackupScan } = await import("../../src/components/wizard/BackupScan");
    const { container } = render(<BackupScan {...defaultProps} />);
    expect(container.querySelector(".backup-scan__mismatch--invalid")).not.toBeNull();
    expect(
      screen.getByRole("button", { name: /use this backup|restore.backup_scan.use_backup/i })
    ).toBeDisabled();
  });

  it("keeps the button enabled when the archives are only unverified (warning)", async () => {
    mockScanData = {
      usb_mounted: true,
      error: null,
      selected_set: {
        device_id: "ABC123",
        backup_date: "20261105",
        is_legacy: false,
        files: [
          {
            filename: "b-rootfs.tar",
            file_path: "/m/b-rootfs.tar",
            volume_type: "rootfs",
            validation_status: "warning",
            validation_message: "unverified",
            validation_code: "archive_unverified",
          },
        ],
      },
    };
    const { default: BackupScan } = await import("../../src/components/wizard/BackupScan");
    render(<BackupScan {...defaultProps} />);
    expect(
      screen.getByRole("button", { name: /use this backup|restore.backup_scan.use_backup/i })
    ).toBeEnabled();
  });
});
