/** Device card: playback, sources, presets, recents, timers, renaming, removing. */
import { expect } from "@playwright/test";
import {
  D1,
  D2,
  deviceList,
  devices,
  DLNA_PLAYING,
  home,
  inFuture,
  LONG_NAME,
  NOW,
  now,
  PAIR_ID,
  PAIR_LEFT,
  PAIR_RIGHT,
  presets,
  preset,
  problem,
  RADIO,
  RADIO_LONG,
  recents,
  STANDBY,
  three,
  UNBROKEN_NAME,
  zone,
} from "../fixtures";
import type { Area, Ctx, Mocks, Scenario } from "../types";
import { all, click, says, sees } from "./helpers";

const NP = "GET /api/devices/*/now-playing";
const KEY = "POST /api/devices/*/key";
const card = '[data-test="device-card"]';
const key = (id: string) => `[data-test="dv-${id}"]`;
const toast = (type: string) => sees(`.toast-${type}`);
const loaded = all(
  sees(card),
  sees(".pr, .rc-row, .conn-banner, .dv-inert, [data-test=device-offline]")
);

type State = Omit<Scenario, "area" | "path" | "id"> & { path?: string };
const group =
  (area: Area) =>
  (states: Record<string, State>): Scenario[] =>
    Object.entries(states).map(([id, s]) => ({ path: home(), ...s, id, area }));

const playing = (state: Record<string, unknown>, more: Mocks = {}): Mocks => ({
  [NP]: now(state),
  ...more,
});
/** The station of the first preset, so its row shows the state. */
const ON_PRESET = { ...RADIO, preset_number: 1, station_name: "Radio Paradise" };

const playback = group("devices")({
  "dev-radio": {
    title: "Radio plays",
    mocks: playing(ON_PRESET),
    ready: all(loaded, sees(key("PLAY_PAUSE")), sees(".np-track")),
  },
  "dev-radio-long": {
    title: "Radio plays: very long names of speaker, station, artist and track",
    mocks: playing(RADIO_LONG, {
      "GET /api/devices": deviceList([{ ...D1, name: LONG_NAME }, D2]),
    }),
    ready: all(loaded, sees(".np-track")),
  },
  "dev-unbroken-name": {
    title: "Speaker name without a break, no artwork",
    matrix: "compact",
    mocks: playing(
      { ...RADIO_LONG, artwork_url: null, track: UNBROKEN_NAME, artist: UNBROKEN_NAME },
      { "GET /api/devices": deviceList([{ ...D1, name: UNBROKEN_NAME }, D2]) }
    ),
    ready: all(loaded, sees(".np-track")),
  },
  "dev-broken-art": {
    title: "Artwork cannot be loaded",
    matrix: "compact",
    mocks: playing({ ...RADIO, artwork_url: "https://img.example.test/broken.png" }),
    ready: all(loaded, sees(".np-art")),
  },
  "dev-paused": {
    title: "Radio paused, preset row paused",
    matrix: "compact",
    mocks: playing({ ...ON_PRESET, state: "PAUSE_STATE" }),
    ready: all(loaded, sees(".pr--paused")),
  },
  "dev-buffering": {
    title: "Radio buffers, preset row buffers",
    matrix: "compact",
    mocks: playing({ ...ON_PRESET, state: "BUFFERING_STATE" }),
    ready: all(loaded, sees(".pr--buffering")),
  },
  "dev-standby": {
    title: "Standby",
    mocks: playing(STANDBY),
    ready: all(loaded, sees(".rp-power--off")),
  },
  "dev-nothing-plays": {
    title: "On, but nothing plays",
    mocks: playing({ source: "INVALID_SOURCE", state: "STOP_STATE" }),
    ready: all(loaded, sees(".np-placeholder, .np-station")),
  },
  "dev-dlna": {
    title: "DLNA album plays: shuffle and repeat all are on",
    mocks: playing(DLNA_PLAYING),
    ready: all(loaded, sees('[data-test="dv-SHUFFLE"][aria-pressed="true"]')),
  },
  "dev-dlna-repeat-one": {
    title: "DLNA track repeats, no artwork",
    matrix: "compact",
    mocks: playing({
      ...DLNA_PLAYING,
      artwork_url: null,
      repeat_setting: "REPEAT_ONE",
      shuffle_setting: "SHUFFLE_OFF",
    }),
    ready: all(loaded, sees(".tp-badge")),
  },
  "dev-aux": {
    title: "AUX: keys without function, with the reason",
    mocks: playing({ source: "AUX", state: "PLAY_STATE" }),
    ready: all(loaded, sees('[data-test="dv-inert-hint"]')),
  },
  "dev-bluetooth": {
    title: "Bluetooth",
    matrix: "compact",
    mocks: playing({ source: "BLUETOOTH", state: "PLAY_STATE", artwork_url: null }),
    ready: all(loaded, sees('[data-testid="source-bluetooth"][aria-pressed="true"]')),
  },
  "dev-spotify": {
    title: "Spotify Connect plays",
    matrix: "compact",
    mocks: playing({ ...RADIO, source: "SPOTIFY", station_name: "Discover Weekly" }),
    ready: all(loaded, sees(".np-source")),
  },
  "dev-muted": {
    title: "Muted",
    matrix: "compact",
    mocks: { "GET /api/devices/*/volume": { json: { actual: 30, target: 30, muted: true } } },
    ready: all(loaded, sees(".vs-mute.muted")),
  },
  "dev-volume-max": {
    title: "Volume 100",
    matrix: "compact",
    mocks: { "GET /api/devices/*/volume": { json: { actual: 100, target: 100, muted: false } } },
    ready: all(loaded, ({ page }) => expect(page.locator(".vs-value")).toHaveText(/100/)),
  },
  "dev-single": {
    title: "One speaker: no switcher needed",
    matrix: "compact",
    mocks: { "GET /api/devices": deviceList([D1]) },
    ready: loaded,
  },
  "dev-twelve": {
    title: "Twelve speakers, the sixth is shown",
    path: home(devices[5]!.device_id),
    mocks: { "GET /api/devices": deviceList(devices) },
    ready: all(loaded, sees(".ds-dot--active")),
  },
  "dev-last": {
    title: "Last speaker: next is disabled",
    path: home(three[2]!.device_id),
    matrix: "compact",
    ready: all(loaded, async ({ page }) =>
      expect(page.locator('[data-test="device-next"]')).toBeDisabled()
    ),
  },
  "dev-scrolled": {
    title: "Page scrolled: the switcher is pinned to the top",
    mocks: { "GET /api/devices": deviceList(devices) },
    actions: async (ctx) => {
      await loaded(ctx);
      await ctx.page.locator("main").evaluate((m) => (m.scrollTop = 700));
    },
    ready: all(sees(".ds-bar"), async ({ page }) =>
      expect(page.locator("main")).not.toHaveJSProperty("scrollTop", 0)
    ),
  },
  "dev-zone-master": {
    title: "Zone master",
    matrix: "compact",
    mocks: { "GET /api/zones": { json: [zone(three)] } },
    ready: all(loaded, says('[data-test="device-zone"]', "multiroom.masterBadge")),
  },
  "dev-zone-member": {
    title: "Zone member: controls locked, with the reason",
    path: home(D2.device_id),
    mocks: { "GET /api/zones": { json: [zone([{ ...D1, name: LONG_NAME }, D2])] } },
    ready: all(loaded, sees("#dv-slave-hint")),
  },
  "dev-stereo-pair": {
    title: "Stereo pair as one device",
    path: home(PAIR_LEFT.device_id),
    mocks: { "GET /api/devices": deviceList([PAIR_LEFT, PAIR_RIGHT, D1]) },
    ready: all(loaded, sees('[data-test="device-stereo-members"]')),
  },
  "dev-offline": {
    title: "Speaker offline (503)",
    mocks: { [NP]: problem(503, "device_unreachable") },
    actions: ({ advance }) => advance(2),
    ready: all(sees(card), says(card, "errors.offlineTitle")),
  },
  "dev-offline-event": {
    title: "Speaker goes offline while shown",
    matrix: "compact",
    actions: async (ctx) => {
      await loaded(ctx);
      await ctx.emit("connection", { device_id: D1.device_id, connection_state: "disconnected" });
    },
    ready: all(sees(card), says(card, "errors.offlineTitle")),
  },
  "dev-few-sources": {
    title: "Speaker without AUX and Bluetooth",
    matrix: "compact",
    mocks: {
      "GET /api/devices/*/capabilities": { json: { device_id: D1.device_id, listed_sources: [] } },
    },
    ready: all(loaded, sees('[data-testid="source-aux"]', 0)),
  },
  "dev-power-busy": {
    title: "Power key pressed, no answer yet",
    matrix: "compact",
    mocks: { [KEY]: "hang" },
    actions: async (ctx) => {
      await loaded(ctx);
      await click(".rp-power")(ctx);
    },
    ready: sees('.rp-power[aria-busy="true"] .ui-spin'),
  },
  "dev-key-busy": {
    title: "Transport key pressed, no answer yet",
    matrix: "compact",
    mocks: playing(DLNA_PLAYING, { [KEY]: "hang" }),
    actions: async (ctx) => {
      await loaded(ctx);
      await click(key("NEXT_TRACK"))(ctx);
    },
    ready: sees(`${key("NEXT_TRACK")} .ui-spin`),
  },
  "dev-command-error": {
    title: "A command fails: speaker unreachable, toast with retry",
    mocks: { [KEY]: problem(503, "device_unreachable") },
    actions: async (ctx) => {
      await loaded(ctx);
      await click(key("PLAY_PAUSE"))(ctx);
    },
    ready: says(".toast-error", "errors.api.device_unreachable"),
  },
  "dev-command-error-unknown": {
    title: "A command fails for another reason",
    matrix: "compact",
    mocks: { [KEY]: problem(500, "internal_error") },
    actions: async (ctx) => {
      await loaded(ctx);
      await click(".rp-power")(ctx);
    },
    ready: says(".toast-error", "errors.unknown"),
  },
  "dev-source-switching": {
    title: "Source is being switched",
    matrix: "compact",
    mocks: { "PUT /api/devices/*/source": "hang" },
    actions: async (ctx) => {
      await loaded(ctx);
      await click('[data-testid="source-bluetooth"]')(ctx);
    },
    ready: all(
      sees('[data-testid="source-bluetooth"] .ui-spin'),
      says(card, "device.sourceSwitching", { source: "Bluetooth" })
    ),
  },
  "dev-source-failed": {
    title: "Source cannot be reached: marked key and lasting toast",
    mocks: { "PUT /api/devices/*/source": problem(502, "device_unreachable") },
    actions: async (ctx) => {
      await loaded(ctx);
      await click('[data-testid="source-aux"]')(ctx);
    },
    ready: all(sees(".si-bb--fail"), toast("error")),
  },
  "dev-no-preset-to-start": {
    title: "Presets chosen as source, but none is assigned",
    matrix: "compact",
    mocks: playing({ source: "AUX", state: "PLAY_STATE" }, { "GET /api/presets/*": { json: [] } }),
    actions: async (ctx) => {
      await loaded(ctx);
      await click('[data-testid="source-presets"]')(ctx);
    },
    ready: says(".toast-warning", "device.noPresetToStart"),
  },
  "dev-nothing-to-play": {
    title: "Play pressed, but there is nothing to play",
    matrix: "compact",
    mocks: playing(STANDBY, {
      "GET /api/presets/*": { json: [] },
      "GET /api/devices/*/recents": { json: [] },
      "POST /api/devices/*/play-recent": problem(404, "no_recent_item"),
    }),
    actions: async (ctx) => {
      await loaded(ctx);
      await click(key("PLAY_PAUSE"))(ctx);
    },
    ready: sees('[data-test="dv-play-hint"]'),
  },
});

/** One code per message of SourceErrorAlert. */
const SOURCE_ERRORS = {
  notSetUp: 0,
  serviceUnreachable: 1602,
  badFormat: 1604,
  notFound: 1608,
  subFolders: 1615,
  busy: 1036,
  brokenFile: 1649,
  fileMissing: 1651,
  underrun: 1653,
  serverNoAnswer: 1654,
  badPlaylist: 1655,
  generic: 9999,
};
const sourceErrors: Scenario[] = Object.entries(SOURCE_ERRORS)
  .map(([name, code]) => ({ name, code, serverLost: false }))
  .concat({ name: "serverLost", code: 1654, serverLost: true })
  .map(({ name, code, serverLost }) => ({
    id: `dev-source-error-${name}`,
    area: "devices",
    title: `The speaker reports playback error "${name}"`,
    path: home(),
    matrix: name === "serverLost" ? "full" : "compact",
    mocks: playing({ ...DLNA_PLAYING, state: "STOP_STATE" }),
    actions: async (ctx) => {
      await loaded(ctx);
      await ctx.emit("source_error", {
        device_id: D1.device_id,
        code,
        name: serverLost ? "MEDIA_SERVER_LOST" : "ERROR",
        severity: "error",
      });
    },
    ready: says('[data-testid="source-error"]', `devices.sourceError.${name}.title`),
  }));

const PRESETS = "GET /api/presets/*";
const presetStates = group("presets")({
  "preset-empty": {
    title: "No preset assigned",
    mocks: { [PRESETS]: { json: [] } },
    ready: sees('[data-testid="preset-empty-6"]'),
  },
  "preset-loading": {
    title: "Presets load",
    matrix: "compact",
    mocks: { [PRESETS]: "hang", "GET /api/devices/*/recents": "hang" },
    ready: sees('[data-testid="loading-indicator"]'),
  },
  "preset-load-error": {
    title: "Presets cannot be loaded",
    mocks: { [PRESETS]: problem(500, "internal_error") },
    ready: sees('[data-testid="error-message"]'),
  },
  "preset-starting": {
    title: "A preset starts",
    matrix: "compact",
    mocks: playing(STANDBY, { [KEY]: "hang" }),
    actions: async (ctx) => {
      await loaded(ctx);
      await click('[data-testid="preset-play-2"]')(ctx);
    },
    ready: sees(".pr--starting"),
  },
  "preset-failed": {
    title: "A preset cannot be started",
    matrix: "compact",
    mocks: playing(STANDBY, { [KEY]: problem(503, "device_unreachable") }),
    actions: async (ctx) => {
      await loaded(ctx);
      await click('[data-testid="preset-play-2"]')(ctx);
    },
    ready: sees(".pr--failed"),
  },
  "preset-dlna-playing": {
    title: "The DLNA preset with a long artist plays",
    matrix: "compact",
    mocks: playing(
      {
        ...DLNA_PLAYING,
        preset_number: 5,
        station_name: UNBROKEN_NAME,
        location: "x",
      },
      {
        [PRESETS]: {
          json: [
            preset(5, UNBROKEN_NAME, { dlna: true, source_tab: "dlna", station_artist: LONG_NAME }),
          ],
        },
      }
    ),
    ready: all(loaded, sees('[data-testid="preset-5"]')),
  },
  "preset-sync-busy": {
    title: "Presets are read from the speaker",
    matrix: "compact",
    mocks: { "POST /api/presets/*/sync": "hang" },
    actions: async (ctx) => {
      await loaded(ctx);
      await click(".rp-sync")(ctx);
      await click('[data-testid="confirm-dialog-confirm"]')(ctx);
    },
    ready: sees('.rp-sync[aria-busy="true"]'),
  },
  ...Object.fromEntries(
    (
      [
        ["synced", { json: { message: "ok", kept_stored_presets: false } }, "presets.syncedTitle"],
        ["kept", { json: { message: "ok", kept_stored_presets: true } }, "presets.keptTitle"],
        ["failed", problem(502, "device_unreachable"), "presets.keptTitle"],
        ["in-use", problem(409, "restore_already_running"), "errors.api.restore_already_running"],
      ] as const
    ).map(([name, reply, text]): [string, State] => [
      `preset-sync-${name}`,
      {
        title: `Result of reading the presets: ${name}`,
        matrix: name === "failed" ? "full" : "compact",
        mocks: { "POST /api/presets/*/sync": reply },
        actions: async (ctx: Ctx) => {
          await loaded(ctx);
          await click(".rp-sync")(ctx);
          await click('[data-testid="confirm-dialog-confirm"]')(ctx);
        },
        ready: says('[data-testid="sync-result"]', text),
      },
    ])
  ),
  "preset-delete-dialog": {
    title: "Delete a preset: confirmation",
    actions: async (ctx) => {
      await loaded(ctx);
      await click('[data-testid="preset-change-1"]')(ctx);
      await click(".rs-delete-btn")(ctx);
    },
    ready: sees('dialog[role="alertdialog"]'),
  },
  "preset-deleted": {
    title: "Preset deleted: toast",
    matrix: "compact",
    mocks: { "DELETE /api/presets/*/*": { json: { message: "ok" } } },
    actions: async (ctx) => {
      await loaded(ctx);
      await click('[data-testid="preset-change-1"]')(ctx);
      await click(".rs-delete-btn")(ctx);
      await click('[data-testid="confirm-dialog-confirm"]')(ctx);
    },
    ready: says(".toast-success", "presets.presetDeleted", { number: 1 }),
  },
  "preset-recents-loading": {
    title: "Recently played loads",
    matrix: "compact",
    mocks: { "GET /api/devices/*/recents": "hang" },
    ready: sees('[data-test="dv-recents"] .ui-loading'),
  },
  "preset-recents-empty": {
    title: "Nothing recently played",
    matrix: "compact",
    mocks: { "GET /api/devices/*/recents": { json: [] } },
    ready: sees(".rc-empty"),
  },
  "preset-recents-error": {
    title: "Recently played cannot be loaded",
    matrix: "compact",
    mocks: { "GET /api/devices/*/recents": problem(503, "device_unreachable") },
    ready: says('[data-test="dv-recents"]', "device.recentsLoadFailed"),
  },
  "preset-recents-all": {
    title: "All 50 recently played entries shown, one plays",
    mocks: playing(RADIO, { "GET /api/devices/*/recents": { json: recents(50) } }),
    actions: async (ctx) => {
      await loaded(ctx);
      for (let i = 0; i < 4; i++) await click(".rc-btn--wide")(ctx);
    },
    ready: all(sees(".rc-row", 50), says(".rc-hint", "device.recentsAllShown")),
  },
  "preset-recent-starting": {
    title: "A recently played entry starts",
    matrix: "compact",
    mocks: { "POST /api/devices/*/recents/*/play": "hang" },
    actions: async (ctx) => {
      await loaded(ctx);
      await click(".rc-row .pr-main", 2)(ctx);
    },
    ready: sees(".rc-row .ui-spin"),
  },
  "preset-recent-slot-picker": {
    title: "Save a recently played entry: slot picker",
    actions: async (ctx) => {
      await loaded(ctx);
      await click(".rc-row .pr-edit", 1)(ctx);
    },
    ready: sees("dialog[open] .pn-slot"),
  },
  "preset-recent-no-audio": {
    title: "The folder starts with a cover image: save anyway?",
    mocks: { "POST /api/presets/dlna/from-recent": problem(409, "dlna_folder_no_audio_first") },
    actions: async (ctx) => {
      await loaded(ctx);
      await click(".rc-row .pr-edit", 2)(ctx);
      await click(".pn-slot", 5)(ctx);
    },
    ready: says("dialog[open]", "dlna.save.saveAnyway"),
  },
  "preset-recent-saving": {
    title: "A media library entry is being saved: row shows it",
    matrix: "compact",
    mocks: { "POST /api/presets/dlna/from-recent": "hang" },
    actions: async (ctx) => {
      await loaded(ctx);
      await click(".rc-row .pr-edit", 2)(ctx);
      await click(".pn-slot", 5)(ctx);
    },
    ready: says(".pr", "dlna.save.saving", { number: 6 }),
  },
  "preset-recent-save-error": {
    title: "Saving a recently played entry fails",
    matrix: "compact",
    mocks: { "POST /api/presets/dlna/from-recent": problem(422, "recent_not_saveable") },
    actions: async (ctx) => {
      await loaded(ctx);
      await click(".rc-row .pr-edit", 2)(ctx);
      await click(".pn-slot", 5)(ctx);
    },
    ready: says('[data-testid="error-message"]', "errors.api.recent_not_saveable"),
  },
  "preset-saved": {
    title: "Preset saved: toast",
    matrix: "compact",
    mocks: { "POST /api/presets/dlna/from-recent": { json: preset(6, "Album") } },
    actions: async (ctx) => {
      await loaded(ctx);
      await click(".rc-row .pr-edit", 2)(ctx);
      await click(".pn-slot", 5)(ctx);
    },
    ready: says(".toast-success", "presets.presetSaved", { number: 6 }),
  },
});

const timer = (field: "ends_at" | "wakes_at", minutes: number, more = {}) => ({
  json: {
    device_id: D1.device_id,
    server_time: NOW.toISOString(),
    [field]: inFuture(minutes),
    ...more,
  },
});
const gear = (status: string): State => ({
  title: `Speaker menu open, setup state "${status}"`,
  matrix: status === "configured" || status === "failed" ? "full" : "compact",
  mocks: { "GET /api/devices": deviceList([{ ...D1, setup_status: status }, D2]) },
  actions: async (ctx) => {
    await loaded(ctx);
    await click('[data-test="gear-button"]')(ctx);
  },
  ready: says('[data-test="gear-menu"]', `deviceMenu.status.${status}.title`),
  popup: {
    selector: '[data-test="gear-menu"]',
    trigger: '[data-test="gear-button"]',
  },
  overlay: '[data-test="gear-menu"]',
});
const panel = { selector: '[data-testid="tm-panel"]' };
const rename = async (ctx: Ctx, name?: string) => {
  await loaded(ctx);
  await click('[data-test="device-name"]')(ctx);
  if (name === undefined) return;
  await ctx.page.locator('[data-test="device-name-input"]').fill(name);
  await ctx.page.keyboard.press("Enter");
};
const removal = async (ctx: Ctx) => {
  await sees(card)(ctx);
  await click('[data-test="device-remove"]')(ctx);
};
const confirmRemoval = async (ctx: Ctx) => {
  await removal(ctx);
  await click('[data-testid="confirm-dialog-confirm"]')(ctx);
};
const panels = group("device-panels")({
  ...Object.fromEntries(
    ["configured", "unconfigured", "pending", "outdated", "failed", "unknown"].map((s) => [
      `panel-gear-${s}`,
      gear(s),
    ])
  ),
  "panel-sleep": {
    title: "Sleep timer panel open",
    actions: async (ctx) => {
      await loaded(ctx);
      await click('[data-testid="tm-sleep"]')(ctx);
    },
    ready: sees('[data-testid="tm-start"]'),
    popup: { ...panel, trigger: '[data-testid="tm-sleep"]' },
  },
  "panel-wake": {
    title: "Wake timer panel open",
    actions: async (ctx) => {
      await loaded(ctx);
      await click('[data-testid="tm-wake"]')(ctx);
    },
    ready: sees('[data-testid="tm-alarms-link"]'),
    popup: { ...panel, trigger: '[data-testid="tm-wake"]' },
  },
  "panel-sleep-running": {
    title: "Sleep timer runs for a zone, panel open",
    mocks: {
      "GET /api/devices/*/sleep-timer": timer("ends_at", 42, {
        devices: [D1.device_id, D2.device_id],
      }),
    },
    actions: async (ctx) => {
      await loaded(ctx);
      await click('[data-testid="tm-sleep"]')(ctx);
    },
    ready: all(sees('[data-testid="tm-sleep-running"]'), sees('[data-testid="sleep-timer-hint"]')),
    popup: { ...panel, trigger: '[data-testid="tm-sleep"]' },
  },
  "panel-sleep-fading": {
    title: "Last minute of the sleep timer: it fades out",
    matrix: "compact",
    mocks: { "GET /api/devices/*/sleep-timer": timer("ends_at", 0.8, { fading: true }) },
    actions: async (ctx) => {
      await loaded(ctx);
      await click('[data-testid="tm-sleep"]')(ctx);
    },
    ready: all(sees(".tm-pill--fade"), sees('[data-testid="tm-sleep-running"]')),
  },
  "panel-wake-set": {
    title: "Wake timer set, panel open",
    matrix: "compact",
    mocks: { "GET /api/devices/*/wake-timer": timer("wakes_at", 480) },
    actions: async (ctx) => {
      await loaded(ctx);
      await click('[data-testid="tm-wake"]')(ctx);
    },
    ready: sees('[data-testid="tm-wake-set"]'),
  },
  "panel-timers-both": {
    title: "Both timers run, panels closed",
    matrix: "compact",
    mocks: {
      "GET /api/devices/*/sleep-timer": timer("ends_at", 90),
      "GET /api/devices/*/wake-timer": timer("wakes_at", 480),
    },
    ready: all(loaded, sees('[data-testid="tm-sleep"].tm-pill--on')),
  },
  "panel-sleep-error": {
    title: "The sleep timer cannot be started",
    matrix: "compact",
    mocks: { "PUT /api/devices/*/sleep-timer": problem(503, "device_unreachable") },
    actions: async (ctx) => {
      await loaded(ctx);
      await click('[data-testid="tm-sleep"]')(ctx);
      await click('[data-testid="tm-start"]')(ctx);
    },
    ready: toast("error"),
  },
  "panel-rename": {
    title: "Rename the speaker: editor open",
    actions: (ctx) => rename(ctx),
    ready: sees('[data-test="device-name-input"]'),
  },
  "panel-rename-saving": {
    title: "New name is being saved",
    matrix: "compact",
    mocks: { "PUT /api/devices/*/name": "hang" },
    actions: (ctx) => rename(ctx, "Küche"),
    ready: sees(".dne-saving"),
  },
  "panel-rename-error": {
    title: "New name cannot be saved",
    matrix: "compact",
    mocks: { "PUT /api/devices/*/name": problem(503, "device_unreachable") },
    actions: (ctx) => rename(ctx, "Küche"),
    ready: sees('[data-test="device-name-error"]'),
  },
  "panel-remove": {
    title: "Remove the speaker: confirmation",
    mocks: { "GET /api/devices": deviceList([{ ...D1, name: LONG_NAME }, D2]) },
    actions: removal,
    ready: sees('dialog[role="alertdialog"] .dm-who'),
  },
  "panel-remove-offline": {
    title: "Remove an offline speaker: confirmation",
    matrix: "compact",
    mocks: { [NP]: problem(503, "device_unreachable") },
    actions: async (ctx) => {
      await ctx.advance(2);
      await removal(ctx);
    },
    ready: says("dialog[open]", "presets.removeDeviceConfirm"),
  },
  "panel-removed": {
    title: "Speaker removed: toast",
    matrix: "compact",
    mocks: { "DELETE /api/devices/*": { json: { message: "ok" } } },
    actions: confirmRemoval,
    ready: says(".toast-success", "presets.deviceRemoved", { name: D1.name }),
  },
  "panel-remove-error": {
    title: "Speaker cannot be removed: toast",
    matrix: "compact",
    mocks: { "DELETE /api/devices/*": problem(500, "internal_error") },
    actions: confirmRemoval,
    ready: says(".toast-error", "presets.removeDeviceFailed", { name: D1.name }),
  },
  "panel-dissolve-pair": {
    title: "Dissolve the stereo pair from its card: confirmation",
    path: home(PAIR_LEFT.device_id),
    matrix: "compact",
    mocks: { "GET /api/devices": deviceList([PAIR_LEFT, PAIR_RIGHT]) },
    actions: removal,
    ready: says("dialog[open]", "stereo.confirmDissolveTitle"),
  },
  "panel-dissolve-pair-error": {
    title: "The stereo pair cannot be dissolved: toast",
    path: home(PAIR_LEFT.device_id),
    matrix: "compact",
    mocks: {
      "GET /api/devices": deviceList([PAIR_LEFT, PAIR_RIGHT]),
      [`DELETE /api/stereo-pairs/${PAIR_ID}`]: problem(502, "device_unreachable"),
    },
    actions: confirmRemoval,
    ready: says(".toast-error", "stereo.dissolveFailed"),
  },
});

const combinations = group("combinations")({
  "combo-banner-error-toast": {
    title: "Connection notice, preset error and command toast together",
    mocks: {
      [PRESETS]: problem(500, "internal_error"),
      [KEY]: problem(503, "device_unreachable"),
    },
    actions: async (ctx) => {
      await sees('[data-testid="error-message"]')(ctx);
      await click(key("PLAY_PAUSE"))(ctx);
      await toast("error")(ctx);
      await ctx.dropStream();
    },
    ready: all(sees(".conn-banner"), sees('[data-testid="error-message"]'), toast("error")),
  },
  "combo-everything-long": {
    title:
      "Zone master with a pair badge, source error, running timers, sync warning and long names",
    path: home(PAIR_LEFT.device_id),
    mocks: playing(RADIO_LONG, {
      "GET /api/devices": deviceList([
        {
          ...PAIR_LEFT,
          name: LONG_NAME,
          stereo_pair_name: LONG_NAME,
          stereo_partner_name: UNBROKEN_NAME,
          setup_status: "failed",
        },
        PAIR_RIGHT,
        D1,
      ]),
      "GET /api/zones": { json: [zone([PAIR_LEFT, D1])] },
      "GET /api/devices/*/sleep-timer": timer("ends_at", 90),
      "GET /api/devices/*/wake-timer": timer("wakes_at", 480),
      "POST /api/presets/*/sync": problem(502, "device_unreachable"),
      [PRESETS]: { json: presets },
    }),
    actions: async (ctx) => {
      await loaded(ctx);
      await click(".rp-sync")(ctx);
      await click('[data-testid="confirm-dialog-confirm"]')(ctx);
      await sees('[data-testid="sync-result"]')(ctx);
      await ctx.emit("source_error", {
        device_id: PAIR_LEFT.device_id,
        code: 1604,
        name: "ERROR",
        severity: "error",
      });
      await ctx.dropStream();
    },
    ready: all(
      sees(".conn-banner"),
      sees('[data-testid="source-error"]'),
      sees("[data-test=device-zone]")
    ),
  },
});

export const deviceScenarios = [
  ...playback,
  ...sourceErrors,
  ...presetStates,
  ...panels,
  ...combinations,
];
