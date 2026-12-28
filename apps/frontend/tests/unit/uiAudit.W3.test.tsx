/** UI audit, setup and restore wizard: one block per finding, on the real page with a mocked API. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router";
import SetupWizard from "../../src/pages/SetupWizard";
import type { Device } from "../../src/api/devices";
import * as devicesApi from "../../src/api/devices";
import * as restoreApi from "../../src/api/restore";
import * as setupApi from "../../src/api/setup";
import * as wizardApi from "../../src/api/wizard";

let params = new URLSearchParams();
const navigate = vi.fn();
vi.mock("react-router", async () => ({
  ...(await vi.importActual("react-router")),
  useNavigate: () => navigate,
  useSearchParams: () => [params, vi.fn()],
}));
vi.mock("../../src/api/restore");
vi.mock("../../src/api/wizard");
vi.mock("../../src/api/setup");
vi.mock("../../src/api/devices", async (original) => ({
  ...(await original<typeof import("../../src/api/devices")>()),
  rebootDevice: vi.fn(),
}));
vi.mock("../../src/contexts/DeviceEventContext", () => ({
  useDeviceEventContext: () => ({ subscribe: () => () => undefined }),
}));

const DEVICE = {
  device_id: "AABBCC112233",
  name: "Living Room",
  model: "SoundTouch 10",
  ip: "192.0.2.10",
} as Device;

const renderPage = (ui: ReactElement) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
const openWizard = (search: string, devices = [DEVICE]) => {
  params = new URLSearchParams(search);
  return renderPage(<SetupWizard devices={devices} />);
};
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = async (element: Element) => {
  await act(async () => {
    fireEvent.click(element);
  });
};

const BACKUP = {
  device_id: DEVICE.device_id,
  backup_date: "20261020-101500",
  is_legacy: false,
  is_match: true,
  files: [
    {
      filename: "nv.tgz",
      volume_type: "persistent",
      file_path: "/media/sda1/oct-backup/nv.tgz",
      size_bytes: 2_500_000,
      device_id: DEVICE.device_id,
      backup_date: "20261020-101500",
      is_pre_restore: false,
      validation_status: "ok",
      validation_message: "",
    },
  ],
};
const SCAN = {
  usb_mounted: true,
  backup_dir: "/media/sda1/oct-backup",
  selected_set: BACKUP,
  all_sets: [BACKUP],
  error: null,
};

beforeEach(() => {
  navigate.mockReset();
  vi.mocked(devicesApi.rebootDevice)
    .mockReset()
    .mockResolvedValue(undefined as never);
  vi.mocked(setupApi.getModelInstructions).mockReset().mockRejectedValue(new Error("none"));
  vi.mocked(wizardApi.getServerInfo)
    .mockReset()
    .mockResolvedValue({
      server_url: "http://192.0.2.1:7777",
      server_ip: "192.0.2.1",
      default_port: 7777,
      supported_protocols: ["http"],
    });
  vi.mocked(wizardApi.enablePermanentSsh)
    .mockReset()
    .mockResolvedValue({} as never);
  vi.mocked(restoreApi.getRestoreRun).mockReset().mockResolvedValue([]);
  vi.mocked(restoreApi.scanBackups).mockReset().mockResolvedValue(SCAN);
  vi.mocked(restoreApi.executeRestore)
    .mockReset()
    .mockReturnValue(new Promise(() => undefined));
});
afterEach(() => vi.useRealTimers());

describe("the restore asks before it changes the speaker (UA-001)", () => {
  const RESTORE = `deviceId=${DEVICE.device_id}&mode=restore`;
  const dialog = () => screen.getByRole("alertdialog");

  it("a clean restore names the speaker and the loss of the presets, and starts only when confirmed", async () => {
    openWizard(RESTORE);
    expect(screen.getByRole("radio", { name: /Clean restore/ })).toHaveAccessibleName(/presets/);
    const start = button("Restore");
    start.focus();
    await press(start);

    expect(restoreApi.executeRestore).not.toHaveBeenCalled();
    expect(dialog()).toHaveAccessibleName(/Living Room/);
    expect(dialog()).toHaveTextContent(/All presets on the speaker are deleted/);
    expect(dialog()).toHaveTextContent(/8 to 9 minutes/);
    const cancel = within(dialog()).getByRole("button", { name: "Cancel" });
    expect(cancel).toHaveFocus();

    await press(cancel);
    expect(restoreApi.executeRestore).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(button("Restore")).toHaveFocus();

    await press(button("Restore"));
    const confirm = within(dialog()).getByRole("button", { name: "Restore" });
    expect(confirm).toHaveClass("btn-danger");
    await press(confirm);
    await press(confirm);
    expect(restoreApi.executeRestore).toHaveBeenCalledTimes(1);
    expect(vi.mocked(restoreApi.executeRestore).mock.calls[0]?.[0]).toMatchObject({
      restore_type: "clean",
    });
  });

  it("a restore from a backup asks the same way", async () => {
    openWizard(RESTORE);
    await press(screen.getByRole("radio", { name: /Restore from backup/ }));
    await press(button("Next"));
    await waitFor(() => expect(button("Restore")).toBeEnabled());
    await press(button("Restore"));

    expect(restoreApi.executeRestore).not.toHaveBeenCalled();
    expect(dialog()).toHaveAccessibleName(/Living Room/);
    expect(dialog()).toHaveTextContent(/presets on the speaker are replaced by the chosen backup/);
    expect(within(dialog()).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await press(within(dialog()).getByRole("button", { name: "Restore" }));
    expect(restoreApi.executeRestore).toHaveBeenCalledTimes(1);
    expect(vi.mocked(restoreApi.executeRestore).mock.calls[0]?.[0]).toMatchObject({
      restore_type: "backup",
      backup_set: { backup_date: BACKUP.backup_date },
    });
  });
});

const SETUP = `deviceId=${DEVICE.device_id}&step=`;
const progress = () => screen.getByRole("progressbar").getAttribute("aria-valuetext");

describe("restore: the outcome is stated, never assumed", () => {
  const start = async () => {
    openWizard(`deviceId=${DEVICE.device_id}&mode=restore`);
    await press(button("Restore"));
    await press(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Restore" }));
  };
  const entry = (event: string, timestamp = "2026-12-28T10:00:00Z") => ({
    device_id: DEVICE.device_id,
    category: "restore_operation",
    event,
    timestamp,
  });
  const reboot = () => button("Reboot device");

  it("a lost connection is no failure: the restore may still run (UA-025)", async () => {
    const earlier = entry("started", "2026-12-01T10:00:00Z");
    vi.mocked(restoreApi.getRestoreRun).mockResolvedValue([earlier, entry("reboot:completed")]);
    vi.mocked(restoreApi.executeRestore).mockRejectedValue(new TypeError("Failed to fetch"));
    await start();
    expect(await screen.findByText("Outcome not confirmed")).toBeInTheDocument();
    expect(screen.getByText(/may still be running/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    // no second restore and no restart into the running one
    expect(button("Back")).toHaveAttribute("aria-disabled", "true");
    expect(reboot()).toBeDisabled();

    // the last run in the log is the one from before: still no result
    await press(button("Check state"));
    expect(screen.getByText(/There is no result yet/)).toBeInTheDocument();

    vi.mocked(restoreApi.getRestoreRun).mockResolvedValue([
      earlier,
      entry("started"),
      entry("presets:completed"),
      entry("reboot:completed"),
    ]);
    const check = button("Check state");
    check.focus();
    await press(check);
    expect(screen.getByText("Restore result")).toBeInTheDocument();
    expect(button("Continue")).toHaveFocus();
    expect(reboot()).toBeEnabled();
    expect(restoreApi.executeRestore).toHaveBeenCalledTimes(1);
  });

  it("the log can also say that it failed", async () => {
    vi.mocked(restoreApi.executeRestore).mockRejectedValue(new TypeError("Load failed"));
    await start();
    vi.mocked(restoreApi.getRestoreRun).mockResolvedValue([
      entry("started"),
      entry("presets:completed"),
      entry("hosts:failed"),
    ]);
    await press(await screen.findByRole("button", { name: "Check state" }));
    expect(screen.getByText("Restore incomplete")).toBeInTheDocument();
    expect(screen.getByText(/shows what was not restored/)).toBeInTheDocument();
  });

  it("a refused restore gives the reason, and Retry asks again (UA-076, UA-105)", async () => {
    const { ApiError } = await import("../../src/api/types");
    vi.mocked(restoreApi.executeRestore).mockRejectedValue(
      new ApiError("RAW", { status: 503, code: "device_unreachable" })
    );
    await start();
    expect(await screen.findByText(/Restore failed/)).not.toHaveTextContent("RAW");
    await press(button("Retry"));
    expect(restoreApi.executeRestore).toHaveBeenCalledTimes(1);
    await press(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Restore" }));
    expect(restoreApi.executeRestore).toHaveBeenCalledTimes(2);
  });

  it("a running restore shows the bar as its only indicator (UA-092)", async () => {
    await start();
    expect(document.querySelectorAll('[class*="spinner"], .wz-progress')).toHaveLength(1);
  });

  it.each([
    ["an empty stick", [], /holds no backup/],
    ["backups of other speakers", [{ ...BACKUP, device_id: "OTHER" }], /only backups of other/],
  ])(
    "%s: says so, offers Retry and why Restore is locked (UA-105, UA-026, UA-066)",
    async (_name, all_sets, text) => {
      vi.mocked(restoreApi.scanBackups).mockResolvedValue({
        ...SCAN,
        selected_set: null,
        all_sets,
        error: "RAW /media/sda1",
      });
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      openWizard(`deviceId=${DEVICE.device_id}&mode=restore`);
      await press(screen.getByRole("radio", { name: /Restore from backup/ }));
      await press(button("Next"));
      expect(await screen.findByText(text)).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "No backup found" })).toBeInTheDocument();
      expect(document.body).not.toHaveTextContent("RAW");
      expect(screen.getByText("Restoring needs a usable backup.")).toBeInTheDocument();

      const retry = button("Retry");
      retry.focus();
      vi.mocked(restoreApi.scanBackups).mockReturnValue(new Promise(() => undefined));
      await press(retry);
      expect(restoreApi.scanBackups).toHaveBeenCalledTimes(2);
      expect(document.querySelector(".backup-scan")).toHaveFocus();
      await waitFor(() =>
        expect(document.querySelectorAll('[class*="spinner"], .wz-progress')).toHaveLength(1)
      );
    }
  );
});

describe("moving through the wizard", () => {
  it("two quick clicks on Back leave exactly one step (UA-021)", async () => {
    openWizard(`${SETUP}4`);
    expect(progress()).toBe("Step 3 of 8: Backup");
    const back = button("Back");
    fireEvent.click(back);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 120)));
    fireEvent.click(back);
    expect(progress()).toBe("Step 2 of 8: Restart");
  });

  it("the new step takes no clicks before it is fully shown (UA-021, UA-095)", async () => {
    const { container } = openWizard(`${SETUP}4`);
    fireEvent.click(button("Back"));
    // One wrapper with one short animation, and the left step is gone at once
    expect(container.querySelectorAll(".wizard-step")).toHaveLength(1);
    const wrapper = container.querySelector<HTMLElement>(".wizard-step")!.parentElement!;
    expect(wrapper.style.pointerEvents).toBe("none");
    await waitFor(() => expect(wrapper.style.pointerEvents).toBe(""), { timeout: 900 });
  });

  it("the page title names the wizard, the step and its number (UA-005)", async () => {
    openWizard(`${SETUP}4`);
    await waitFor(() =>
      expect(document.title).toBe("Step 3 of 8: Backup · Setup wizard · OpenCloudTouch")
    );
  });

  it("a link to an unknown speaker says so and starts nothing (UA-104)", () => {
    openWizard("deviceId=UNKNOWN&mode=restore");
    expect(screen.getByText(/not known any more/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "To the speakers" })).toHaveAttribute("href", "/");
    expect(screen.queryByText("Living Room")).toBeNull();
    expect(wizardApi.getServerInfo).not.toHaveBeenCalled();
    expect(restoreApi.getRestoreRun).not.toHaveBeenCalled();
  });

  it.each([
    ["loading", [], true],
    ["no speaker", [], false],
    ["wizard", [DEVICE], false],
  ] as const)(
    "has the same visible title in every state: %s (UA-186)",
    (_state, devices, loading) => {
      params = new URLSearchParams();
      renderPage(<SetupWizard devices={[...devices]} isLoading={loading} />);
      const title = screen.getByRole("heading", { level: 1, name: "Setup wizard" });
      expect(title).toHaveClass("ui-h1");
      expect(title).not.toHaveClass("visually-hidden");
    }
  );
});
