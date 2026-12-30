/** UI audit, setup and restore wizard: one block per finding, on the real page with a mocked API. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectReadOnce } from "./helpers/readOnce";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode, type ReactElement } from "react";
import { MemoryRouter } from "react-router";
import SetupWizard from "../../src/pages/SetupWizard";
import { ApiError } from "../../src/api/types";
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
  const lost = () => screen.findByText("Outcome unknown");

  it("a lost connection is no failure: the restore may still run (UA-025)", async () => {
    vi.mocked(restoreApi.executeRestore).mockRejectedValue(new TypeError("Failed to fetch"));
    await start();
    const reads = vi.mocked(restoreApi.getRestoreRun).mock.calls.length;
    const box = (await lost()).closest(".wz-status");
    expect(box).toHaveTextContent(/may still be running on the speaker/);
    // how long to wait, and how to see that it is over
    expect(box).toHaveTextContent(/Wait 15 minutes/);
    expect(box).toHaveTextContent(/do not cut its power/);
    expect(box).toHaveTextContent(/restarts by itself/);
    expect(screen.queryByText("Restore complete")).toBeNull();
    expectReadOnce();
    // the log is no proof of this restore: nothing reads it for the outcome
    expect(restoreApi.getRestoreRun).toHaveBeenCalledTimes(reads);
    // the restart of the speaker stays locked with its reason
    expect(button("Reboot device")).toHaveAttribute("aria-disabled", "true");
    expect(button("Reboot device")).toHaveAccessibleDescription(/this step/);
  });

  it("after a lost connection Back leaves the step and sends nothing", async () => {
    vi.mocked(restoreApi.executeRestore).mockRejectedValue(new TypeError("Load failed"));
    await start();
    await lost();
    await press(button("Back"));
    expect(screen.getByRole("radio", { name: /Clean restore/ })).toBeInTheDocument();
    expect(restoreApi.executeRestore).toHaveBeenCalledTimes(1);
  });

  it("after a lost connection Restore again asks the question of UA-001 first", async () => {
    vi.mocked(restoreApi.executeRestore).mockRejectedValue(new TypeError("Load failed"));
    await start();
    await lost();
    await press(button("Restore again"));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent(/All presets on the speaker are deleted/);
    expect(restoreApi.executeRestore).toHaveBeenCalledTimes(1);
    await press(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(restoreApi.executeRestore).toHaveBeenCalledTimes(1);
    expect(button("Reboot device")).toHaveAttribute("aria-disabled", "true");
    await press(button("Restore again"));
    await press(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Restore" }));
    expect(restoreApi.executeRestore).toHaveBeenCalledTimes(2);
  });

  it("a restore that already runs keeps the restart locked, and asks before it is sent again (UA-039)", async () => {
    vi.mocked(restoreApi.executeRestore).mockRejectedValue(
      new ApiError("raw", { status: 409, code: "restore_already_running" })
    );
    await start();
    expect(await screen.findByText("Restore already running")).toBeInTheDocument();
    expectReadOnce();
    expect(button("Reboot device")).toHaveAttribute("aria-disabled", "true");
    expect(button("Reboot device")).toHaveAccessibleDescription(/this step/);
    await press(button("Reboot device"));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    await press(button("Restore again"));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent(/All presets on the speaker are deleted/);
    await press(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(restoreApi.executeRestore).toHaveBeenCalledTimes(1);

    await press(button("Back"));
    expect(screen.getByRole("radio", { name: /Clean restore/ })).toBeInTheDocument();
    expect(restoreApi.executeRestore).toHaveBeenCalledTimes(1);
  });

  describe("one confirmation sends one restore, whatever changes around it", () => {
    const client = new QueryClient();
    const page = (devices: Device[]) => (
      <StrictMode>
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <SetupWizard devices={devices} />
          </MemoryRouter>
        </QueryClientProvider>
      </StrictMode>
    );
    const open = async () => {
      params = new URLSearchParams(`deviceId=${DEVICE.device_id}&mode=restore`);
      const view = render(page([DEVICE]));
      await press(button("Restore"));
      await press(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Restore" }));
      return view;
    };
    const refetches = async (rerender: (ui: ReactElement) => void) => {
      await act(async () => rerender(page([{ ...DEVICE }]))); // the same speaker, read again
      await act(async () => rerender(page([{ ...DEVICE, ip: "192.0.2.99" }]))); // a new address
      await act(async () => rerender(page([]))); // the list was empty for a moment
      await act(async () => rerender(page([{ ...DEVICE, ip: "192.0.2.99" }])));
    };

    it.each([
      ["running", () => new Promise<never>(() => undefined), "Restore in progress..."],
      ["lost", () => Promise.reject(new TypeError("Failed to fetch")), "Outcome unknown"],
      [
        "finished",
        () => Promise.resolve({ success: true, steps: [] } as never),
        "Restore complete",
      ],
    ])("%s", async (_name, answer, shown) => {
      vi.mocked(restoreApi.executeRestore).mockImplementation(answer);
      const { rerender } = await open();
      expect(await screen.findByText(shown)).toBeInTheDocument();
      await refetches(rerender);
      expect(screen.getByText(shown)).toBeInTheDocument();
      expect(restoreApi.executeRestore).toHaveBeenCalledTimes(1);
      expect(vi.mocked(restoreApi.executeRestore).mock.calls[0]?.[0].device_ip).toBe(DEVICE.ip);
    });

    it("another speaker in the address starts at the choice, not in the restore of the first", async () => {
      const other = { ...DEVICE, device_id: "DDEEFF445566", name: "Kitchen", ip: "192.0.2.20" };
      const { rerender } = await open();
      params = new URLSearchParams(`deviceId=${other.device_id}&mode=restore`);
      await act(async () => rerender(page([DEVICE, other])));
      expect(screen.getByRole("radio", { name: /Clean restore/ })).toBeInTheDocument();
      expect(restoreApi.executeRestore).toHaveBeenCalledTimes(1);
    });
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

describe("setup steps on the real page", () => {
  const primaries = () => document.querySelectorAll(".btn-primary");
  const spinners = () => document.querySelectorAll('[class*="spinner"], .wz-progress');

  it("a running action locks the restart, keeps the focus and has one indicator (UA-009, UA-024, UA-092, UA-093)", async () => {
    vi.mocked(wizardApi.createBackup).mockReturnValue(new Promise(() => undefined));
    openWizard(`${SETUP}4`);
    const create = button("Create backup");
    create.focus();
    expect(button("Reboot device")).not.toHaveAttribute("aria-disabled");
    await press(create);
    expect(create).toHaveFocus();
    expect(create).toHaveTextContent("Creating backup …");
    expect(create.querySelector(".spinner-small")).not.toBeNull();
    expect(spinners()).toHaveLength(1);
    await press(create);
    expect(wizardApi.createBackup).toHaveBeenCalledTimes(1);
    expect(button("Reboot device")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText(/while this step works on the device/)).toBeInTheDocument();
  });

  it("a finished backup is read out as one short title, a failed one as one alert (UA-028, UA-090)", async () => {
    vi.mocked(wizardApi.createBackup).mockRejectedValueOnce(new Error("RAW"));
    openWizard(`${SETUP}4`);
    expect(screen.queryByRole("alert")).toBeNull();
    await press(button("Create backup"));
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(primaries()).toHaveLength(1);

    vi.mocked(wizardApi.createBackup).mockResolvedValue({
      success: true,
      message: "ok",
      volumes: [{ volume: "nv", path: "/media/nv.tgz", size_mb: 3.4, duration_seconds: 2 }],
      total_size_mb: 3.4,
      total_duration_seconds: 2,
    } as never);
    await press(button("Retry"));
    expect(screen.getByTestId("wizard-step-status")).toHaveTextContent(/^Backup created$/);
    expect(button("Next")).toHaveClass("btn-primary");
    expect(primaries()).toHaveLength(1);
  });

  it.each([3, 4, 5, 6, 7, 8, 9])(
    "has at most one primary button at the start of step %i (UA-094)",
    async (step) => {
      vi.mocked(wizardApi.detectStrategy).mockResolvedValue({
        proxy_available: false,
        strategy: "bmx_and_hosts",
        message: "",
      });
      openWizard(`${SETUP}${step}`);
      await act(async () => undefined);
      expect(primaries().length).toBeLessThanOrEqual(1);
      // no card in the card (UA-096)
      expect(
        document.querySelectorAll(".wizard-step .ui-card, .wizard-step .wz-card")
      ).toHaveLength(0);
    }
  );

  it("Next waits for permanent SSH and sends it once (UA-021, UA-022)", async () => {
    let done: (value: never) => void = () => undefined;
    vi.mocked(wizardApi.checkPorts).mockResolvedValue({ success: true, has_ssh: true } as never);
    vi.mocked(wizardApi.enablePermanentSsh).mockReturnValue(
      new Promise((resolve) => (done = resolve))
    );
    openWizard(`${SETUP}3`);
    await press(button("Check now"));
    await press(screen.getByRole("radio", { name: /Enable SSH permanently/ }));
    const next = button("Next");
    await press(next);
    await press(next);
    expect(next).toHaveTextContent("Saving …");
    expect(progress()).toBe("Step 2 of 8: Restart");
    await act(async () => done(undefined as never));
    expect(progress()).toBe("Step 3 of 8: Backup");
    expect(wizardApi.enablePermanentSsh).toHaveBeenCalledTimes(1);
  });
});

describe("permanent SSH: the wizard says only what it knows (UA-022)", () => {
  const choose = (name: RegExp) => press(screen.getByRole("radio", { name }));
  const PERMANENT = /Enable SSH permanently/;
  const open = async () => {
    vi.mocked(wizardApi.checkPorts).mockResolvedValue({ success: true, has_ssh: true } as never);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    openWizard(`${SETUP}3`);
    await press(button("Check now"));
  };

  it("an answer of OCT means that nothing was changed", async () => {
    const { ApiError } = await import("../../src/api/types");
    vi.mocked(wizardApi.enablePermanentSsh).mockRejectedValue(new ApiError("x", { status: 503 }));
    await open();
    await choose(PERMANENT);
    await press(button("Next"));
    expect(screen.getByText(/Nothing was changed/)).toBeInTheDocument();
    expect(button("Continue without permanent SSH")).toBeInTheDocument();
  });

  it("without an answer it is unknown, also after a later refusal", async () => {
    const { ApiError } = await import("../../src/api/types");
    vi.mocked(wizardApi.enablePermanentSsh)
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValue(new ApiError("x", { status: 503 }));
    await open();
    await choose(PERMANENT);
    await press(button("Next"));
    for (let i = 0; i < 2; i++) {
      expect(screen.getByText("Unknown whether SSH is permanent")).toBeInTheDocument();
      expect(screen.queryByText(/Nothing was changed/)).toBeNull();
      expect(screen.queryByRole("button", { name: /without permanent SSH/ })).toBeNull();
      if (i === 0) await press(button("Retry"));
    }
    await press(button("Continue"));
    expect(progress()).toBe("Step 3 of 8: Backup");
  });
});

describe("texts of the wizards", () => {
  const files = import.meta.glob<Record<string, unknown>>("../../src/i18n/locales/*.json", {
    eager: true,
    import: "default",
  });
  const texts = (value: unknown, path = ""): [string, string][] =>
    typeof value === "string"
      ? [[path, value]]
      : Object.entries(value as object).flatMap(([key, child]) =>
          texts(child, path ? `${path}.${key}` : key)
        );
  const locale = (name: string) => files[`../../src/i18n/locales/${name}.json`]!;
  const own = (name: string) =>
    texts(locale(name)).filter(([key]) => /^(?:setup|restore|deviceHeader)\./.test(key));

  it("have no emoji and no drawn triangles: icons are icons (UA-185)", () => {
    for (const path of Object.keys(files)) {
      const name = path.replace(/.*\/|\.json/g, "");
      expect(own(name).filter(([, text]) => /\p{Extended_Pictographic}|[▶▼]/u.test(text))).toEqual(
        []
      );
    }
  });

  it("the labels of the findings have at most three words in English and German (UA-183)", () => {
    const LABELS = [
      "setup.searchDevices",
      "setup.wizard.step5.btnApplyAgain",
      "setup.wizard.step6.btnModify",
      "setup.wizard.step6.btnModifyAgain",
      "setup.wizard.step7.btnPatchAgain",
      "setup.wizard.step8.btnSkip",
      "setup.wizard.step8.btnRunFullVerify",
      "setup.wizard.step8.btnReboot",
      "restore.verification.manual_confirm",
      "restore.execution.again",
    ];
    for (const name of ["en", "de"]) {
      const all = new Map(own(name));
      for (const key of LABELS)
        expect(all.get(key)?.split(" ").length, `${name} ${key}`).toBeLessThanOrEqual(3);
    }
  });
});

describe("stylesheets of the wizards", () => {
  const css = import.meta.glob<string>("../../src/components/wizard/*.css", {
    eager: true,
    query: "?raw",
    import: "default",
  });

  it("have no spinner of their own that ignores reduced motion (UA-181)", () => {
    for (const text of Object.values(css))
      expect(text).not.toMatch(/spinner-large|animation: spin/);
  });

  it("stay on the 4 px grid (UA-161)", () => {
    const off = Object.entries(css).flatMap(([file, text]) =>
      [
        ...text.matchAll(
          /(?<![\w-])(?:(?:row-|column-)?gap|padding[a-z-]*|margin[a-z-]*):[^;{}]*;/g
        ),
      ]
        .map((m) => m[0])
        .filter((rule) => /[\s(](?:6|10|14|18|30)px/.test(rule))
        .map((rule) => `${file}: ${rule}`)
    );
    expect(Object.keys(css).length).toBeGreaterThan(5);
    expect(off).toEqual([]);
  });
});
