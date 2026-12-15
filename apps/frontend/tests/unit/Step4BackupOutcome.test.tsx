/**
 * Step4Backup reports its outcome and busy state to the wizard (WIZ-05, WIZ-16) and reads the
 * backend's volume field `path` without an unchecked cast (WIZ-15).
 */
import { describe, test, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "de" } }),
}));

const mockCreateBackup = vi.fn();
vi.mock("../../src/api/wizard", () => ({
  createBackup: (...args: unknown[]) => mockCreateBackup(...args),
}));

vi.mock("../../src/components/wizard/WizardStep", () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import Step4Backup from "../../src/components/wizard/Step4Backup";
import { backupDirectory, readBackupVolumes } from "../../src/components/wizard/setupOutcome";

function renderStep(props: Partial<React.ComponentProps<typeof Step4Backup>> = {}) {
  return render(
    <Step4Backup
      deviceId="C4F312D0B5A1"
      deviceIp="192.168.1.50"
      deviceName="Test Device"
      onNext={vi.fn()}
      onPrevious={vi.fn()}
      onBackupComplete={vi.fn()}
      {...props}
    />
  );
}

const createButton = () =>
  screen.getByRole("button", { name: /setup.wizard.step4.btnCreate|common.retry/ });

describe("Step4Backup outcome reporting", () => {
  beforeEach(() => {
    mockCreateBackup.mockReset();
  });

  test.each([
    ["the request fails", () => mockCreateBackup.mockRejectedValue(new Error("usb gone"))],
    [
      "the backend reports success=false",
      () =>
        mockCreateBackup.mockResolvedValue({
          success: false,
          message: "x",
          total_size_mb: 0,
          total_duration_seconds: 0,
        }),
    ],
  ])("reports a failed backup when %s", async (_label, arrange) => {
    arrange();
    const onBackupFailed = vi.fn();
    renderStep({ onBackupFailed });
    await userEvent.click(createButton());
    await waitFor(() => expect(onBackupFailed).toHaveBeenCalledTimes(1));
  });

  test("reports busy while the backup runs and idle afterwards", async () => {
    let resolve: (v: unknown) => void = () => {};
    mockCreateBackup.mockReturnValue(new Promise((r) => (resolve = r)));
    const onBusyChange = vi.fn();
    renderStep({ onBusyChange });
    await userEvent.click(createButton());
    expect(onBusyChange).toHaveBeenLastCalledWith(true);
    resolve({
      success: true,
      message: "ok",
      volumes: [],
      total_size_mb: 0,
      total_duration_seconds: 0,
    });
    await waitFor(() => expect(onBusyChange).toHaveBeenLastCalledWith(false));
  });

  test("shows the path the backend sends for each volume", async () => {
    mockCreateBackup.mockResolvedValue({
      success: true,
      message: "ok",
      volumes: [{ volume: "nv", path: "/usb/oct-backup/nv.tgz", size_mb: 1, duration_seconds: 5 }],
      total_size_mb: 1,
      total_duration_seconds: 5,
    });
    renderStep();
    await userEvent.click(createButton());
    expect(await screen.findByText("/usb/oct-backup/nv.tgz")).toBeInTheDocument();
  });
});

describe("readBackupVolumes / backupDirectory (WIZ-15)", () => {
  const base = { success: true, message: "ok", total_size_mb: 1, total_duration_seconds: 1 };

  test("reads `path` and drops entries of another shape", () => {
    const response = {
      ...base,
      volumes: [
        { volume: "rootfs", backup_path: "/old/field.img", size_mb: 1, duration_seconds: 1 },
        { volume: "nv", path: "/media/sda1/oct-backup/nv.tgz", size_mb: 1, duration_seconds: 1 },
      ],
    };
    expect(readBackupVolumes(response).map((v) => v.volume)).toEqual(["nv"]);
    expect(backupDirectory(response)).toBe("/media/sda1/oct-backup");
  });

  test("has no directory without volumes", () => {
    expect(backupDirectory({ ...base, volumes: [] })).toBeNull();
    expect(backupDirectory(null)).toBeNull();
  });
});
