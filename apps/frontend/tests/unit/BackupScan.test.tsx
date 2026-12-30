/**
 * Tests for BackupScan component — scan results display
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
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
    expect(screen.getByRole("alert")).toBeInTheDocument();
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
    // one usable backup: no choice, one row that says it will be used
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(container.textContent).toContain("2026-01-15");
    expect(screen.getByText(/This backup will be used/)).toBeInTheDocument();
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

  it("says in words why the only backup cannot be used and offers the clean restore", async () => {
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
    render(<BackupScan {...defaultProps} />);
    const radio = screen.getByRole("radio", { name: /Not usable/ });
    expect(radio).toBeDisabled();
    expect(radio).toHaveAccessibleDescription("Archive is corrupt or unreadable");
    expect(screen.getByText("No usable backup")).toBeInTheDocument();
    expect(screen.getByText(/Choose the clean restore/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Restore" })).toBeDisabled();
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
    expect(screen.getByRole("button", { name: "Restore" })).toBeEnabled();
  });

  // W8A: two backups of one day are two sets; the user picks one by date and time
  const setOf = (date: string | null, deviceId: string | null = "ABC123") => ({
    device_id: deviceId,
    backup_date: date,
    is_legacy: deviceId === null,
    is_match: false,
    files: [
      {
        filename: `soundtouch-${deviceId}-${date}-nv.tar`,
        file_path: `/media/sda1/oct-backup/soundtouch-${deviceId}-${date}-nv.tar`,
        volume_type: "persistent",
        validation_status: "valid",
        validation_message: "",
        size_bytes: 0,
      },
    ],
  });

  it("offers backups as radio rows, newest first and preselected, and tells date-only ones apart", async () => {
    const newest = setOf("20261215-174500");
    mockScanData = {
      usb_mounted: true,
      error: null,
      selected_set: { ...newest, is_match: true },
      all_sets: [
        setOf("20261215"),
        setOf("20261215-090000"),
        newest,
        setOf("20261215-120000", "OTHER"),
      ],
    };
    const { default: BackupScan } = await import("../../src/components/wizard/BackupScan");
    render(<BackupScan {...defaultProps} />);

    const group = screen.getByRole("radiogroup", { name: "Backup to restore from" });
    const rows = within(group).getAllByRole("radio");
    // newest first; the other device's set is not offered; the old date-only set has no invented time
    expect(rows.map((r) => r.closest("label")?.textContent)).toEqual([
      expect.stringMatching(/12\/15\/2026, 05:45 PM UTC.*Newest/),
      expect.stringMatching(/12\/15\/2026, 09:00 AM UTC/),
      expect.stringMatching(/12\/15\/2026.*Date only.*Time not stored/),
    ]);
    expect(rows[0]).toBeChecked();

    fireEvent.click(rows[1]!);
    expect(rows[1]).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(defaultProps.onBackupSelected).toHaveBeenCalledWith(
      expect.objectContaining({ backup_date: "20261215-090000" })
    );
  });

  it("does not offer a corrupt backup and preselects the newest usable one", async () => {
    const broken = {
      ...setOf("20261215-174500"),
      files: [
        {
          filename: "x-nv.tar",
          file_path: "/m/x-nv.tar",
          volume_type: "persistent",
          validation_status: "invalid",
          validation_message: "Archive is corrupt or unreadable",
          validation_code: "archive_corrupt",
        },
      ],
    };
    const good = setOf("20261215-090000");
    mockScanData = {
      usb_mounted: true,
      error: null,
      selected_set: broken,
      all_sets: [broken, good],
    };
    const { default: BackupScan } = await import("../../src/components/wizard/BackupScan");
    render(<BackupScan {...defaultProps} />);

    expect(screen.getByRole("radio", { name: /Not usable/ })).toBeDisabled();
    expect(screen.getByRole("radio", { name: /09:00 AM/ })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(defaultProps.onBackupSelected).toHaveBeenCalledWith(good);
  });

  it("shows the size and the date and time of a single backup without a choice", async () => {
    const only = setOf("20261215-174500");
    only.files[0]!.size_bytes = 2.1 * 1024 * 1024;
    mockScanData = { usb_mounted: true, error: null, selected_set: only, all_sets: [only] };
    const { default: BackupScan } = await import("../../src/components/wizard/BackupScan");
    render(<BackupScan {...defaultProps} />);

    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.getByText(/12\/15\/2026, 05:45 PM UTC/)).toBeInTheDocument();
    expect(screen.getByText(/2\.1 MB · This backup will be used/)).toBeInTheDocument();
  });
});
