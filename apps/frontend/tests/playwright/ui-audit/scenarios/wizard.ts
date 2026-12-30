/** Every step of the setup wizard and of the restore wizard, in every state. */
import { expect } from "@playwright/test";
import {
  FINALIZE_OK,
  HOSTS_OK,
  RESTORE_RESULT,
  VERIFY_ALL_PASSED,
  VERIFY_SOME_FAILED,
} from "../../../e2e/support/wizardMocks";
import {
  D1,
  D2,
  deviceList,
  DIAGNOSIS_GONE,
  DIAGNOSIS_OK,
  DIAGNOSIS_RESTORED,
  LONG_NAME,
  OK,
  problem,
  SCAN_OK,
  UNBROKEN_NAME,
} from "../fixtures";
import type { Area, Ctx, Mocks, Reply, Scenario } from "../types";
import { all, click, says, sees } from "./helpers";

type State = Omit<Scenario, "area" | "path" | "id"> & { path?: string };
const group =
  (area: Area, path: string) =>
  (states: Record<string, State>): Scenario[] =>
    Object.entries(states).map(([id, s]) => ({ path, ...s, id, area }));
const steps =
  (...parts: ((ctx: Ctx) => Promise<void>)[]) =>
  async (ctx: Ctx) => {
    for (const part of parts) await part(ctx);
  };
const wait = (seconds: number) => (ctx: Ctx) => ctx.advance(seconds);
const at = (step: number) => `/setup-wizard?deviceId=${D1.device_id}&step=${step}`;
const api = (name: string) => `POST /api/setup/wizard/${name}`;
const DIAGNOSE = "GET /api/diagnostics/devices/*";
/**
 * The next step slides in from the side. A click during the slide makes the browser scroll <main>
 * sideways to the button, and it stays there: end the slide first. It cannot simply be waited for:
 * framer-motion starts it at the app's clock, which is ahead of the browser's after an advance().
 */
const goOn = (button: string) => async (ctx: Ctx) => {
  await click(button)(ctx);
  for (let i = 0; i < 4; i++) {
    await ctx.page.waitForTimeout(80);
    await ctx.page.evaluate(() => {
      for (const a of document.getAnimations())
        if (a.effect?.getComputedTiming().iterations !== Infinity) a.finish();
    });
  }
};
const next = goOn(".wizard-btn-next");

const USB = "GET /api/setup/instructions/*";
const PORTS = api("check-ports");
const BACKUP = api("backup");
const CONFIG = api("modify-config");
const HOSTS = api("modify-hosts");
const NTP = api("patch-ntp");
const checkPorts = click(".power-cycle-check-btn");
const volumes = ["rootfs", "persistent", "update"].map((volume, i) => ({
  volume,
  path: `/media/sda1/backups/soundtouch-${D1.device_id}-20261020-${volume}.tgz`,
  size_mb: 60.5 / (i + 1),
  duration_seconds: 95 - i * 40,
}));
const BACKUP_OK: Reply = {
  json: {
    success: true,
    message: "ok",
    volumes,
    total_size_mb: 110.9,
    total_duration_seconds: 165,
  },
};
const CONFIG_OK: Reply = {
  json: {
    success: true,
    message: "ok",
    backup_path: "/media/sda1/backups/SoundTouchSdkPrivateCfg_backup_20261020_101500.xml.bak",
    diff:
      "- <margeServerUrl>https://streaming.bose.com</margeServerUrl>\n" +
      "+ <margeServerUrl>http://192.168.1.50:7778</margeServerUrl>",
    old_url: "https://streaming.bose.com",
    new_url: "http://192.168.1.50:7778",
  },
};
const validation = (more: Record<string, unknown>): Mocks => ({
  [api("validate-hostname")]: {
    json: {
      resolvable: true,
      resolved_ip: "192.168.1.50",
      matches_expected: true,
      oct_reachable: true,
      error: null,
      oct_error: null,
      ...more,
    },
  },
});
const setAddress =
  (value: string) =>
  async ({ page }: Ctx) =>
    page.locator("#oct-url").fill(value);
const modifyConfig = click(".config-modify-btn");
const hostname = steps(setAddress("http://opencloudtouch.local:7778"), modifyConfig);

/** Request outcomes that every action step shows in the same error box. */
const failures = {
  http: problem(500, "internal_error"),
  refused: { json: { success: false } },
} as const;
const actionStep = (
  name: string,
  step: number,
  url: string,
  button: string,
  error: string
): Record<string, State> => ({
  [`wizard-${name}-busy`]: {
    title: `Wizard, ${name}: action runs`,
    path: at(step),
    matrix: "compact",
    mocks: { [url]: "hang" },
    actions: click(button),
    ready: sees(`${button}[aria-busy="true"]`),
  },
  ...Object.fromEntries(
    Object.entries(failures).map(([kind, reply]): [string, State] => [
      `wizard-${name}-error-${kind}`,
      {
        title: `Wizard, ${name}: action failed (${kind})`,
        path: at(step),
        matrix: kind === "http" ? "full" : "compact",
        mocks: { [url]: reply },
        actions: click(button),
        ready: sees(error),
      },
    ])
  ),
});

const FINALIZE = api("finalize");
const finalized: Mocks = {
  [FINALIZE]: { json: FINALIZE_OK },
  [api("reboot-device")]: OK,
  [DIAGNOSE]: DIAGNOSIS_GONE,
  [api("pair-account")]: {
    json: { success: true, uuid: "1234567", had_uuid: true, message: "", error: null },
  },
};
const finalize = click(".finalize-section .btn-primary");
const reboot = steps(finalize, click(".reboot-btn"));
const rebooted = steps(reboot, sees(".reboot-status--waiting"), wait(4), async (ctx) => {
  ctx.mock({ [DIAGNOSE]: DIAGNOSIS_OK });
  await ctx.advance(8);
  await sees(".reboot-status--done")(ctx);
});
const verify = steps(rebooted, click(".verification-test-btn"));

const setup = group(
  "setup-wizard",
  at(2)
)({
  "wizard-usb": {
    title: "Wizard, USB stick",
    ready: sees(".usb-checklist"),
  },
  "wizard-usb-checked": {
    title: "Wizard, USB stick: all points ticked, long speaker name",
    matrix: "compact",
    mocks: { "GET /api/devices": deviceList([{ ...D1, name: LONG_NAME }, D2]) },
    actions: async ({ page }) => {
      await page.locator(".usb-checklist").waitFor();
      for (const box of await page.locator(".usb-checklist .ui-check").all()) await box.check();
    },
    ready: sees(".usb-checklist .ui-check:checked"),
  },
  "wizard-usb-unknown-model": {
    title: "Wizard, USB stick: no instructions for the model",
    matrix: "compact",
    mocks: { [USB]: problem(404, "not_found") },
    ready: sees(".usb-preparation"),
  },
  ...Object.fromEntries(
    ["windows", "macos"].map((platform): [string, State] => [
      `wizard-usb-${platform}`,
      {
        title: `Wizard, USB stick: instructions for ${platform}`,
        matrix: "compact",
        actions: async ({ page }) => {
          await page.locator("#usb-platform-select").selectOption(platform);
        },
        ready: async ({ page }) =>
          expect(page.locator("#usb-platform-select")).toHaveValue(platform),
      },
    ])
  ),
  "wizard-reboot-dialog": {
    title: "Wizard head: restart the speaker, confirmation",
    matrix: "compact",
    actions: click(".device-reboot"),
    ready: sees("dialog[open]"),
  },
  ...Object.fromEntries(
    (
      [
        ["sent", OK],
        ["error", problem(503, "device_unreachable")],
        ["in-use", problem(409, "restore_already_running")],
      ] as const
    ).map(([state, reply]): [string, State] => [
      `wizard-reboot-${state}`,
      {
        title: `Wizard head: restart ${state}`,
        matrix: "compact",
        mocks: { "POST /api/devices/*/reboot": reply },
        actions: steps(click(".device-reboot"), click('[data-testid="confirm-dialog-confirm"]')),
        ready: sees(`.device-info-header .wz-status--${state === "sent" ? "success" : "error"}`),
      },
    ])
  ),
  "wizard-power": {
    title: "Wizard, SSH access: not checked yet",
    path: at(3),
    ready: sees(".power-cycle-status.pending"),
  },
  "wizard-power-busy": {
    title: "Wizard, SSH access: check runs",
    path: at(3),
    matrix: "compact",
    mocks: { [PORTS]: "hang" },
    actions: checkPorts,
    ready: sees('.power-cycle-check-btn[aria-busy="true"]'),
  },
  "wizard-power-no-ssh": {
    title: "Wizard, SSH access: no SSH, help shown",
    path: at(3),
    mocks: {
      [PORTS]: { json: { success: false, message: "", has_ssh: false, has_telnet: false } },
    },
    actions: checkPorts,
    ready: sees(".power-cycle-troubleshooting"),
  },
  "wizard-power-error": {
    title: "Wizard, SSH access: check failed",
    path: at(3),
    matrix: "compact",
    mocks: { [PORTS]: problem(504) },
    actions: checkPorts,
    ready: sees(".power-cycle-status.error"),
  },
  "wizard-power-ok": {
    title: "Wizard, SSH access: works, choice made",
    path: at(3),
    mocks: { [PORTS]: { json: { success: true, message: "", has_ssh: true, has_telnet: true } } },
    actions: steps(checkPorts, click(".ssh-decision .wz-radio", 0)),
    ready: sees(".wz-radio--on"),
  },
  "wizard-power-manual": {
    title: "Wizard, SSH access: manual test with a terminal",
    path: at(3),
    actions: click(".ssh-manual-test-summary"),
    ready: sees(".ssh-hint-command"),
  },
  "wizard-power-putty": {
    title: "Wizard, SSH access: manual test with PuTTY",
    path: at(3),
    matrix: "compact",
    actions: steps(click(".ssh-manual-test-summary"), click(".ui-chip", 1)),
    ready: sees(".putty-instructions"),
  },
  "wizard-power-ssh-failed": {
    title: "Wizard, SSH access: permanent SSH could not be enabled",
    path: at(3),
    matrix: "compact",
    mocks: {
      [PORTS]: { json: { success: true, message: "", has_ssh: true, has_telnet: true } },
      "POST /api/setup/ssh/enable-permanent": problem(503),
    },
    actions: steps(checkPorts, click(".ssh-decision .wz-radio", 0), click(".wizard-btn-next")),
    ready: sees(".ssh-decision-error"),
  },
  "wizard-power-ssh-in-use": {
    title: "Wizard, SSH access: refused, a restore works on the speaker",
    path: at(3),
    mocks: {
      [PORTS]: { json: { success: true, message: "", has_ssh: true, has_telnet: true } },
      "POST /api/setup/ssh/enable-permanent": problem(409, "restore_already_running"),
    },
    actions: steps(checkPorts, click(".ssh-decision .wz-radio", 0), click(".wizard-btn-next")),
    ready: says(".ssh-decision-error", "errors.api.restore_already_running"),
  },
  "wizard-power-ssh-unknown": {
    title: "Wizard, SSH access: no answer, unknown whether SSH is permanent",
    path: at(3),
    matrix: "compact",
    mocks: {
      [PORTS]: { json: { success: true, message: "", has_ssh: true, has_telnet: true } },
      "POST /api/setup/ssh/enable-permanent": "abort",
    },
    actions: steps(checkPorts, click(".ssh-decision .wz-radio", 0), click(".wizard-btn-next")),
    ready: says(".ssh-decision-error", "setup.wizard.step3.sshSaveUnknown"),
  },
  "wizard-backup": { title: "Wizard, backup", path: at(4), ready: sees(".backup-create-btn") },
  ...actionStep("backup", 4, BACKUP, ".backup-create-btn", ".backup-error"),
  "wizard-backup-in-use": {
    title: "Wizard, backup: refused, a restore works on the speaker",
    path: at(4),
    mocks: { [BACKUP]: problem(409, "restore_already_running") },
    actions: click(".backup-create-btn"),
    ready: says(".backup-error", "errors.api.restore_already_running"),
  },
  "wizard-backup-done": {
    title: "Wizard, backup: three files saved",
    path: at(4),
    mocks: { [BACKUP]: BACKUP_OK },
    actions: click(".backup-create-btn"),
    ready: sees(".backup-file-item", 3),
  },
  "wizard-config": { title: "Wizard, address", path: at(5), ready: sees(".config-modify-btn") },
  "wizard-config-detecting": {
    title: "Wizard, address: connection is looked up",
    path: at(5),
    matrix: "compact",
    mocks: { "GET /api/setup/wizard/detect-strategy": "hang" },
    ready: sees(".config-detecting"),
  },
  "wizard-config-detection-failed": {
    title: "Wizard, address: connection could not be detected",
    path: at(5),
    matrix: "compact",
    mocks: { "GET /api/setup/wizard/detect-strategy": problem(500, "internal_error") },
    ready: sees(".config-detection-failed"),
  },
  "wizard-config-proxy": {
    title: "Wizard, address: HTTPS proxy found, nothing to do",
    path: at(5),
    matrix: "compact",
    mocks: {
      "GET /api/setup/wizard/detect-strategy": {
        json: { proxy_available: true, strategy: "hosts_only", message: "" },
      },
    },
    ready: sees(".config-proxy-hint"),
  },
  "wizard-config-invalid": {
    title: "Wizard, address: invalid input",
    path: at(5),
    matrix: "compact",
    actions: steps(setAddress("das ist keine adresse"), modifyConfig),
    ready: sees(".config-validation-error"),
  },
  "wizard-config-dns": {
    title: "Wizard, address: name cannot be resolved, go on anyway",
    path: at(5),
    mocks: validation({ resolvable: false, resolved_ip: null, matches_expected: null }),
    actions: hostname,
    ready: sees('[data-test="dns-warning"]'),
  },
  "wizard-config-dns-other": {
    title: "Wizard, address: name leads to another machine",
    path: at(5),
    matrix: "compact",
    mocks: validation({ resolved_ip: "10.0.0.9", matches_expected: false }),
    actions: hostname,
    ready: sees('[data-test="dns-warning"]'),
  },
  "wizard-config-unreachable": {
    title: "Wizard, address: OCT does not answer there",
    path: at(5),
    matrix: "compact",
    mocks: validation({ oct_reachable: false, oct_error: "Connection refused" }),
    actions: hostname,
    ready: sees('[data-test="dns-warning"]'),
  },
  ...actionStep("config", 5, CONFIG, ".config-modify-btn", ".config-error"),
  "wizard-config-done": {
    title: "Wizard, address: changed, differences open",
    path: at(5),
    mocks: { [CONFIG]: CONFIG_OK },
    actions: steps(modifyConfig, click(".config-diff-toggle")),
    ready: sees(".config-diff"),
  },
  "wizard-hosts": { title: "Wizard, hosts file", path: at(6), ready: sees(".hosts-modify-btn") },
  ...actionStep("hosts", 6, HOSTS, ".hosts-modify-btn", ".hosts-error"),
  "wizard-hosts-done": {
    title: "Wizard, hosts file: changed, differences open",
    path: at(6),
    mocks: { [HOSTS]: { json: HOSTS_OK } },
    actions: steps(click(".hosts-modify-btn"), click(".hosts-diff-toggle")),
    ready: sees("pre.hosts-diff"),
  },
  "wizard-ntp": { title: "Wizard, time server", path: at(7), ready: sees(".ntp-patch-btn") },
  ...actionStep("ntp", 7, NTP, ".ntp-patch-btn", ".ntp-error"),
  "wizard-ntp-done": {
    title: "Wizard, time server: changed",
    path: at(7),
    matrix: "compact",
    mocks: { [NTP]: { json: { success: true, message: "NTP server set to pool.ntp.org" } } },
    actions: click(".ntp-patch-btn"),
    ready: sees(".ntp-success"),
  },
  "wizard-verify": {
    title: "Wizard, finish: not started",
    path: at(8),
    ready: sees(".finalize-section"),
  },
  "wizard-verify-finalizing": {
    title: "Wizard, finish: account is being set up",
    path: at(8),
    matrix: "compact",
    mocks: { [FINALIZE]: "hang" },
    actions: finalize,
    ready: sees('.finalize-section [aria-busy="true"]'),
  },
  "wizard-verify-finalize-error": {
    title: "Wizard, finish: account cannot be set up",
    path: at(8),
    mocks: { [FINALIZE]: problem(500, "internal_error") },
    actions: finalize,
    ready: sees(".setup-error"),
  },
  "wizard-verify-finalized": {
    title: "Wizard, finish: set up with a warning, restart is next",
    path: at(8),
    mocks: {
      ...finalized,
      [FINALIZE]: {
        json: {
          ...FINALIZE_OK,
          uuid_source: "household",
          had_uuid: true,
          sources_created: true,
          language_error: "speaker did not answer",
        },
      },
    },
    actions: finalize,
    ready: all(sees(".reboot-btn"), sees(".verify-check-item.warning")),
  },
  "wizard-verify-waiting": {
    title: "Wizard, finish: waiting for the restart",
    path: at(8),
    mocks: finalized,
    actions: reboot,
    ready: sees(".reboot-status--waiting"),
  },
  "wizard-verify-reboot-error": {
    title: "Wizard, finish: restart cannot be sent",
    path: at(8),
    matrix: "compact",
    mocks: { ...finalized, [api("reboot-device")]: problem(503, "device_unreachable") },
    actions: reboot,
    ready: sees(".reboot-status--error"),
  },
  "wizard-verify-timeout": {
    title: "Wizard, finish: speaker does not come back",
    path: at(8),
    matrix: "compact",
    mocks: finalized,
    actions: steps(reboot, sees(".reboot-status--waiting"), wait(245)),
    ready: sees(".reboot-section .wz-status--warning"),
  },
  "wizard-verify-back": {
    title: "Wizard, finish: speaker is back, check is next",
    path: at(8),
    matrix: "compact",
    mocks: finalized,
    actions: rebooted,
    ready: sees(".verification-test-btn"),
  },
  "wizard-verify-pairing": {
    title: "Wizard, finish: speaker is being coupled",
    path: at(8),
    matrix: "compact",
    mocks: { ...finalized, [api("pair-account")]: "hang" },
    actions: verify,
    ready: sees(".verify-status"),
  },
  "wizard-verify-pair-error": {
    title: "Wizard, finish: speaker cannot be coupled",
    path: at(8),
    matrix: "compact",
    mocks: { ...finalized, [api("pair-account")]: problem(503, "device_unreachable") },
    actions: verify,
    ready: sees(".setup-error"),
  },
  "wizard-verify-redirects": {
    title: "Wizard, finish: with HTTPS proxy, the redirect test fails",
    path: at(5),
    matrix: "compact",
    mocks: {
      ...finalized,
      "GET /api/setup/wizard/detect-strategy": {
        json: { proxy_available: true, strategy: "hosts_only", message: "" },
      },
      [HOSTS]: { json: HOSTS_OK },
      [api("verify-setup")]: { json: VERIFY_ALL_PASSED },
      [api("verify-redirect")]: problem(504),
    },
    actions: steps(
      sees(".config-proxy-hint"),
      next,
      click(".hosts-modify-btn"),
      next,
      goOn(".wizard-btn-skip"),
      verify
    ),
    ready: all(sees(".verification-results"), sees(".verification-failed")),
  },
  "wizard-verify-checking": {
    title: "Wizard, finish: check runs",
    path: at(8),
    matrix: "compact",
    mocks: { ...finalized, [api("verify-setup")]: "hang" },
    actions: verify,
    ready: sees(".verify-status"),
  },
  "wizard-verify-passed": {
    title: "Wizard, finish: everything passed",
    path: at(8),
    mocks: { ...finalized, [api("verify-setup")]: { json: VERIFY_ALL_PASSED } },
    actions: verify,
    ready: sees(".verification-success"),
  },
  "wizard-verify-failed": {
    title: "Wizard, finish: some checks failed",
    path: at(8),
    mocks: { ...finalized, [api("verify-setup")]: { json: VERIFY_SOME_FAILED } },
    actions: verify,
    ready: sees(".verification-failed"),
  },
  "wizard-done-not-saved": {
    title: "Wizard: summary, result not saved",
    path: at(9),
    matrix: "compact",
    mocks: { [api("complete")]: problem(500, "internal_error") },
    actions: click(".wizard-btn-next"),
    ready: sees(".wz-status--error"),
  },
  "wizard-unknown-speaker": {
    title: "Wizard: link to a speaker that is not known",
    path: "/setup-wizard?deviceId=UNKNOWN",
    matrix: "compact",
    ready: sees(".setup-wizard-page .ui-state"),
  },
  "wizard-done": {
    title: "Wizard: summary",
    path: at(9),
    ready: sees(".wz-sum-list"),
  },
  "wizard-done-everything": {
    title: "Wizard: summary after a complete run",
    path: at(3),
    mocks: {
      ...finalized,
      [PORTS]: { json: { success: true, message: "", has_ssh: true, has_telnet: true } },
      "POST /api/setup/ssh/enable-permanent": OK,
      [BACKUP]: BACKUP_OK,
      [CONFIG]: CONFIG_OK,
      [NTP]: { json: { success: true, message: "ok" } },
      [FINALIZE]: { json: { ...FINALIZE_OK, sources_created: true, language_changed: true } },
      [api("verify-setup")]: { json: VERIFY_ALL_PASSED },
      [api("verify-redirect")]: {
        json: {
          success: true,
          resolved_ip: "192.168.1.50",
          expected_ip: "192.168.1.50",
          matches_expected: true,
          message: "ok",
        },
      },
      [api("complete")]: OK,
    },
    actions: steps(
      checkPorts,
      click(".ssh-decision .wz-radio", 0),
      next,
      click(".backup-create-btn"),
      next,
      modifyConfig,
      next,
      // without a proxy the hosts step is skipped
      click(".ntp-patch-btn"),
      next,
      verify,
      sees(".verification-success"),
      next
    ),
    ready: sees(".wz-sum-list .wz-mono"),
  },
});

/* ---------- restore ---------- */

const SCAN = api("scan-backups");
const RUN = api("restore-wizard");
const confirm = click('[data-testid="confirm-dialog-confirm"]');
const clean = steps(click(".wz-radio", 0), next, confirm);
const fromBackup = steps(click(".wz-radio", 1), next);
const restored: Mocks = { [RUN]: { json: RESTORE_RESULT }, [DIAGNOSE]: DIAGNOSIS_RESTORED };
const partial = {
  ...RESTORE_RESULT,
  success: false,
  steps: RESTORE_RESULT.steps.map((s) =>
    s.name === "hosts"
      ? {
          ...s,
          status: "failed",
          message_code: "hosts_restore_failed",
          message_params: { error: "Read-only file system" },
        }
      : s
  ),
};
const scanned = (more: Partial<typeof SCAN_OK> | Record<string, unknown>): Mocks => ({
  [SCAN]: { json: { ...SCAN_OK, ...more } },
});
const set = (backup_date: string | null, status = "ok", more: Record<string, unknown> = {}) => ({
  ...SCAN_OK.selected_set,
  backup_date,
  files: SCAN_OK.selected_set.files.map((f) => ({ ...f, backup_date, validation_status: status })),
  ...more,
});
const toCheck = steps(clean, sees(".restore-execution__success"), next);
const speaker = (connection_state: string) => (ctx: Ctx) =>
  ctx.emit("connection", { device_id: D1.device_id, connection_state });
const cameBack = steps(
  toCheck,
  sees('[data-phase="waiting_offline"]'),
  speaker("reconnecting"),
  speaker("connected")
);
const phase = (name: string) => sees(`.restore-verification__state[data-phase="${name}"]`);

const restore = group(
  "restore-wizard",
  `/setup-wizard?deviceId=${D1.device_id}&mode=restore`
)({
  "restore-choice": {
    title: "Restore: choose the way",
    ready: sees(".wz-radio", 2),
  },
  "restore-choice-last": {
    title: "Restore: choose the way, last run was interrupted",
    matrix: "compact",
    mocks: {
      "GET /api/devices": deviceList([{ ...D1, name: UNBROKEN_NAME }, D2]),
      "GET /api/wizard/audit-log": {
        json: {
          entries: [
            {
              device_id: D1.device_id,
              timestamp: "2026-10-20T10:00:00Z",
              category: "restore_operation",
              event: "started",
              step: 1,
              detail: null,
            },
          ],
        },
      },
    },
    ready: sees(".restore-choice__last"),
  },
  "restore-confirm": {
    title: "Restore: question before the clean restore",
    actions: steps(click(".wz-radio", 0), next),
    ready: sees("dialog[open]"),
  },
  "restore-scan-busy": {
    title: "Restore: stick is searched",
    matrix: "compact",
    mocks: { [SCAN]: "hang" },
    actions: fromBackup,
    ready: sees(".backup-scan__loading"),
  },
  "restore-scan-single": {
    title: "Restore: one backup found",
    actions: fromBackup,
    ready: sees(".backup-scan__result"),
  },
  "restore-scan-many": {
    title: "Restore: several backups, old format, date only, unusable",
    mocks: scanned({
      all_sets: [
        set("20261020-101500"),
        set("20260901"),
        set("20250101-080000", "ok", { is_legacy: true }),
        set("20240101-080000", "invalid"),
        set(null),
      ],
    }),
    actions: fromBackup,
    ready: sees(".wz-radio--off, .wz-radio-reason"),
  },
  "restore-scan-unusable": {
    title: "Restore: only unusable backups",
    matrix: "compact",
    mocks: scanned({ selected_set: set("20240101-080000", "invalid"), all_sets: [] }),
    actions: fromBackup,
    ready: says("main", "restore.backup_scan.noneUsableTitle"),
  },
  "restore-scan-no-usb": {
    title: "Restore: no stick",
    mocks: scanned({ usb_mounted: false, selected_set: null, all_sets: [] }),
    actions: fromBackup,
    ready: sees(".backup-scan__warning .btn"),
  },
  "restore-scan-nothing": {
    title: "Restore: stick without backups",
    matrix: "compact",
    mocks: scanned({ selected_set: null, all_sets: [], error: "No backup files found" }),
    actions: fromBackup,
    ready: sees(".backup-scan__warning"),
  },
  "restore-scan-error": {
    title: "Restore: search failed",
    matrix: "compact",
    mocks: { [SCAN]: problem(503, "device_unreachable") },
    actions: fromBackup,
    ready: sees(".backup-scan__error"),
  },
  "restore-running": {
    title: "Restore runs",
    mocks: { [RUN]: "hang" },
    actions: clean,
    ready: sees(".restore-execution__progress"),
  },
  "restore-run-done": {
    title: "Restore finished with a skipped and a failed part",
    mocks: restored,
    actions: clean,
    ready: sees(".restore-execution__success"),
  },
  "restore-run-failed": {
    title: "Restore failed in one part",
    mocks: { [RUN]: { json: partial } },
    actions: clean,
    ready: sees(".restore-execution__failed"),
  },
  "restore-run-error": {
    title: "Restore could not run",
    matrix: "compact",
    mocks: { [RUN]: problem(503, "device_unreachable") },
    actions: clean,
    ready: sees(".restore-execution__error"),
  },
  "restore-run-lost": {
    title: "Restore: connection lost, result unknown",
    mocks: { [RUN]: "abort" },
    actions: clean,
    ready: sees(".restore-execution__lost"),
  },
  "restore-run-lost-again": {
    title: "Restore: question before it is sent again after a lost connection",
    matrix: "compact",
    mocks: { [RUN]: "abort" },
    actions: steps(clean, click(".restore-execution__lost .btn")),
    ready: sees("dialog[open]"),
  },
  "restore-run-already": {
    title: "Restore: another restore of the speaker already runs",
    mocks: { [RUN]: problem(409, "restore_already_running") },
    actions: clean,
    ready: sees(".restore-execution__already"),
  },
  "restore-run-not-started": {
    title: "Restore: not started, another change of the speaker runs",
    mocks: { [RUN]: problem(409, "speaker_change_running") },
    actions: clean,
    ready: says(".restore-execution__busy", "errors.api.speaker_change_running"),
  },
  "restore-check-waiting": {
    title: "Restore: waiting for the restart",
    mocks: restored,
    actions: toCheck,
    ready: phase("waiting_offline"),
  },
  "restore-check-back": {
    title: "Restore: speaker restarted, waiting for the connection",
    matrix: "compact",
    mocks: restored,
    actions: steps(toCheck, phase("waiting_offline"), speaker("reconnecting")),
    ready: phase("waiting_online"),
  },
  "restore-check-verifying": {
    title: "Restore: result is checked",
    matrix: "compact",
    mocks: { ...restored, [DIAGNOSE]: "hang" },
    actions: cameBack,
    ready: phase("verifying"),
  },
  "restore-check-ok": {
    title: "Restore: confirmed",
    matrix: "compact",
    mocks: restored,
    actions: cameBack,
    ready: phase("succeeded"),
  },
  "restore-check-failed": {
    title: "Restore: speaker still uses OCT",
    matrix: "compact",
    mocks: { ...restored, [DIAGNOSE]: DIAGNOSIS_OK },
    actions: cameBack,
    ready: phase("failed"),
  },
  "restore-check-unknown": {
    title: "Restore: outcome unknown after 4 minutes",
    mocks: { ...restored, [DIAGNOSE]: DIAGNOSIS_GONE },
    actions: steps(toCheck, phase("waiting_offline"), wait(245)),
    ready: phase("outcome_unknown"),
  },
  "restore-complete-unknown": {
    title: "Restore: summary without a confirmation",
    matrix: "compact",
    mocks: { ...restored, [DIAGNOSE]: DIAGNOSIS_OK },
    actions: steps(cameBack, phase("failed"), click(".restore-verification__state .btn")),
    ready: sees(".restore-completion .wz-status--warning"),
  },
  "restore-complete": {
    title: "Restore: summary",
    mocks: restored,
    actions: steps(cameBack, phase("succeeded"), next),
    ready: sees(".restore-completion"),
  },
});

const combinations = group(
  "combinations",
  at(4)
)({
  "combo-wizard-error-stream-lost": {
    title: "Wizard: failed backup while the live connection is lost",
    mocks: { [BACKUP]: problem(500, "internal_error") },
    actions: steps(click(".backup-create-btn"), sees(".backup-error"), (ctx) => ctx.dropStream()),
    ready: all(sees(".conn-banner"), sees(".backup-error")),
  },
});

export const wizardScenarios = [...setup, ...restore, ...combinations];
