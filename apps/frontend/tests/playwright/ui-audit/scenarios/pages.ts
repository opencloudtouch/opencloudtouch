/** Zones, stereo pairs, alarms, settings, speaker settings and the system pages. */
import { expect } from "@playwright/test";
import type { StereoPairOperation } from "../../../../src/api/stereoPairs";
import {
  alarm,
  alarmList,
  backup,
  D1,
  D2,
  D3,
  D4,
  D5,
  deviceList,
  devices,
  DIAGNOSIS_ALL,
  DIAGNOSIS_GONE,
  diagnosis,
  diagnostics,
  HEALTH,
  LONG_NAME,
  now,
  OK,
  pair,
  PAIR_ID,
  PAIR_LEFT,
  PAIR_RIGHT,
  problem,
  searchSetting,
  SPEAKER_FULL,
  st10,
  STANDBY,
  UNBROKEN_NAME,
  zone,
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
const dialog = "dialog[open]";
const confirmDialog = click('[data-testid="confirm-dialog-confirm"]');
const DEVICES = "GET /api/devices";
const ZONES = "GET /api/zones";
const oneZone: Mocks = { [ZONES]: { json: [zone([D1, D2, D3])] }, [DEVICES]: deviceList(devices) };

/* ---------- zones ---------- */

const pick =
  (...nth: number[]) =>
  async ({ page }: Ctx) => {
    await page.locator(".mr-dev").first().waitFor();
    for (const n of nth) await page.locator(".mr-dev-check:not(:disabled)").nth(n).check();
  };
const zones = group(
  "multiroom",
  "/multiroom"
)({
  "zones-loading": {
    title: "Zones load",
    matrix: "compact",
    mocks: { [ZONES]: "hang" },
    ready: says("main", "multiroom.loadingZones"),
  },
  "zones-error": {
    title: "Zones cannot be loaded",
    matrix: "compact",
    mocks: { [ZONES]: problem(500, "internal_error") },
    actions: wait(2),
    ready: says("main", "multiroom.errorLoading"),
  },
  "zones-none": {
    title: "No zone yet",
    ready: says("main", "multiroom.noActiveZones"),
  },
  "zones-one": {
    title: "One zone with three of twelve speakers",
    mocks: oneZone,
    ready: sees(".zn-member", 3),
  },
  "zones-long": {
    title: "Two zones, long names, one in standby",
    mocks: {
      [DEVICES]: deviceList([
        { ...D1, name: LONG_NAME },
        { ...D2, name: UNBROKEN_NAME },
        D3,
        { ...D4, name: LONG_NAME },
        D5,
      ]),
      [ZONES]: {
        json: [
          zone([
            { ...D1, name: LONG_NAME },
            { ...D2, name: UNBROKEN_NAME },
          ]),
          zone([D3, { ...D4, name: LONG_NAME }]),
        ],
      },
      [`GET /api/devices/${D3.device_id}/now-playing`]: now(STANDBY),
    },
    ready: sees(".zn", 2),
  },
  "zones-select-one": {
    title: "One speaker chosen: bar asks for a second",
    matrix: "compact",
    mocks: oneZone,
    actions: pick(0),
    ready: sees(".mr-bar"),
  },
  "zones-select-many": {
    title: "Four speakers chosen: pinned bar with the action",
    mocks: { ...oneZone, [ZONES]: { json: [] } },
    actions: pick(0, 1, 4, 11),
    ready: all(sees(".mr-bar"), sees(".mr-star")),
  },
  "zones-creating": {
    title: "Zone is being created",
    matrix: "compact",
    mocks: { "POST /api/zones": "hang" },
    actions: steps(pick(0, 1), click(".mr-bar .btn-primary")),
    ready: sees(".mr-bar .ui-spin"),
  },
  "zones-create-error": {
    title: "Zone cannot be created: toast",
    mocks: { "POST /api/zones": problem(409, "zone_master_plays_local") },
    actions: steps(pick(0, 1), click(".mr-bar .btn-primary")),
    ready: sees(".toast-error"),
  },
  "zones-created": {
    title: "Zone created: toast",
    matrix: "compact",
    mocks: { "POST /api/zones": { json: zone([D1, D2]) } },
    actions: steps(pick(0, 1), async (ctx) => {
      ctx.mock({ [ZONES]: { json: [zone([D1, D2])] } });
      await click(".mr-bar .btn-primary")(ctx);
    }),
    ready: says(".toast-success", "multiroom.zoneCreated"),
  },
  "zones-edit": {
    title: "Change a zone: members marked, bar with two actions",
    mocks: oneZone,
    actions: click(".zn-actions .btn-secondary"),
    ready: sees(".mr-bar-actions .btn", 2),
  },
  "zones-rename": {
    title: "Rename a zone",
    matrix: "compact",
    mocks: oneZone,
    actions: click(".zn .dne-btn"),
    ready: sees(".zn .dne-input"),
  },
  "zones-dissolve": {
    title: "Dissolve a zone: confirmation",
    mocks: oneZone,
    actions: click(".zn .btn-danger-outline"),
    ready: sees('dialog[role="alertdialog"]'),
  },
  "zones-dissolve-error": {
    title: "Zone cannot be dissolved: toast",
    matrix: "compact",
    mocks: { ...oneZone, "DELETE /api/zones/*": problem(503, "device_unreachable") },
    actions: steps(click(".zn .btn-danger-outline"), confirmDialog),
    ready: sees(".toast-error"),
  },
  "zones-stale": {
    title: "Speakers not seen for days",
    matrix: "compact",
    mocks: {
      [DEVICES]: deviceList(devices.map((d) => ({ ...d, last_seen: "2026-10-01T10:00:00Z" }))),
    },
    ready: sees(".mr-dev--stale"),
  },
});

/* ---------- stereo pairs ---------- */

const PAIRS = "GET /api/stereo-pairs";
const free: Mocks = { [DEVICES]: deviceList([st10(D1), st10({ ...D2, name: LONG_NAME }), D3]) };
const withPair = (more: Parameters<typeof pair>[0] = {}): Mocks => ({
  [DEVICES]: deviceList([PAIR_LEFT, PAIR_RIGHT, st10(D4), st10(D5)]),
  [PAIRS]: { json: [pair(more)] },
});
const OPERATION = "GET /api/stereo-pairs/operations/*";
const operation = (state: StereoPairOperation["state"], done: number, code?: string): Reply => ({
  json: {
    state,
    steps: (["preflight", "create_left", "create_right", "verify"] as const).map((key, i) => ({
      key,
      state: i < done ? "done" : i > done ? "waiting" : state === "running" ? "running" : "failed",
    })),
    pair: state === "succeeded" ? pair() : null,
    warnings: [],
    error: code ? { code, message: "Backend text" } : null,
  } satisfies StereoPairOperation,
});
const chooseTwo = steps(click(".sp-create"), async ({ page }) => {
  await page.locator(".sp-pick input:not(:disabled)").nth(0).check();
  await page.locator(".sp-pick input:not(:disabled)").nth(1).check();
});
const toSides = steps(chooseTwo, click(`${dialog} .dlg-actions .btn-primary`));
const create = steps(toSides, click(`${dialog} .dlg-actions .btn-primary`));
const creating = (reply: Reply): Mocks => ({
  ...free,
  "POST /api/stereo-pairs": { json: { operation_id: "op1" }, status: 202 },
  [OPERATION]: reply,
});
const PAIR_ERRORS = [
  "stereo_pair_device_not_capable",
  "stereo_pair_device_not_provisioned",
  "stereo_pair_device_in_zone",
  "stereo_pair_device_in_pair",
  "stereo_pair_device_unreachable",
  "stereo_pair_marge_failed",
  "stereo_pair_verification_failed",
];
const stereo = group(
  "stereo",
  "/multiroom"
)({
  "stereo-loading": {
    title: "Stereo pairs load",
    matrix: "compact",
    mocks: { ...free, [PAIRS]: "hang" },
    ready: says(".sp", "stereo.loading"),
  },
  "stereo-error": {
    title: "Stereo pairs cannot be loaded",
    matrix: "compact",
    mocks: { ...free, [PAIRS]: problem(500, "internal_error") },
    actions: wait(2),
    ready: says(".sp", "stereo.errorLoading"),
  },
  "stereo-empty-one": {
    title: "Only one speaker can form a pair, and it is not set up",
    matrix: "compact",
    mocks: { [DEVICES]: deviceList([st10(D1, "not_provisioned"), D2]) },
    ready: sees('[data-test="stereo-empty-one"]'),
  },
  "stereo-empty-setup": {
    title: "Two suitable speakers, not set up yet",
    matrix: "compact",
    mocks: { [DEVICES]: deviceList([st10(D1, "not_provisioned"), st10(D2, "not_provisioned")]) },
    ready: all(sees('[data-test="stereo-empty-setup"]'), sees(".sp-wizard")),
  },
  "stereo-empty-ready": {
    title: "Two suitable speakers, no pair yet",
    matrix: "compact",
    mocks: free,
    ready: sees('[data-test="stereo-empty-ready"]'),
  },
  "stereo-active": {
    title: "Active pair",
    mocks: withPair(),
    ready: sees(".sp-card--active"),
  },
  "stereo-degraded": {
    title: "Imported pair, one speaker offline, only half coupled",
    mocks: withPair({
      name: LONG_NAME,
      status: "degraded",
      source: "device",
      members: pair().members.map((m, i) => ({ ...m, reachable: i === 0, name: LONG_NAME })),
    }),
    ready: sees(".sp-degraded"),
  },
  "stereo-offline": {
    title: "Active pair, one speaker offline",
    matrix: "compact",
    mocks: withPair({ members: pair().members.map((m, i) => ({ ...m, reachable: i === 0 })) }),
    ready: sees(".sp-member--offline"),
  },
  "stereo-creating": {
    title: "A pair is being created on the server",
    matrix: "compact",
    mocks: withPair({ status: "creating" }),
    ready: sees(".sp-creating"),
  },
  "stereo-rename": {
    title: "Rename the pair",
    matrix: "compact",
    mocks: withPair(),
    actions: click(".sp-card .dne-btn"),
    ready: sees(".sp-card .dne-input"),
  },
  "stereo-dissolve": {
    title: "Dissolve the pair: confirmation",
    matrix: "compact",
    mocks: withPair(),
    actions: click(".sp-card .btn-danger-outline"),
    ready: says(dialog, "stereo.confirmDissolveTitle"),
  },
  "stereo-repair-error": {
    title: "The pair cannot be repaired: toast",
    matrix: "compact",
    mocks: {
      ...withPair({ status: "degraded" }),
      [`POST /api/stereo-pairs/${PAIR_ID}/repair`]: problem(503, "device_unreachable"),
    },
    actions: steps(click(".sp-card .zn-actions .btn"), confirmDialog),
    ready: sees(".toast-error"),
  },
  "stereo-dialog-pick": {
    title: "Create a pair, step 1: speakers with every reason against them",
    mocks: {
      [DEVICES]: deviceList([
        st10(D1),
        st10({ ...D2, name: LONG_NAME }),
        st10(D3, "offline"),
        st10(D4, "in_zone"),
        st10(D5, "not_provisioned"),
        { ...PAIR_LEFT, device_id: devices[5]!.device_id },
      ]),
    },
    actions: chooseTwo,
    ready: all(sees(`${dialog} .sp-pick`), sees(".sp-wizard-link")),
  },
  "stereo-dialog-sides": {
    title: "Create a pair, step 2: sides, different firmware",
    mocks: {
      [DEVICES]: deviceList([st10(D1), { ...st10(D2), name: LONG_NAME, firmware_version: "26.1" }]),
    },
    actions: toSides,
    ready: sees(`${dialog} .sp-slot`, 2),
  },
  "stereo-dialog-running": {
    title: "Create a pair, step 3: running",
    mocks: creating(operation("running", 1)),
    actions: create,
    ready: sees(".sp-op--running"),
  },
  "stereo-dialog-done": {
    title: "Create a pair: succeeded",
    matrix: "compact",
    mocks: creating(operation("succeeded", 4)),
    actions: create,
    ready: says(dialog, "stereo.dlg.done"),
  },
  "stereo-dialog-degraded": {
    title: "Create a pair: only one speaker is coupled, repair offered",
    mocks: creating(operation("failed", 2, "stereo_pair_degraded")),
    actions: steps(toSides, async (ctx) => {
      ctx.mock({
        [PAIRS]: {
          json: [
            pair({
              status: "degraded",
              members: [
                { device_id: D1.device_id, name: D1.name, role: "LEFT", reachable: true },
                { device_id: D2.device_id, name: LONG_NAME, role: "RIGHT", reachable: true },
              ],
            }),
          ],
        },
      });
      await click(`${dialog} .dlg-actions .btn-primary`)(ctx);
    }),
    ready: says(dialog, "stereo.degradedTitle"),
  },
  ...Object.fromEntries(
    PAIR_ERRORS.map((code): [string, State] => [
      `stereo-dialog-failed-${code.replace("stereo_pair_", "")}`,
      {
        title: `Create a pair: failed (${code})`,
        matrix: "compact",
        mocks: creating(operation("failed", 0, code)),
        actions: create,
        ready: says(dialog, `stereo.err.${code}`),
      },
    ])
  ),
  "stereo-background-failed": {
    title: "Creation goes on in the background and fails: toast with details",
    matrix: "compact",
    mocks: creating(operation("running", 1)),
    actions: steps(create, sees(".sp-op--running"), async (ctx) => {
      await click(`${dialog} .dlg-actions .btn`)(ctx);
      ctx.mock({ [OPERATION]: operation("failed", 1, "stereo_pair_marge_failed") });
      await ctx.advance(3);
    }),
    ready: says(".toast-error", "stereo.toast.createFailed"),
  },
});

/* ---------- alarms ---------- */

const ALARMS = "GET /api/alarms";
const row = (id: string) => click(`[data-testid="alarm-row-${id}"]`);
const editor = (id: string) => sees(`[data-testid="${id}"]`);
const alarms = group(
  "alarms",
  "/alarms"
)({
  "alarms-loading": {
    title: "Alarms load",
    matrix: "compact",
    mocks: { [ALARMS]: "hang" },
    ready: says("main", "alarms.loading"),
  },
  "alarms-error": {
    title: "Alarms cannot be loaded",
    matrix: "compact",
    mocks: { [ALARMS]: problem(500, "internal_error") },
    actions: wait(2),
    ready: says("main", "alarms.loadError"),
  },
  "alarms-empty": {
    title: "No alarm",
    mocks: { [ALARMS]: alarmList([]) },
    ready: editor("alarm-empty"),
  },
  "alarms-list": {
    title:
      "Alarms with every result: played, partly, failed, no playback, running, never, off, once",
    mocks: {
      [DEVICES]: deviceList([{ ...D1, name: LONG_NAME }, D2, D3]),
      [ALARMS]: alarmList([
        alarm(1),
        alarm(2, {
          device_ids: [D1.device_id, D2.device_id, D3.device_id],
          days: [5, 6],
          duration: null,
          last_result: "partial",
          last_results: [
            { device_id: D1.device_id, result: "played" },
            { device_id: D2.device_id, result: "no_playback" },
            { device_id: D3.device_id, result: "failed" },
          ],
        }),
        alarm(3, { last_result: "failed", enabled: false, raise_volume: false }),
        alarm(4, { last_result: "no_playback", days: [] }),
        alarm(5, { last_result: null }),
        alarm(6, {
          last_run_at: null,
          last_result: null,
          time_zone: null,
          days: [0, 1, 2, 3, 4, 5, 6],
        }),
      ]),
    },
    ready: sees('[data-testid="alarm-item"]', 6),
  },
  "alarms-switched": {
    title: "Alarm switched off: status line",
    matrix: "compact",
    mocks: { "PUT /api/alarms/*": { json: alarm(1, { enabled: false }) } },
    actions: click('[data-testid="alarm-enabled"]'),
    ready: editor("alarm-status"),
  },
  "alarms-switch-error": {
    title: "Alarm cannot be switched",
    matrix: "compact",
    mocks: { "PUT /api/alarms/*": problem(500, "internal_error") },
    actions: click('[data-testid="alarm-enabled"]'),
    ready: sees('main [role="alert"]'),
  },
  "alarms-new": {
    title: "New alarm: all rows closed",
    path: "/alarms/new",
    ready: editor("alarm-form"),
  },
  "alarms-new-repeat": {
    title: "New alarm: days chosen one by one, none yet",
    path: "/alarms/new",
    actions: steps(
      row("repeat"),
      click('[data-testid="alarm-repeat-custom"]'),
      async ({ page }) => {
        for (const day of await page.locator('.al-chip--btn[aria-pressed="true"]').all())
          await page
            .locator('.al-chip--btn[aria-pressed="true"]')
            .first()
            .click()
            .then(() => day);
      }
    ),
    ready: all(sees('[data-testid="alarm-day-0"]'), says("main", "alarms.daysRequired")),
  },
  "alarms-new-speakers": {
    title: "New alarm: speakers open, one offline and chosen, long names",
    path: `/alarms/new?device=${D1.device_id}`,
    mocks: {
      [DEVICES]: deviceList([
        { ...D1, name: LONG_NAME },
        { ...D2, name: UNBROKEN_NAME },
        ...devices.slice(2),
      ]),
      "GET /api/devices/*/now-playing": problem(503, "device_unreachable"),
    },
    actions: steps(
      click('a[href^="/?"], a[href="/"]'),
      wait(2),
      click('a[href^="/alarms"]'),
      click('[data-testid="alarm-add"]'),
      row("speakers")
    ),
    ready: sees(`[data-testid="alarm-device-${D2.device_id}"]`),
  },
  "alarms-new-no-speaker": {
    title: "New alarm: no speaker chosen",
    path: `/alarms/new?device=${D1.device_id}`,
    matrix: "compact",
    actions: steps(row("speakers"), click(`[data-testid="alarm-device-${D1.device_id}"]`)),
    ready: says("main", "alarms.speakerRequired"),
  },
  "alarms-new-preset": {
    title: "New alarm for two speakers: preset row open",
    path: `/alarms/new?device=${D1.device_id}`,
    actions: steps(
      row("speakers"),
      click(`[data-testid="alarm-device-${D2.device_id}"]`),
      row("preset")
    ),
    ready: editor("alarm-preset-6"),
  },
  "alarms-new-duration": {
    title: "New alarm: duration row open",
    path: "/alarms/new",
    actions: row("duration"),
    ready: editor("alarm-duration-none"),
  },
  "alarms-saving": {
    title: "Alarm is being saved",
    path: "/alarms/new",
    matrix: "compact",
    mocks: { "POST /api/alarms": "hang" },
    actions: click('[data-testid="alarm-save"]'),
    ready: sees('[data-testid="alarm-save"] .ui-spin'),
  },
  "alarms-created": {
    title: "New alarm saved: back in the list with a status line",
    path: "/alarms/new",
    matrix: "compact",
    mocks: { "POST /api/alarms": { json: alarm(2) } },
    actions: click('[data-testid="alarm-save"]'),
    ready: editor("alarm-status"),
  },
  "alarms-save-error": {
    title: "Alarm cannot be saved",
    path: "/alarms/new",
    matrix: "compact",
    mocks: { "POST /api/alarms": problem(500, "internal_error") },
    actions: click('[data-testid="alarm-save"]'),
    ready: sees('main [role="alert"]'),
  },
  "alarms-edit": {
    title: "Change an alarm",
    path: "/alarms/1",
    ready: editor("alarm-delete"),
  },
  "alarms-delete": {
    title: "Delete an alarm: question in the page",
    path: "/alarms/1",
    actions: click('[data-testid="alarm-delete"]'),
    ready: editor("alarm-delete-confirm"),
  },
  "alarms-deleting": {
    title: "Alarm is being deleted",
    path: "/alarms/1",
    matrix: "compact",
    mocks: { "DELETE /api/alarms/*": "hang" },
    actions: steps(
      click('[data-testid="alarm-delete"]'),
      click('[data-testid="alarm-delete-yes"]')
    ),
    ready: sees('[data-testid="alarm-delete-yes"] .ui-spin'),
  },
  "alarms-delete-error": {
    title: "Alarm cannot be deleted",
    path: "/alarms/1",
    matrix: "compact",
    mocks: { "DELETE /api/alarms/*": problem(500, "internal_error") },
    actions: steps(
      click('[data-testid="alarm-delete"]'),
      click('[data-testid="alarm-delete-yes"]')
    ),
    ready: sees('[data-testid="alarm-delete-confirm"] [role="alert"]'),
  },
  "alarms-missing": {
    title: "The alarm of the address does not exist",
    path: "/alarms/99",
    matrix: "compact",
    ready: editor("alarm-missing"),
  },
});

/* ---------- settings ---------- */

const PROBE = "POST /api/devices/probe";
const SERVERS = "GET /api/dlna/search-settings";
const scan = click(".st-scan");
const addIp =
  (ip: string) =>
  async ({ page }: Ctx) => {
    await page.locator(".st-ip input").fill(ip);
    await page.locator(".st-add").click();
  };
const settingStates = [
  searchSetting("ok", "NAS Musik", "ok", true),
  searchSetting("slow", "Synology DiskStation Medienserver im Keller", "autoSlow", false),
  searchSetting("error", UNBROKEN_NAME, "autoError", false),
  searchSetting("off", "Fernseher", "userOff", false, true),
  searchSetting("forced", "Router", "userOnFailed", true),
  searchSetting("new", "Neuer Server", "untested", true),
  searchSetting("none", "Einfacher Server", "unsupported", false),
  searchSetting("runtime", "Gerbera", "runtime", false),
];
const retest = (
  steps_: { field: string; result: string; seconds: number }[],
  outcome: string
): Reply => ({
  json: { steps: steps_, outcome, setting: searchSetting("nas", "NAS Musik", "autoError", false) },
});
const passed = (field: string) => ({ field, result: "passed", seconds: 0.4 });
const settings = group(
  "settings",
  "/settings"
)({
  "settings-ready": { title: "Settings", ready: all(sees(".st-grid"), sees(".ms-row")) },
  "settings-loading": {
    title: "Settings load",
    matrix: "compact",
    mocks: { "GET /api/logs/level": "hang", [SERVERS]: "hang" },
    ready: all(
      says("main", "settings.logging.levelLoading"),
      says(".ms-card", "settings.dlnaServers.loading")
    ),
  },
  "settings-error": {
    title: "Log level cannot be loaded",
    matrix: "compact",
    mocks: { "GET /api/logs/level": problem(500, "internal_error") },
    actions: wait(2),
    ready: says(".ui-setting-error", "settings.logging.levelLoadError"),
  },
  "settings-scanning": {
    title: "Search for speakers runs",
    matrix: "compact",
    actions: scan,
    ready: says(".st-scan", "settings.deviceDiscovery.scanning"),
  },
  "settings-scan-found": {
    title: "Search finished: five new speakers in the result, two unreachable, one checked again",
    mocks: { [PROBE]: problem(504, "device_unreachable") },
    actions: steps(scan, async (ctx) => {
      for (const d of devices.slice(3, 9)) await ctx.discover("device_synced", d);
      await ctx.discover("device_failed", { ip: "192.168.1.77", name: LONG_NAME });
      await ctx.discover("device_failed", { ip: "192.168.1.78" });
      await ctx.discover("completed", { discovered: 8, synced: 6, failed: 2 });
      await ctx.page.locator(".ud-item .btn").first().click();
    }),
    ready: all(sees(".st-scan-text"), sees(".ud-result--error")),
  },
  "settings-scan-error": {
    title: "Search failed",
    matrix: "compact",
    actions: steps(scan, (ctx) => ctx.discover("error", { message: "crashed" })),
    ready: says(".st-scan-text", "discovery.failed"),
  },
  "settings-scan-running": {
    title: "A search runs already: hint",
    matrix: "compact",
    actions: steps(scan, (ctx) =>
      ctx.discover("error", { message: "busy", code: "discovery_in_progress" })
    ),
    ready: says(".st-scan-text", "discovery.alreadyRunning"),
  },
  ...Object.fromEntries(
    (
      [
        ["empty", "", "settings.manualIps.enterIp"],
        ["invalid", "192.168.1.999", "settings.manualIps.invalidFormat"],
      ] as const
    ).map(([name, ip, text]): [string, State] => [
      `settings-ip-${name}`,
      {
        title: `Add a speaker by address: ${name}`,
        matrix: name === "invalid" ? "full" : "compact",
        actions: addIp(ip),
        ready: says(".st-ip .ui-field-error", text),
      },
    ])
  ),
  "settings-ip-checking": {
    title: "Add a speaker by address: check runs",
    matrix: "compact",
    mocks: { [PROBE]: "hang" },
    actions: addIp("192.168.1.77"),
    ready: says(".st-add", "settings.manualIps.probing"),
  },
  "settings-ip-error": {
    title: "Add a speaker by address: no answer",
    matrix: "compact",
    mocks: { [PROBE]: problem(504, "device_unreachable") },
    actions: addIp("192.168.1.77"),
    ready: says(".st-ip .ui-field-error", "settings.manualIps.probeError", { ip: "192.168.1.77" }),
  },
  "settings-ip-added": {
    title: "Add a speaker by address: found",
    matrix: "compact",
    mocks: {
      [PROBE]: { json: { device_id: "X", ip: "192.168.1.77", name: LONG_NAME, model: "ST 10" } },
    },
    actions: addIp("192.168.1.77"),
    ready: says(".st-ip-added", "settings.manualIps.deviceAdded", {
      name: LONG_NAME,
      ip: "192.168.1.77",
    }),
  },
  "settings-level-error": {
    title: "Log level cannot be saved",
    matrix: "compact",
    mocks: { "PUT /api/logs/level": problem(500, "internal_error") },
    actions: async ({ page }) => {
      await page.locator("#log-level-select").focus();
      await page.locator("#log-level-select").selectOption("DEBUG");
      await page.locator("#log-level-select").blur();
    },
    ready: says(".ui-setting-error", "settings.logging.levelError"),
  },
  "settings-level-saving": {
    title: "Log level is being saved",
    matrix: "compact",
    mocks: { "PUT /api/logs/level": "hang" },
    actions: async ({ page }) => {
      await page.locator("#log-level-select").focus();
      await page.locator("#log-level-select").selectOption("DEBUG");
      await page.locator("#log-level-select").blur();
    },
    ready: sees(".ui-setting-control .spinner-small"),
  },
  "settings-download-busy": {
    title: "Log download runs",
    matrix: "compact",
    mocks: { "POST /api/logs/backend": "hang" },
    actions: click(".st-download-btn"),
    ready: says(".st-download-btn", "settings.logging.downloading"),
  },
  ...Object.fromEntries(
    (
      [
        ["http", problem(500), "settings.logging.downloadFailedHttp"],
        ["network", "abort", "settings.logging.downloadFailedNetwork"],
      ] as const
    ).map(([name, reply, text]): [string, State] => [
      `settings-download-error-${name}`,
      {
        title: `Log download failed (${name})`,
        matrix: "compact",
        mocks: { "POST /api/logs/backend": reply },
        actions: click(".st-download-btn"),
        ready: says(".ui-setting-error", text, { status: 500 }),
      },
    ])
  ),
  "settings-servers": {
    title: "Media servers with every search state",
    mocks: { [SERVERS]: { json: settingStates } },
    ready: sees(".ms-row", settingStates.length),
  },
  "settings-servers-empty": {
    title: "No media server known",
    matrix: "compact",
    mocks: { [SERVERS]: { json: [] } },
    ready: says(".ms-card", "settings.dlnaServers.empty.title"),
  },
  "settings-servers-error": {
    title: "Media servers cannot be loaded",
    matrix: "compact",
    mocks: { [SERVERS]: problem(500, "internal_error") },
    actions: wait(2),
    ready: says(".ms-card", "settings.dlnaServers.loadError"),
  },
  "settings-servers-testing": {
    title: "Search of a media server is tested",
    matrix: "compact",
    mocks: { "POST /api/dlna/servers/*/search/retest": "hang" },
    actions: click(".ms-act .btn"),
    ready: says(".ms-act", "settings.dlnaServers.testing"),
  },
  ...Object.fromEntries(
    (
      [
        ["passed", retest([passed("title"), passed("album"), passed("artist")], "switched_on")],
        [
          "slow",
          retest([passed("title"), { field: "album", result: "slow", seconds: 10 }], "kept"),
        ],
        ["error", retest([{ field: "title", result: "error", seconds: 1 }], "unchanged")],
        ["failed", problem(502, "dlna_upstream_error")],
      ] as const
    ).map(([name, reply]): [string, State] => [
      `settings-servers-test-${name}`,
      {
        title: `Result of the search test: ${name}`,
        matrix: name === "slow" ? "full" : "compact",
        mocks: { "POST /api/dlna/servers/*/search/retest": reply },
        actions: click(".ms-act .btn"),
        ready: sees(".ms-result"),
      },
    ])
  ),
  "settings-servers-toggle-error": {
    title: "A media server setting cannot be saved",
    matrix: "compact",
    mocks: { "PUT /api/dlna/servers/*/search": problem(500, "internal_error") },
    actions: click(".ms-settings .ui-switch"),
    ready: says(".ms-settings", "settings.dlnaServers.toggleFailed"),
  },
});

/* ---------- speaker settings and restart ---------- */

const SETTINGS = "GET /api/devices/*/settings";
const speakerPath = `/devices/${D1.device_id}/settings`;
const switchClock = click(".ss-card .ui-switch", 1);
const speaker = group(
  "speaker-settings",
  speakerPath
)({
  "speaker-full": {
    title: "Speaker settings: everything the largest speaker offers",
    ready: all(sees(".ss-cards"), sees('[data-test="bluetooth-pairing"]')),
  },
  "speaker-minimal": {
    title: "Speaker settings: only a name",
    matrix: "compact",
    mocks: { [SETTINGS]: { json: { ...SPEAKER_FULL, support: {}, values: {} } } },
    ready: sees(".ss-name"),
  },
  "speaker-unknown-values": {
    title: "Speaker settings: speaker reports no values",
    matrix: "compact",
    mocks: { [SETTINGS]: { json: { ...SPEAKER_FULL, values: {} } } },
    ready: says(".ss-cards", "speakerSettings.clock.timeUnknown"),
  },
  "speaker-offline": {
    title: "Speaker settings: speaker offline, everything locked",
    mocks: { [SETTINGS]: { json: { ...SPEAKER_FULL, reachable: false } } },
    ready: says("main", "speakerSettings.offline.title"),
  },
  "speaker-loading": {
    title: "Speaker settings load",
    matrix: "compact",
    mocks: { [SETTINGS]: "hang" },
    ready: says("main", "speakerSettings.loading"),
  },
  ...Object.fromEntries(
    (
      [
        [500, "loadError"],
        [503, "loadUnreachable"],
        [404, "loadNotFound"],
      ] as const
    ).map(([status, text]): [string, State] => [
      `speaker-load-error-${status}`,
      {
        title: `Speaker settings cannot be loaded (${status})`,
        matrix: "compact",
        mocks: { [SETTINGS]: problem(status, status === 503 ? "device_unreachable" : "x") },
        ready: says("main", `speakerSettings.${text}`),
      },
    ])
  ),
  ...Object.fromEntries(
    (
      [
        [503, "unreachable"],
        [502, "notApplied"],
        [409, "unsupported"],
        [422, "invalid"],
        [500, "failed"],
      ] as const
    ).map(([status, text]): [string, State] => [
      `speaker-write-error-${text}`,
      {
        title: `A speaker setting cannot be changed (${status}): error in its row`,
        matrix: status === 503 ? "full" : "compact",
        mocks: { "PUT /api/devices/*/settings/*": problem(status, "x") },
        actions: switchClock,
        ready: says(".ui-setting-error", `speakerSettings.error.${text}`),
      },
    ])
  ),
  "speaker-writing": {
    title: "A speaker setting is being changed",
    matrix: "compact",
    mocks: { "PUT /api/devices/*/settings/*": "hang" },
    actions: switchClock,
    ready: sees(".ui-switch-val .ui-spin"),
  },
  "speaker-saved": {
    title: "A speaker setting is saved",
    matrix: "compact",
    mocks: { "PUT /api/devices/*/settings/*": { json: SPEAKER_FULL } },
    actions: switchClock,
    ready: sees(".ui-setting-saved"),
  },
  "speaker-bluetooth-started": {
    title: "Bluetooth pairing started",
    matrix: "compact",
    mocks: { "POST /api/devices/*/bluetooth/pairing": OK },
    actions: click('[data-test="bluetooth-pairing"]'),
    ready: says("main", "speakerSettings.bluetooth.pairStarted"),
  },
  "speaker-bluetooth-clear": {
    title: "Forget Bluetooth devices: question in the page",
    actions: click('[data-test="bluetooth-clear"]'),
    ready: sees(".ss-confirm"),
  },
  "speaker-bluetooth-cleared": {
    title: "Bluetooth devices forgotten",
    matrix: "compact",
    mocks: { "POST /api/devices/*/bluetooth/clear": OK },
    actions: steps(
      click('[data-test="bluetooth-clear"]'),
      click('[data-test="bluetooth-clear-confirm"]')
    ),
    ready: says("main", "speakerSettings.bluetooth.cleared"),
  },
  "speaker-probe-busy": {
    title: "Speaker is asked for its functions again",
    matrix: "compact",
    mocks: { "POST /api/devices/*/settings/refresh": "hang" },
    actions: click(".ss-probe .btn"),
    ready: says(".ss-probe", "speakerSettings.probing"),
  },
  "speaker-probe-error": {
    title: "Speaker cannot be asked for its functions",
    matrix: "compact",
    mocks: { "POST /api/devices/*/settings/refresh": problem(503, "device_unreachable") },
    actions: click(".ss-probe .btn"),
    ready: says("main", "speakerSettings.probeFailed"),
  },
});

const REBOOT = "POST /api/devices/*/reboot";
const DIAGNOSE = "GET /api/diagnostics/devices/*";
const confirmRestart = click('[data-test="restart-confirm"]');
const restart = group(
  "speaker-settings",
  `/devices/${D1.device_id}/restart`
)({
  "restart-question": {
    title: "Restart the speaker: question",
    mocks: { [DEVICES]: deviceList([{ ...D1, name: LONG_NAME }, D2]) },
    ready: sees('[data-test="restart-confirm"]'),
  },
  "restart-sending": {
    title: "Restart is being sent",
    matrix: "compact",
    mocks: { [REBOOT]: "hang" },
    actions: confirmRestart,
    ready: says("main", "restartPage.sending"),
  },
  "restart-waiting": {
    title: "Waiting for the speaker to come back",
    matrix: "compact",
    mocks: { [REBOOT]: OK, [DIAGNOSE]: DIAGNOSIS_GONE },
    actions: confirmRestart,
    ready: says("main", "restartPage.waitingTitle"),
  },
  "restart-done": {
    title: "Speaker is back",
    matrix: "compact",
    mocks: { [REBOOT]: OK, [DIAGNOSE]: DIAGNOSIS_GONE },
    actions: steps(confirmRestart, wait(4), async (ctx) => {
      ctx.mock({ [DIAGNOSE]: diagnosis(["reachable.ok", "ok"]) });
      await ctx.advance(8);
    }),
    ready: says("main", "restartPage.doneTitle"),
  },
  "restart-timeout": {
    title: "Speaker does not come back in 4 minutes",
    matrix: "compact",
    mocks: { [REBOOT]: OK, [DIAGNOSE]: DIAGNOSIS_GONE },
    actions: steps(confirmRestart, sees(".wz-status"), wait(245)),
    ready: says("main", "restartPage.timeoutTitle"),
  },
  "restart-error": {
    title: "Restart cannot be sent",
    mocks: { [REBOOT]: problem(503, "device_unreachable") },
    actions: confirmRestart,
    ready: says("main", "restartPage.errorTitle"),
  },
  "restart-in-use": {
    title: "Restart refused, a restore works on the speaker",
    mocks: { [REBOOT]: problem(409, "restore_already_running") },
    actions: confirmRestart,
    ready: says("main", "errors.api.restore_already_running"),
  },
});

/* ---------- system pages ---------- */

const DIAGNOSTICS = "GET /api/diagnostics";
const DOWNLOAD = "POST /api/bug-report/diagnostics";
const check = click('[data-test="device-diagnosis-run"]');
const BACKUPS = "GET /api/devices/*/backups";
const RESTORE = "POST /api/devices/*/backups/*/restore";
const single = { [DEVICES]: deviceList([{ ...D1, name: LONG_NAME }]) };
const restoreBackup = steps(click('[data-testid="backup-restore"]'), confirmDialog);
const rebooted: Reply = { json: { success: true, steps: [], device_rebooted: true } };
const system = [
  ...group(
    "system-pages",
    "/diagnostics"
  )({
    "diagnostics-ready": {
      title: "Diagnostics with twelve speakers in every state",
      ready: sees(".dg-device", 12),
    },
    "diagnostics-loading": {
      title: "Diagnostics load",
      matrix: "compact",
      mocks: { [DIAGNOSTICS]: "hang" },
      ready: says("main", "common.loading"),
    },
    "diagnostics-error": {
      title: "Diagnostics cannot be loaded",
      matrix: "compact",
      mocks: { [DIAGNOSTICS]: problem(500, "internal_error") },
      ready: says("main", "diagnostics.loadError"),
    },
    "diagnostics-empty": {
      title: "Diagnostics without speakers",
      matrix: "compact",
      mocks: { [DIAGNOSTICS]: diagnostics([]) },
      ready: sees(".dg-empty"),
    },
    "diagnostics-focused": {
      title: "Diagnostics opened for one speaker",
      path: `/diagnostics?deviceId=${D4.device_id}`,
      matrix: "compact",
      ready: sees('.dg-device[aria-current="true"]'),
    },
    "diagnostics-download-busy": {
      title: "Report is being built",
      matrix: "compact",
      mocks: { [DOWNLOAD]: "hang" },
      actions: click(".dg-download-btn"),
      ready: says(".dg-download-btn", "bugReport.downloading"),
    },
    "diagnostics-download-error": {
      title: "Report cannot be downloaded: toast",
      matrix: "compact",
      mocks: { [DOWNLOAD]: problem(500, "internal_error") },
      actions: click(".dg-download-btn"),
      ready: sees(".toast-error"),
    },
    "diagnostics-download-done": {
      title: "Report downloaded: toast",
      matrix: "compact",
      mocks: { [DOWNLOAD]: { body: "x", contentType: "application/gzip" } },
      actions: click(".dg-download-btn"),
      ready: says(".toast-success", "bugReport.diagnosticsSuccess"),
    },
    "diagnostics-check": {
      title: "Check of a speaker: findings of every kind",
      mocks: { [DIAGNOSTICS]: diagnostics([D1]), [DIAGNOSE]: DIAGNOSIS_ALL },
      actions: check,
      ready: sees(".dg-finding", 10),
    },
    "diagnostics-check-busy": {
      title: "Check of a speaker runs",
      matrix: "compact",
      mocks: { [DIAGNOSE]: "hang" },
      actions: check,
      ready: says('[data-test="device-diagnosis-run"]', "diagnostics.check.running"),
    },
    "diagnostics-check-error": {
      title: "Check of a speaker failed",
      matrix: "compact",
      mocks: { [DIAGNOSE]: problem(500, "internal_error") },
      actions: check,
      ready: says(".dg-check", "diagnostics.check.failed"),
    },
    "diagnostics-language": {
      title: "Set the speaker language: confirmation",
      matrix: "compact",
      mocks: { [DIAGNOSTICS]: diagnostics([D1]), [DIAGNOSE]: DIAGNOSIS_ALL },
      actions: steps(check, click('[data-test="device-diagnosis-set-language"]')),
      ready: sees(dialog),
    },
    ...Object.fromEntries(
      (
        [
          ["done", { json: { language: 2, changed: true, error: null } }, "setLanguageDone"],
          ["error", problem(503, "device_unreachable"), "setLanguageFailed"],
        ] as const
      ).map(([name, reply, text]): [string, State] => [
        `diagnostics-language-${name}`,
        {
          title: `Set the speaker language: ${name}`,
          matrix: "compact",
          mocks: {
            [DIAGNOSTICS]: diagnostics([D1]),
            [DIAGNOSE]: DIAGNOSIS_ALL,
            "POST /api/diagnostics/devices/*/language": reply,
          },
          actions: steps(
            check,
            click('[data-test="device-diagnosis-set-language"]'),
            confirmDialog
          ),
          ready: says(".dg-check", `diagnostics.check.${text}`),
        },
      ])
    ),
  }),
  ...group(
    "system-pages",
    "/recovery/backups"
  )({
    "backups-list": {
      title: "Backups of three speakers",
      ready: sees('[data-testid="backup-row"]', 9),
    },
    "backups-loading": {
      title: "Backups load",
      matrix: "compact",
      mocks: { [BACKUPS]: "hang" },
      ready: says("main", "backups.loading"),
    },
    "backups-error": {
      title: "Backups cannot be loaded",
      matrix: "compact",
      mocks: { ...single, [BACKUPS]: problem(500, "internal_error") },
      ready: says("main", "backups.loadError"),
    },
    "backups-empty": {
      title: "No backup",
      matrix: "compact",
      mocks: { ...single, [BACKUPS]: { json: [] } },
      ready: sees('[data-testid="backup-empty"]'),
    },
    "backups-creating": {
      title: "Backup is being created",
      matrix: "compact",
      mocks: { ...single, "POST /api/devices/*/backups": "hang" },
      actions: click('[data-testid="backup-create"]'),
      ready: says('[data-testid="backup-create"]', "backups.creating", { name: LONG_NAME }),
    },
    "backups-created": {
      title: "Backup created",
      matrix: "compact",
      mocks: { ...single, "POST /api/devices/*/backups": { json: backup(9) } },
      actions: click('[data-testid="backup-create"]'),
      ready: says('[data-testid="backup-status"]', "backups.created"),
    },
    "backups-create-error": {
      title: "Backup cannot be created",
      matrix: "compact",
      mocks: { ...single, "POST /api/devices/*/backups": problem(503, "device_unreachable") },
      actions: click('[data-testid="backup-create"]'),
      ready: sees(".bk-notice--error"),
    },
    "backups-full": {
      title: "List full: creating deletes the oldest, confirmation",
      mocks: { ...single, [BACKUPS]: { json: [0, 1, 2, 3, 4].map(backup) } },
      actions: click('[data-testid="backup-create"]'),
      ready: says(dialog, "backups.createAndDelete"),
    },
    "backups-delete": {
      title: "Delete a backup: confirmation",
      matrix: "compact",
      mocks: single,
      actions: click('[data-testid="backup-delete"]'),
      ready: says(dialog, "backups.deleteTitle"),
    },
    "backups-restore": {
      title: "Restore a backup: confirmation",
      mocks: single,
      actions: click('[data-testid="backup-restore"]'),
      ready: says(dialog, "backups.restoreTitle"),
    },
    "backups-restore-error": {
      title: "Backup cannot be restored",
      matrix: "compact",
      mocks: {
        ...single,
        [RESTORE]: { json: { success: false, steps: [], device_rebooted: false } },
      },
      actions: restoreBackup,
      ready: says(".bk-notice--error", "backups.restoreFailed"),
    },
    "backups-create-in-use": {
      title: "Backup refused, a restore works on the speaker",
      matrix: "compact",
      mocks: { ...single, "POST /api/devices/*/backups": problem(409, "restore_already_running") },
      actions: click('[data-testid="backup-create"]'),
      ready: says(".bk-notice--error", "errors.api.restore_already_running"),
    },
    "backups-restore-in-use": {
      title: "Restore of a backup refused, another change of the speaker runs",
      mocks: { ...single, [RESTORE]: problem(409, "speaker_change_running") },
      actions: restoreBackup,
      ready: says(".bk-notice--error", "errors.api.speaker_change_running"),
    },
    "backups-restarting": {
      title: "Restored: waiting for the speaker's restart",
      mocks: { ...single, [RESTORE]: rebooted, [DIAGNOSE]: DIAGNOSIS_GONE },
      actions: steps(restoreBackup, sees('[data-testid="backup-restart"]'), wait(4)),
      ready: says('[data-testid="backup-restart"]', "backups.restart.wasGone"),
    },
    "backups-restored": {
      title: "Restored: speaker is back",
      matrix: "compact",
      mocks: { ...single, [RESTORE]: rebooted, [DIAGNOSE]: DIAGNOSIS_GONE },
      actions: steps(
        restoreBackup,
        sees('[data-testid="backup-restart"]'),
        wait(4),
        async (ctx) => {
          ctx.mock({ [DIAGNOSE]: diagnosis(["reachable.ok", "ok"]) });
          await ctx.advance(8);
        }
      ),
      ready: says("main", "backups.restart.backTitle", { name: LONG_NAME }),
    },
    "backups-restart-timeout": {
      title: "Restored: speaker does not come back",
      matrix: "compact",
      mocks: { ...single, [RESTORE]: rebooted, [DIAGNOSE]: DIAGNOSIS_GONE },
      actions: steps(restoreBackup, sees('[data-testid="backup-restart"]'), wait(245)),
      ready: says("main", "backups.restart.timeoutTitle", { name: LONG_NAME }),
    },
  }),
  ...group(
    "system-pages",
    "/about"
  )({
    "about-current": {
      title: "About: up to date, supporters",
      actions: steps(sees(".ab-links"), wait(4)),
      ready: all(says(".ab-update", "about.upToDate"), sees(".ab-name")),
    },
    "about-checking": {
      title: "About: version and supporters load",
      matrix: "compact",
      mocks: { "GET /health": "hang", "GET /supporters.csv": "hang" },
      ready: says(".ab-update", "about.checkingUpdates"),
    },
    "about-update": {
      title: "About: a new version exists",
      mocks: {
        "GET https://api.github.com/repos/*/*/releases/latest": {
          json: { tag_name: "v9.9.9", html_url: "https://github.com/x/releases/tag/v9.9.9" },
        },
      },
      actions: steps(sees(".ab-links"), wait(4)),
      ready: sees(".ab-update-body .btn"),
    },
    "about-community": {
      title: "About: community build",
      matrix: "compact",
      mocks: { "GET /health": { json: { ...HEALTH, build: "community" } } },
      actions: steps(sees(".ab-links"), wait(4)),
      ready: says(".ab-update", "about.devBuild"),
    },
    "about-health-error": {
      title: "About: version unknown",
      matrix: "compact",
      mocks: { "GET /health": problem(500), "GET /supporters.csv": problem(404) },
      actions: steps(sees(".ab-links"), wait(5)),
      ready: sees(".ab-links"),
    },
  }),
  ...group(
    "system-pages",
    "/licenses"
  )({
    "licenses-ready": { title: "Licences", ready: sees(".lic-item") },
  }),
  ...group(
    "system-pages",
    "/recovery/emergency"
  )({
    "emergency-ready": { title: "Emergency guide", ready: sees('[data-testid="em-risk"]') },
  }),
];

/* ---------- welcome ---------- */

const none: Mocks = { [DEVICES]: deviceList([]) };
const MANUAL = "POST /api/settings/manual-ips";
const discover = click('[data-test="discover-button"]');
const openManual = steps(click(".es-help summary"), click('[data-test="manual-add-button"]'));
const fillIps =
  (value: string) =>
  async ({ page }: Ctx) =>
    page.locator('[data-test="ip-textarea"]').fill(value);
const saveIps = click('[data-test="save-button"]');
const welcome = group(
  "welcome",
  "/welcome"
)({
  "welcome-ready": { title: "Welcome", mocks: none, ready: sees('[data-test="discover-button"]') },
  "welcome-manual-ips": {
    title: "Welcome with known addresses, help open",
    mocks: { ...none, "GET /api/settings/manual-ips": { json: { ips: ["192.168.1.77"] } } },
    actions: click(".es-help summary"),
    ready: all(sees(".es-note"), sees('[data-test="manual-add-button"]')),
  },
  "welcome-searching": {
    title: "Search runs, nothing found yet",
    matrix: "compact",
    mocks: none,
    actions: discover,
    ready: sees('[data-test="discover-button"] .spinner-small'),
  },
  "welcome-found": {
    title: "Search runs, speakers found",
    mocks: none,
    actions: steps(discover, async (ctx) => {
      for (const d of [{ ...D1, name: LONG_NAME }, { ...D2, name: UNBROKEN_NAME }, D3]) {
        await ctx.discover("device_found", { ip: d.ip });
        await ctx.discover("device_synced", d);
      }
    }),
    ready: sees(".es-found-item", 3),
  },
  "welcome-none-found": {
    title: "Search found nothing",
    mocks: none,
    actions: steps(discover, (ctx) =>
      ctx.discover("completed", { discovered: 0, synced: 0, failed: 0 })
    ),
    ready: says(".es-outcome", "discovery.noDevicesNetwork"),
  },
  "welcome-ip-load-error": {
    title: "Enter addresses: the stored ones cannot be loaded",
    matrix: "compact",
    mocks: { ...none, "GET /api/settings/manual-ips": problem(500, "internal_error") },
    actions: steps(wait(2), openManual, wait(2)),
    ready: says(dialog, "manualIpModal.loadError"),
  },
  "welcome-search-error": {
    title: "Search failed",
    matrix: "compact",
    mocks: none,
    actions: steps(discover, (ctx) => ctx.discover("error", { message: "crashed" })),
    ready: says(".es-outcome", "discovery.failed"),
  },
  "welcome-search-running": {
    title: "A search runs already",
    matrix: "compact",
    mocks: none,
    actions: steps(discover, (ctx) =>
      ctx.discover("error", { message: "busy", code: "discovery_in_progress" })
    ),
    ready: says(".es-outcome", "discovery.alreadyRunning"),
  },
  "welcome-ip-dialog": {
    title: "Enter addresses: dialog",
    mocks: none,
    actions: openManual,
    ready: sees('[data-test="ip-textarea"]'),
  },
  "welcome-ip-invalid": {
    title: "Enter addresses: invalid input",
    mocks: none,
    actions: steps(openManual, fillIps("192.168.1.999, wohnzimmer\n10.0.0.1"), saveIps),
    ready: sees('[data-test="modal-validation-error"]'),
  },
  "welcome-ip-saving": {
    title: "Enter addresses: being saved",
    matrix: "compact",
    mocks: { ...none, [MANUAL]: "hang" },
    actions: steps(openManual, fillIps("10.0.0.1"), saveIps),
    ready: says('[data-test="save-button"]', "manualIpModal.saving"),
  },
  "welcome-ip-error": {
    title: "Enter addresses: cannot be saved",
    mocks: { ...none, [MANUAL]: problem(500, "internal_error") },
    actions: steps(openManual, fillIps("10.0.0.1"), saveIps),
    ready: sees(`${dialog} .wz-status--error`),
  },
  "welcome-ip-saved": {
    title: "Enter addresses: saved, the search starts",
    matrix: "compact",
    mocks: { ...none, [MANUAL]: { json: { ips: ["10.0.0.1"] } } },
    actions: steps(openManual, fillIps("10.0.0.1"), saveIps),
    ready: sees('[data-test="discover-button"] .spinner-small'),
  },
  "welcome-offline": {
    title: "Welcome while the browser is offline",
    matrix: "compact",
    mocks: none,
    actions: steps(sees('[data-test="discover-button"]'), async ({ page }) =>
      page.context().setOffline(true)
    ),
    ready: sees(".conn-banner"),
  },
  "welcome-wizard-no-devices": {
    title: "Setup wizard without speakers",
    path: "/setup-wizard",
    mocks: none,
    ready: says("main", "setup.noDevices"),
  },
});

const combinations = group(
  "combinations",
  "/multiroom"
)({
  "combo-zones-banner-bar-toast": {
    title: "Zones: connection notice, pinned action bar and error toast together",
    mocks: { ...oneZone, [ZONES]: { json: [] }, "POST /api/zones": problem(500, "internal_error") },
    actions: steps(pick(0, 1), click(".mr-bar .btn-primary"), sees(".toast-error"), (ctx) =>
      ctx.dropStream()
    ),
    ready: all(sees(".conn-banner"), sees(".mr-bar"), sees(".toast-error")),
  },
  "combo-settings-errors": {
    title: "Settings: wrong address, failed download, failed media servers and connection notice",
    path: "/settings",
    matrix: "compact",
    mocks: { [SERVERS]: problem(500, "internal_error"), "POST /api/logs/backend": problem(500) },
    actions: steps(addIp("1.2.3"), click(".st-download-btn"), wait(2), (ctx) => ctx.dropStream()),
    ready: all(
      sees(".st-ip .ui-field-error"),
      sees(".ui-setting-error"),
      sees(".ms-card .wz-status--error"),
      sees(".conn-banner")
    ),
  },
  "combo-dialog-error-stream-lost": {
    title: "Error inside an open dialog while the live connection is lost",
    path: "/welcome",
    matrix: "compact",
    mocks: { ...none, [MANUAL]: problem(500, "internal_error") },
    actions: steps(
      openManual,
      fillIps("10.0.0.1"),
      saveIps,
      sees(`${dialog} .wz-status--error`),
      (ctx) => ctx.dropStream()
    ),
    ready: all(sees(`${dialog} .wz-status--error`), async ({ page }) =>
      expect(page.locator(".conn-banner")).toBeAttached()
    ),
  },
});

export const pageScenarios = [
  ...welcome,
  ...zones,
  ...stereo,
  ...alarms,
  ...settings,
  ...speaker,
  ...restart,
  ...system,
  ...combinations,
];
