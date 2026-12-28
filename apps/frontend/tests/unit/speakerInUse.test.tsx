/**
 * OCT refuses a change while a restore works on the speaker, and a restore while another change does (UA-039).
 * Every view that starts such an operation says why, shows nothing as done, sends nothing by itself and keeps Retry.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import type { Device } from "../../src/api/devices";
import DeviceInfoHeader from "../../src/components/wizard/DeviceInfoHeader";
import Step3 from "../../src/components/wizard/Step3PowerCycle";
import Step4 from "../../src/components/wizard/Step4Backup";
import Step5 from "../../src/components/wizard/Step5ConfigModification";
import Step6 from "../../src/components/wizard/Step6HostsModification";
import Step7 from "../../src/components/wizard/Step7NtpPatch";
import Step8 from "../../src/components/wizard/Step8Verification";
import { enablePermanentSsh } from "../../src/api/wizard";
import { WizardMemoryContext } from "../../src/hooks/useWizardState";
import { useRestartWait } from "../../src/hooks/useRestartWait";
import DeviceRestart from "../../src/pages/DeviceRestart";
import ServerBackups from "../../src/pages/ServerBackups";

vi.mock("react-router", async () => await vi.importActual("react-router"));
vi.mock("../../src/hooks/useRestartWait", () => ({
  useRestartWait: vi.fn(() => false),
  speakerAnswers: vi.fn(),
}));

const ID = "AABBCC112233";
const IP = "192.0.2.10";
const DEVICE = { device_id: ID, name: "Kitchen", model: "SoundTouch 10", ip: IP } as Device;
const RESTORE_RUNS = /being restored right now\. Nothing was changed\. Wait about 15 minutes/;
const CHANGE_RUNS = /Another change to this speaker is running.*The restore was not started/;

const BACKUP = {
  id: "20261207T120000Z",
  created_at: "2026-12-07T12:00:00+00:00",
  size: 46592,
  sha256: "a".repeat(64),
  file_count: 33,
};
const ANSWERS: Record<string, unknown> = {
  "/check-ports": { success: true, has_ssh: true, message: "" },
  "/server-info": { server_url: "http://192.0.2.1:7777", server_ip: "192.0.2.1" },
  "/detect-strategy": { proxy_available: false, strategy: "bmx_and_hosts", message: "" },
  "/validate-hostname": { resolvable: true, matches_expected: null, oct_reachable: true },
  "/api/devices": { count: 1, devices: [DEVICE] },
  [`/devices/${ID}/backups`]: [BACKUP],
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

let refused: { path: string; code: string };
let sent = 0;
let memory: Map<string, unknown>;

beforeEach(() => {
  sent = 0;
  memory = new Map();
  vi.mocked(useRestartWait).mockClear();
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (init?.method === "POST" && url.endsWith(refused.path)) {
        sent += 1;
        return Promise.resolve(
          json(409, { type: "conflict", status: 409, detail: "raw", code: refused.code })
        );
      }
      const known = Object.keys(ANSWERS).find((path) => url.endsWith(path));
      return Promise.resolve(known ? json(200, ANSWERS[known]) : json(404, { detail: "raw" }));
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

const show = (ui: ReactElement) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <WizardMemoryContext value={memory as never}>{ui}</WizardMemoryContext>
      </MemoryRouter>
    </QueryClientProvider>
  );
const press = async (element: Element) => {
  await act(async () => {
    fireEvent.click(element);
  });
};
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const nav = { onNext: vi.fn(), onPrevious: vi.fn() };
const step8 = (
  <Step8
    deviceIp={IP}
    deviceId={ID}
    deviceName="Kitchen"
    octIp="192.0.2.1"
    ntpServer={null}
    {...nav}
  />
);
const FINALIZED = { success: true, uuid: "1234567", sources_written: true };
const changed = vi.fn();

/** Every operation that shares the speaker: the page, what starts it and the request. */
const CHANGES: Record<
  string,
  { path: string; open: () => Promise<unknown>; start: string | RegExp }
> = {
  "step 3, permanent SSH": {
    path: "/ssh/enable-permanent",
    start: "Next",
    open: async () => {
      show(
        <Step3
          deviceIp={IP}
          onSSHDecision={async (make_permanent) => {
            await enablePermanentSsh({ device_id: ID, ip: IP, make_permanent });
            changed();
          }}
          onContinueWithoutSsh={changed}
          onPrevious={vi.fn()}
        />
      );
      await press(button(/Check now/));
      await press(screen.getByRole("radio", { name: /Enable SSH permanently/ }));
    },
  },
  "step 4, backup": {
    path: "/wizard/backup",
    start: /Create backup/i,
    open: async () =>
      show(
        <Step4
          deviceId={ID}
          deviceIp={IP}
          deviceName="Kitchen"
          onBackupComplete={changed}
          {...nav}
        />
      ),
  },
  "step 5, address": {
    path: "/wizard/modify-config",
    start: /Apply|Modify|Change/,
    open: async () => {
      await act(async () => {
        show(
          <Step5
            deviceId={ID}
            deviceIp={IP}
            octUrl="http://192.0.2.1:7777"
            onConfigModified={changed}
            {...nav}
          />
        );
      });
    },
  },
  "step 6, hosts": {
    path: "/wizard/modify-hosts",
    start: /Modify hosts file/i,
    open: async () =>
      show(
        <Step6 deviceId={ID} deviceIp={IP} octIp="192.0.2.1" onHostsModified={changed} {...nav} />
      ),
  },
  "step 7, time server": {
    path: "/wizard/patch-ntp",
    start: /NTP|Apply/,
    open: async () => show(<Step7 deviceIp={IP} onPatched={changed} {...nav} />),
  },
  "step 8, prepare": {
    path: "/wizard/finalize",
    start: /Run setup|Finalize|Start/i,
    open: async () => show(step8),
  },
  "step 8, restart": {
    path: "/wizard/reboot-device",
    start: /Restart|Reboot/i,
    open: async () => {
      memory.set("verify:phase", "done_finalize");
      memory.set("verify:finalize", FINALIZED);
      show(step8);
    },
  },
  "step 8, account": {
    path: "/wizard/pair-account",
    start: /verif|check/i,
    open: async () => {
      memory.set("verify:phase", "done_finalize");
      memory.set("verify:finalize", FINALIZED);
      memory.set("verify:reboot", "done");
      show(step8);
    },
  },
  "restart page": {
    path: `/devices/${ID}/reboot`,
    start: "Restart",
    open: async () =>
      render(
        <MemoryRouter initialEntries={[`/devices/${ID}/restart`]}>
          <Routes>
            <Route
              path="/devices/:deviceId/restart"
              element={<DeviceRestart devices={[DEVICE]} />}
            />
          </Routes>
        </MemoryRouter>
      ),
  },
};

/** Success boxes; earlier parts of a step keep theirs. */
const successes = () => document.querySelectorAll(".wz-result, .wz-status--success").length;
const expectNothingDone = (before: number) => {
  expect(changed).not.toHaveBeenCalled();
  expect(nav.onNext).not.toHaveBeenCalled();
  expect(successes()).toBe(before);
  expect(screen.queryByText(/Restarting|raw/)).toBeNull();
  expect(vi.mocked(useRestartWait).mock.calls.every(([active]) => !active)).toBe(true);
};

describe("a change while a restore works on the speaker", () => {
  beforeEach(() => {
    changed.mockClear();
    nav.onNext.mockClear();
  });

  it.each(Object.entries(CHANGES))("%s", async (_name, { path, open, start }) => {
    refused = { path, code: "restore_already_running" };
    await open();
    const before = successes();
    await press(button(start));

    expect(await screen.findByRole("alert")).toHaveTextContent(RESTORE_RUNS);
    expectNothingDone(before);
    expect(sent).toBe(1);

    // the button of the error box, or the action itself where the step keeps it
    await press(screen.queryByRole("button", { name: "Retry" }) ?? button(start));
    expect(sent).toBe(2);
    expect(await screen.findByRole("alert")).toHaveTextContent(RESTORE_RUNS);
  });

  it("restart in the header of the wizard", async () => {
    refused = { path: `/devices/${ID}/reboot`, code: "restore_already_running" };
    show(<DeviceInfoHeader device={DEVICE} />);
    const confirm = async () =>
      press(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Reboot device" }));
    await press(button("Reboot device"));
    await confirm();

    expect(await screen.findByRole("alert")).toHaveTextContent(RESTORE_RUNS);
    expect(screen.queryByText(/Restart command sent/)).toBeNull();
    await press(button("Retry"));
    await confirm();
    expect(sent).toBe(2);
  });

  it("a second refusal after a lost answer still says that permanent SSH is unknown", async () => {
    memory.set("power:sshLost", true);
    const { path, open } = CHANGES["step 3, permanent SSH"]!;
    refused = { path, code: "restore_already_running" };
    await open();
    await press(button("Next"));
    expect(await screen.findByRole("alert")).toHaveTextContent(RESTORE_RUNS);
    expect(screen.getByRole("alert")).not.toHaveTextContent(/was not enabled/);
  });
});

describe("the page of the server backups", () => {
  const status = () => screen.findByTestId("backup-status");

  beforeEach(async () => {
    vi.mocked(useRestartWait).mockClear();
    await act(async () => {
      show(<ServerBackups />);
    });
  });

  it("a backup is refused while a restore runs", async () => {
    refused = { path: "/backups", code: "restore_already_running" };
    await press(await screen.findByTestId("backup-create"));
    expect(await status()).toHaveTextContent(RESTORE_RUNS);
    expect(await status()).toHaveAttribute("role", "alert");
    expect(screen.queryByText("Backup created.")).toBeNull();
    await press(screen.getByTestId("backup-create"));
    expect(sent).toBe(2);
  });

  it.each([
    ["restore_already_running", RESTORE_RUNS],
    ["speaker_change_running", CHANGE_RUNS],
  ])("a restore is refused: %s", async (code, text) => {
    refused = { path: "/restore", code };
    await press(await screen.findByTestId("backup-restore"));
    await press(screen.getByTestId("confirm-dialog-confirm"));

    expect(await status()).toHaveTextContent(text);
    expect(await status()).not.toHaveTextContent(/failed|unknown/);
    expect(screen.queryByTestId("backup-restart")).toBeNull();
    expect(vi.mocked(useRestartWait).mock.calls.every(([active]) => !active)).toBe(true);
    expect(sent).toBe(1);
    expect(screen.getByTestId("backup-restore")).not.toHaveAttribute("aria-disabled");
  });
});
