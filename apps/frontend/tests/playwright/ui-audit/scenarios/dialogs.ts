/** The search and play dialog: radio, own stream, media servers (DLNA). */
import { expect } from "@playwright/test";
import {
  ART_URL,
  BROKEN_ART_URL,
  D1,
  D2,
  deviceList,
  DLNA_PLAYING,
  dlnaFolder,
  dlnaPage,
  dlnaTrack,
  HIRES,
  home,
  LONG_NAME,
  LONG_STATION,
  NAS,
  nativeList,
  now,
  preset,
  presets,
  problem,
  RADIO,
  ROOT_ITEMS,
  server,
  STANDBY,
  station,
  stationPage,
  UNBROKEN_NAME,
} from "../fixtures";
import type { Area, Ctx, Mocks, Reply, Scenario } from "../types";
import { all, banner, click, says, sees } from "./helpers";

type State = Omit<Scenario, "area" | "path" | "id"> & { path?: string };
const group =
  (area: Area) =>
  (states: Record<string, State>): Scenario[] =>
    Object.entries(states).map(([id, s]) => ({ path: home(), ...s, id, area }));

const dialog = "dialog[open]";
const SEARCH = "GET /api/radio/search";
const PLAY = "POST /api/devices/*/play";
const NP = "GET /api/devices/*/now-playing";
const NATIVE = "GET /api/dlna/native";
const BROWSE = "GET /api/dlna/servers/*/browse";
const LIBRARY = "GET /api/dlna/servers/*/search";

/** Opens the dialog that assigns the empty preset 6. */
const assign = async (ctx: Ctx) => {
  await click('[data-testid="preset-empty-6"]')(ctx);
  await sees(dialog)(ctx);
};
/** Opens the dialog that plays without changing presets. */
const browse = async (ctx: Ctx) => {
  await click(".dv-sec-acts .btn")(ctx);
  await sees(dialog)(ctx);
};
const edit = (n: number) => async (ctx: Ctx) => {
  await click(`[data-testid="preset-change-${n}"]`)(ctx);
  await sees(dialog)(ctx);
};
const search = async ({ page, advance }: Ctx, text = "radio") => {
  await page.locator(".rs-search").fill(text);
  await advance(1);
};
const scrollResults = async ({ page }: Ctx) => {
  await page.locator(".rs-results").evaluate((e) => e.scrollTo(0, e.scrollHeight));
};
const steps =
  (...parts: ((ctx: Ctx) => Promise<void>)[]) =>
  async (ctx: Ctx) => {
    for (const part of parts) await part(ctx);
  };
/** The native radio lies under its label: click the label as a user does. */
const source =
  (test: string) =>
  async ({ page }: Ctx) =>
    page
      .locator(".rs-src-opt", { has: page.locator(`[data-test="${test}"]`) })
      .locator("label")
      .click();
const manual = source("manual-stream-mode");
const url = (value: string) => async (ctx: Ctx) =>
  ctx.page.locator('[data-test="manual-stream-url"]').fill(value);
const playFirst = click(".rs-act-play");
const started = (name: string, location = "x"): Reply => ({
  json: { device_id: D1.device_id, source: "x", location, name },
});
const speakerReports = (state: Record<string, unknown>) => (ctx: Ctx) =>
  ctx.emit("now_playing", { device_id: D1.device_id, online: true, ...state });
const results = sees(".rs-item");
const radioOn = { ...RADIO, station_name: "Radio Nummer 1" };

const radio = group("search-dialog")({
  "search-start": {
    title: "Assign an empty preset: dialog opened",
    actions: assign,
    ready: sees(".rs-search"),
  },
  "search-loading": {
    title: "Search runs",
    matrix: "compact",
    mocks: { [SEARCH]: "hang" },
    actions: steps(assign, search),
    ready: says(".rs-note", "presets.searchLoading"),
  },
  "search-results": {
    title: "Search results with long names, broken and missing logos",
    actions: steps(assign, search),
    ready: results,
  },
  "search-empty": {
    title: "Search without results",
    matrix: "compact",
    mocks: { [SEARCH]: stationPage(0) },
    actions: steps(assign, search),
    ready: says(".rs-note", "presets.searchEmpty"),
  },
  "search-error": {
    title: "Search fails in the backend",
    mocks: { [SEARCH]: problem(502, "bad_gateway") },
    actions: steps(assign, search),
    ready: sees(`${dialog} .search-error`),
  },
  "search-error-timeout": {
    title: "Search times out at the provider",
    matrix: "compact",
    mocks: { [SEARCH]: problem(504) },
    actions: steps(assign, search),
    ready: sees(`${dialog} .search-error`),
  },
  "search-loading-more": {
    title: "Next page of results loads",
    matrix: "compact",
    mocks: {
      [SEARCH]: (r) => (r.url().includes("offset=0") ? stationPage(20, true) : "hang"),
    },
    actions: steps(assign, search, scrollResults),
    ready: says(".rs-note", "presets.loadingMore"),
  },
  "search-more-error": {
    title: "Next page of results fails: retry",
    matrix: "compact",
    mocks: {
      [SEARCH]: (r) => (r.url().includes("offset=0") ? stationPage(20, true) : problem(502)),
    },
    actions: steps(assign, search, scrollResults),
    ready: sees(".rs-note--retry"),
  },
  "search-edit": {
    title: "Change a filled preset: saved station found, delete button",
    mocks: {
      "GET /api/presets/*": {
        json: [preset(1, "Radio Nummer 3", { station_uuid: "st-2" }), ...presets.slice(1)],
      },
    },
    actions: steps(edit(1), async ({ advance }) => advance(1)),
    ready: all(sees('.rs-open[aria-current="true"]'), sees(".rs-delete-btn")),
  },
  "search-stream": {
    title: "Own stream: empty form",
    actions: steps(assign, manual),
    ready: sees('[data-test="manual-favicon-url"]'),
  },
  "search-stream-invalid": {
    title: "Own stream: both addresses invalid",
    actions: steps(assign, manual, url("radio"), async ({ page }) =>
      page.locator('[data-test="manual-favicon-url"]').fill("logo")
    ),
    ready: all(sees("#manual-stream-url-error"), sees("#manual-favicon-error")),
  },
  "search-stream-save-error": {
    title: "Own stream cannot be saved: message over the dialog",
    mocks: {
      "POST /api/presets/set": problem(422, undefined, undefined, "Stream URL is not reachable"),
    },
    actions: steps(assign, manual, url("http://example.test/a.mp3"), async ({ page }) => {
      await page.locator('[data-test="manual-station-name"]').fill("Mein Sender");
      await page.locator(".rs-submit").click();
    }),
    ready: says('dialog[role="alertdialog"]', "presets.manualStreamUnreachable"),
  },
  "search-stream-saving": {
    title: "Own stream is being saved",
    matrix: "compact",
    mocks: { "POST /api/presets/set": "hang" },
    actions: steps(assign, manual, url("http://example.test/a.mp3"), async ({ page }) => {
      await page.locator('[data-test="manual-station-name"]').fill("Mein Sender");
      await page.locator(".rs-submit").click();
    }),
    ready: sees(".rs-submit:disabled, .rs-submit[aria-busy=true]"),
  },
  "search-station-save-error": {
    title: "A found station cannot be saved: error at the presets",
    matrix: "compact",
    mocks: { "POST /api/presets/set": problem(503, "device_unreachable") },
    actions: steps(assign, search, click(".rs-item .btn")),
    ready: all(sees('[data-testid="error-message"]'), sees(dialog, 0)),
  },
  "search-detail": {
    title: "Station details with logo, tags and homepage",
    mocks: {
      "GET /api/radio/station/*": {
        json: station(0, {
          name: LONG_STATION,
          favicon: ART_URL,
          homepage: "https://www.example.test/ein/sehr/langer/pfad/zur/startseite-des-senders.html",
          tags: ["public radio", "news", "information", "kultur", "deutschsprachig", "80er"],
        }),
      },
    },
    actions: steps(assign, search, click(".rs-open")),
    ready: sees(".sd-meta"),
  },
  "search-detail-loading": {
    title: "Station details load",
    matrix: "compact",
    mocks: { "GET /api/radio/station/*": "hang" },
    actions: steps(assign, search, click(".rs-open")),
    ready: sees(".sd-loading"),
  },
  "search-detail-error": {
    title: "Station details cannot be loaded",
    matrix: "compact",
    mocks: { "GET /api/radio/station/*": problem(502) },
    actions: steps(assign, search, click(".rs-open")),
    ready: says(".sd-error", "errors.loadFailed"),
  },
  "search-play": {
    title: "Play dialog: results, nothing started",
    mocks: { "GET /api/devices": deviceList([{ ...D1, name: LONG_NAME }, D2]) },
    actions: steps(browse, search),
    ready: all(results, says(".rs-dock", "browse.idleHint")),
  },
  "search-play-starting": {
    title: "Play dialog: station starts",
    matrix: "compact",
    mocks: { [NP]: now(STANDBY), [PLAY]: "hang" },
    actions: steps(browse, search, playFirst),
    ready: says(".rs-dock", "browse.starting", { device: D1.name }),
  },
  "search-play-buffering": {
    title: "Play dialog: speaker buffers",
    matrix: "compact",
    mocks: { [NP]: now(STANDBY), [PLAY]: started("Radio Nummer 1") },
    actions: steps(
      browse,
      search,
      playFirst,
      speakerReports({ ...radioOn, state: "BUFFERING_STATE" })
    ),
    ready: says(".rs-dock", "browse.buffering", { device: D1.name }),
  },
  "search-play-playing": {
    title: "Play dialog: station plays",
    mocks: { [NP]: now(STANDBY), [PLAY]: started("Radio Nummer 1") },
    actions: steps(
      browse,
      search,
      playFirst,
      speakerReports({ ...radioOn, state: "BUFFERING_STATE" }),
      async (ctx) => {
        ctx.mock({ [NP]: now(radioOn) });
        await speakerReports(radioOn)(ctx);
      }
    ),
    ready: says(".rs-dock", "browse.nowPlayingOn", { device: D1.name }),
  },
  "search-play-failed": {
    title: "Play dialog: station cannot be played",
    mocks: { [NP]: now(STANDBY), [PLAY]: problem(503, "device_unreachable") },
    actions: steps(browse, search, playFirst),
    ready: all(says(".rs-dock", "browse.failedTitle"), sees(".rs-dock .btn")),
  },
  "search-play-not-set-up": {
    title: "Play dialog: the speaker is not set up (longest message)",
    mocks: { [NP]: now(STANDBY), [PLAY]: problem(409, "speaker_not_set_up") },
    actions: steps(browse, search, playFirst),
    ready: says(".rs-dock", "browse.notSetUp"),
  },
  "search-play-slot-picker": {
    title: "Play dialog: choose a preset to save to",
    actions: steps(browse, search, click(".rs-item .dlb-acts .btn", 1)),
    ready: sees(`${dialog} .pn-slot`),
  },
  "search-play-stream": {
    title: "Play dialog: own stream",
    matrix: "compact",
    actions: steps(browse, manual, url("http://example.test/a.mp3")),
    ready: sees(".rs-manual .rs-submit"),
  },
  "search-play-detail": {
    title: "Play dialog: station details with play and save",
    matrix: "compact",
    actions: steps(browse, search, click(".rs-open")),
    ready: sees(".sd-acts .btn-primary"),
  },
});

const dlna = source("dlna-mode");
const openDlna = steps(assign, dlna);
const openServer = steps(openDlna, click(".dsl-acts .btn"), sees(".dlb"));
const playServer = steps(browse, dlna, click(".dsl-acts .btn"), sees(".dlb-row"));
const rows = sees(".dlb-row");
const typed =
  (text: string, library = false) =>
  async ({ page, advance }: Ctx) => {
    await page.locator(".dlb-filter input").first().fill(text);
    if (library) {
      const whole = page.locator(".dlb-filter .rs-sub-seg button, .rs-ctx .rs-sub-seg button");
      if (await whole.count()) await whole.last().click();
    }
    await advance(1);
  };
/** A folder of the server fails or changes; the root stays as it is. */
const inFolder = (reply: Reply): Mocks => ({
  [BROWSE]: (r) => (r.url().includes("object_id=0&") ? dlnaPage(ROOT_ITEMS) : reply),
});
const openFolder = (nth = 0) => click(".dlb-row button.dlb-title", nth);
const FAILS = { [NP]: now(STANDBY), [PLAY]: started("Bad", "loc") } as const;

const servers = group("dlna-dialog")({
  "dlna-loading": {
    title: "Media servers load",
    matrix: "compact",
    mocks: { [NATIVE]: "hang" },
    actions: openDlna,
    ready: says(".dsl-loading", "dlna.servers.loading"),
  },
  "dlna-servers": {
    title: "Media servers in every state",
    mocks: {
      [NATIVE]: nativeList([
        NAS,
        server("new", "Neuer Server", "not_enabled"),
        server("gone", "Wohnzimmer-PC (MiniDLNA auf Raspberry Pi 4)", "unavailable"),
        server("wait", UNBROKEN_NAME, "pending"),
      ]),
    },
    actions: openDlna,
    ready: sees(".dsl-row", 4),
  },
  "dlna-searching": {
    title: "Known servers shown, the network search still runs",
    matrix: "compact",
    mocks: {
      [NATIVE]: (r) =>
        r.url().includes("discover=false")
          ? nativeList([NAS, server("gone", "Alter Server", "unavailable")])
          : "hang",
    },
    actions: openDlna,
    ready: says(".dsl-loading", "dlna.servers.searching"),
  },
  "dlna-search-failed": {
    title: "Known servers shown, the network search failed",
    matrix: "compact",
    mocks: {
      [NATIVE]: (r) =>
        r.url().includes("discover=false") ? nativeList([NAS]) : problem(500, "internal_error"),
    },
    actions: steps(openDlna, async ({ advance }) => advance(2)),
    ready: says(".dsl-loading", "dlna.servers.searchFailed"),
  },
  "dlna-none": {
    title: "No media server found",
    mocks: { [NATIVE]: nativeList([]) },
    actions: openDlna,
    ready: sees(".dsl-empty"),
  },
  "dlna-error": {
    title: "Media servers cannot be loaded",
    mocks: { [NATIVE]: problem(500, "internal_error") },
    actions: steps(openDlna, async ({ advance }) => advance(2)),
    ready: says(dialog, "dlna.servers.loadError"),
  },
  "dlna-speaker-unreachable": {
    title: "Media servers: the speaker is unreachable",
    matrix: "compact",
    mocks: { [NATIVE]: problem(503, "device_unreachable") },
    actions: steps(openDlna, async ({ advance }) => advance(2)),
    ready: sees(`${dialog} .rs-dlna [role="alert"], ${dialog} .rs-dlna p`),
  },
  "dlna-migration-failed": {
    title: "The speaker could not be prepared for media servers",
    matrix: "compact",
    mocks: {
      [NATIVE]: nativeList([server("new", "Neuer Server", "not_enabled")], {
        migration_failed: true,
        migration_reason: "Sources.xml is read-only",
      }),
    },
    actions: openDlna,
    ready: says(dialog, "dlna.servers.migrationFailedTitle"),
  },
  "dlna-no-account": {
    title: "The speaker is not set up: no media servers",
    matrix: "compact",
    mocks: {
      [NATIVE]: nativeList([server("new", "Neuer Server", "not_enabled")], {
        speaker_has_account: false,
      }),
    },
    actions: openDlna,
    ready: says(dialog, "dlna.servers.noAccountTitle"),
  },
  "dlna-hidden": {
    title: "Some media servers are hidden",
    matrix: "compact",
    mocks: {
      [NATIVE]: nativeList([NAS, server("x", "Fernseher")]),
      "GET /api/dlna/search-settings": {
        json: [{ server_id: "x", name: "Fernseher", hidden: true, state: "ok", enabled: true }],
      },
    },
    actions: openDlna,
    ready: sees(".dsl-hidden"),
  },
  "dlna-same-host": {
    title: "Two media servers at one address",
    matrix: "compact",
    mocks: { [NATIVE]: nativeList([NAS, server("b", "Zweiter Server")]) },
    actions: openDlna,
    ready: says(dialog, "dlna.servers.sameHostTitle"),
  },
  "dlna-enabling": {
    title: "A media server is being set up",
    matrix: "compact",
    mocks: {
      [NATIVE]: nativeList([server("new", "Neuer Server", "not_enabled")]),
      "PUT /api/dlna/native/*/servers/*": "hang",
    },
    actions: steps(openDlna, click(".dsl-acts .btn")),
    ready: sees(".dsl-acts .btn:disabled, .dsl-acts .btn[aria-busy=true]"),
  },
  "dlna-enable-error": {
    title: "A media server cannot be set up",
    mocks: {
      [NATIVE]: nativeList([server("new", "Neuer Server", "not_enabled")]),
      "PUT /api/dlna/native/*/servers/*": problem(502, "dlna_speaker_no_account"),
    },
    actions: steps(openDlna, click(".dsl-acts .btn")),
    ready: sees(`${dialog} .dsl [role="alert"]`),
  },
  "dlna-remove-dialog": {
    title: "Remove a media server: confirmation over the dialog",
    actions: steps(openDlna, click(".dsl-acts .btn-danger-outline")),
    ready: sees('dialog[role="alertdialog"]'),
  },
  "dlna-remove-slots": {
    title: "Remove a media server that presets still use",
    matrix: "compact",
    mocks: {
      "DELETE /api/dlna/native/*/servers/*": problem(409, "dlna_native_slots_affected", {
        slots: [3, 5],
      }),
    },
    actions: steps(
      openDlna,
      click(".dsl-acts .btn-danger-outline"),
      click('[data-testid="confirm-dialog-confirm"]')
    ),
    ready: says('dialog[role="alertdialog"]', "dlna.servers.removeAnyway"),
  },
  "dlna-remove-error": {
    title: "A media server cannot be removed",
    matrix: "compact",
    mocks: { "DELETE /api/dlna/native/*/servers/*": problem(500, "internal_error") },
    actions: steps(
      openDlna,
      click(".dsl-acts .btn-danger-outline"),
      click('[data-testid="confirm-dialog-confirm"]')
    ),
    ready: says(dialog, "dlna.servers.removeFailed"),
  },
  "dlna-folder": {
    title: "Top folder of a media server with long names",
    actions: openServer,
    ready: rows,
  },
  "dlna-folder-loading": {
    title: "A folder loads",
    matrix: "compact",
    mocks: { [BROWSE]: "hang" },
    actions: openServer,
    ready: sees(".dlb-loading"),
  },
  "dlna-folder-deep": {
    title: "Open folder: path, whole folder and tracks",
    mocks: inFolder(
      dlnaPage([
        ...Array.from({ length: 12 }, (_, i) => dlnaTrack(`a${i}`, `Titel ${i + 1}`)),
        dlnaTrack("long", LONG_STATION),
      ])
    ),
    actions: steps(openServer, openFolder(2), sees(".dlb-row--folder")),
    ready: sees(".dlb-crumb--current"),
  },
  "dlna-folder-empty": {
    title: "Empty folder",
    matrix: "compact",
    mocks: inFolder(dlnaPage([])),
    actions: steps(openServer, openFolder()),
    ready: says(".dlb-empty", "dlna.browser.empty"),
  },
  ...Object.fromEntries(
    (
      [
        ["timeout", problem(504, "dlna_server_timeout"), "dlna.browser.serverTimeout"],
        ["not-found", problem(404, "dlna_server_not_found"), "dlna.browser.serverNotFound"],
        ["error", problem(502, "dlna_upstream_error"), "dlna.browser.error"],
      ] as const
    ).map(([name, reply, text]): [string, State] => [
      `dlna-folder-${name}`,
      {
        title: `A folder cannot be loaded (${name})`,
        matrix: name === "timeout" ? "full" : "compact",
        mocks: inFolder(reply),
        actions: steps(openServer, openFolder()),
        ready: says(`${dialog} [role="alert"]`, text),
      },
    ])
  ),
  "dlna-folder-gone": {
    title: "The folder no longer exists: back at the top with a notice",
    matrix: "compact",
    mocks: inFolder(problem(404, "dlna_object_not_found")),
    actions: steps(openServer, openFolder()),
    ready: says(dialog, "dlna.browser.objectGone"),
  },
  "dlna-folder-paged": {
    title: "Large folder: next page fails",
    matrix: "compact",
    mocks: {
      [BROWSE]: (r) =>
        r.url().includes("starting_index=0")
          ? dlnaPage(
              Array.from({ length: 50 }, (_, i) => dlnaFolder(`f${i}`, `Album ${i + 1}`)),
              { has_more: true, next_index: 50, total_matches: 340 }
            )
          : problem(504, "dlna_server_timeout"),
    },
    actions: steps(openServer, async ({ page }) => {
      await page.locator(".dlb-row").nth(49).scrollIntoViewIfNeeded();
      await page.locator('.dlb p[role="alert"]').scrollIntoViewIfNeeded();
    }),
    ready: sees('.dlb p[role="alert"]'),
  },
  "dlna-folder-hires": {
    title: "Tracks and a folder the speaker cannot play (Hi-Res FLAC)",
    mocks: {
      [BROWSE]: dlnaPage([
        dlnaFolder("hires", "Studio Masters 24 Bit"),
        dlnaTrack("h1", "Angel (Remastered)", HIRES),
        dlnaTrack("h2", "Risingson"),
      ]),
      "GET /api/dlna/servers/*/folder-playability": {
        json: { folders: [{ object_id: "hires", playability: "unplayable" }] },
      },
    },
    actions: openServer,
    ready: all(sees(".dlb-flac"), sees(".dlb-row--why")),
  },
  "dlna-filter-none": {
    title: "Folder filter without a match",
    matrix: "compact",
    actions: steps(openServer, typed("zzz")),
    ready: says(".dlb-empty", "dlna.browser.noMatches"),
  },
  "dlna-library-results": {
    title: "Library search: results, more available, incomplete",
    mocks: { [LIBRARY]: dlnaPage(ROOT_ITEMS, { more_hits: true, partial: true }) },
    actions: steps(openServer, typed("angel", true)),
    ready: says(dialog, "dlna.search.moreHits"),
  },
  "dlna-library-short": {
    title: "Library search: too few characters",
    matrix: "compact",
    actions: steps(openServer, typed("a", true)),
    ready: says(".dlb-empty", "dlna.search.minLength"),
  },
  "dlna-library-loading": {
    title: "Library search runs",
    matrix: "compact",
    mocks: { [LIBRARY]: "hang" },
    actions: steps(openServer, typed("angel", true)),
    ready: says(".dlb-loading", "dlna.search.searching"),
  },
  "dlna-library-none": {
    title: "Library search without results",
    matrix: "compact",
    mocks: { [LIBRARY]: dlnaPage([]) },
    actions: steps(openServer, typed("angel", true)),
    ready: says(".dlb-empty", "dlna.search.noResults"),
  },
  "dlna-library-error": {
    title: "Library search fails: field filters the folder instead",
    matrix: "compact",
    mocks: { [LIBRARY]: problem(504, "dlna_server_timeout") },
    actions: steps(openServer, typed("angel", true)),
    ready: sees(".ls-note"),
  },
  "dlna-library-server-error": {
    title: "Library search fails for an unknown reason: error with retry",
    matrix: "compact",
    mocks: { [LIBRARY]: problem(500, "internal_error") },
    actions: steps(openServer, typed("angel", true)),
    ready: says(`${dialog} [role="alert"]`, "dlna.search.error"),
  },
  ...Object.fromEntries(
    (["userOff", "autoSlow", "autoError", "unsupported"] as const).map((state): [string, State] => [
      `dlna-library-${state}`,
      {
        title: `Library search is off (${state}): note at the field`,
        matrix: state === "autoSlow" ? "full" : "compact",
        mocks: { [NATIVE]: nativeList([server("nas", "NAS Musik", "ready", [state, false])]) },
        actions: openServer,
        ready: sees(".ls-note"),
      },
    ])
  ),
  "dlna-library-opened": {
    title: "Folder opened from the search results: way back",
    matrix: "compact",
    actions: steps(openServer, typed("angel", true), sees(".dlb-row"), openFolder()),
    ready: sees(".dlb-ret"),
  },
  "dlna-albums-error": {
    title: "The album view cannot be opened",
    matrix: "compact",
    mocks: { "GET /api/dlna/servers/*/album-root": problem(504, "dlna_server_timeout") },
    actions: steps(openServer, click(".rs-album")),
    ready: says(`${dialog} [role="alert"]`, "dlna.browser.serverTimeout"),
  },
  "dlna-save-warning": {
    title: "Save a folder that starts with a cover image: warning",
    mocks: {
      "GET /api/dlna/servers/*/first-child-audio": {
        json: { first_child_is_audio: false, first_child_is_container: false },
      },
    },
    actions: steps(openServer, click(".dlb-select")),
    ready: says(".dlp", "dlna.save.noAudioFirst"),
  },
  "dlna-save-busy": {
    title: "A folder is checked before saving",
    matrix: "compact",
    mocks: { "GET /api/dlna/servers/*/first-child-audio": "hang" },
    actions: steps(openServer, click(".dlb-select")),
    ready: sees(".dlp > .dlp-loading"),
  },
  "dlna-save-error": {
    title: "A folder cannot be saved: error at the presets",
    matrix: "compact",
    mocks: { "POST /api/presets/dlna": problem(504, "dlna_server_timeout") },
    actions: steps(openServer, click(".dlb-select")),
    ready: says('[data-testid="error-message"]', "errors.api.dlna_server_timeout"),
  },
  "dlna-edit-loading": {
    title: "Change a DLNA preset: its place on the server is looked up",
    matrix: "compact",
    mocks: { "GET /api/dlna/servers": "hang", "GET /api/dlna/servers/*/objects/path": "hang" },
    actions: edit(3),
    ready: says(".dlp-loading", "dlna.pane.loading"),
  },
  "dlna-edit": {
    title: "Change a DLNA preset: opens at the saved folder",
    matrix: "compact",
    actions: edit(3),
    ready: all(rows, sees(".rs-delete-btn")),
  },
  ...Object.fromEntries(
    (["server", "object"] as const).map((what): [string, State] => [
      `dlna-edit-${what}-gone`,
      {
        title: `Change a DLNA preset: its ${what} no longer exists`,
        matrix: "compact",
        mocks: {
          "GET /api/dlna/servers/*/objects/path": problem(404, `dlna_${what}_not_found`),
          ...(what === "server" ? { [NATIVE]: nativeList([server("new", "Neuer Server")]) } : {}),
        },
        actions: edit(3),
        ready: says(".dlp", `dlna.pane.${what}Gone`),
      },
    ])
  ),
  "dlna-play": {
    title: "Play dialog: folder with play and save per row",
    mocks: { "GET /api/devices": deviceList([{ ...D1, name: LONG_NAME }, D2]) },
    actions: playServer,
    ready: sees(".rs-dock"),
  },
  "dlna-play-starting": {
    title: "Play dialog: a folder starts",
    matrix: "compact",
    mocks: { [NP]: now(STANDBY), [PLAY]: "hang" },
    actions: steps(playServer, playFirst),
    ready: says(".rs-dock", "browse.starting", { device: D1.name }),
  },
  "dlna-play-playing": {
    title: "Play dialog: a folder plays",
    matrix: "compact",
    mocks: FAILS,
    actions: steps(
      playServer,
      playFirst,
      speakerReports({ ...DLNA_PLAYING, state: "BUFFERING_STATE", location: "loc" }),
      async (ctx) => {
        ctx.mock({ [NP]: now({ ...DLNA_PLAYING, location: "loc" }) });
        await speakerReports({ ...DLNA_PLAYING, location: "loc" })(ctx);
      }
    ),
    ready: says(".rs-dock", "browse.nowPlayingOn", { device: D1.name }),
  },
  "dlna-play-failed": {
    title: "Play dialog: the speaker cannot start an album (finding F-01)",
    mocks: FAILS,
    actions: steps(playServer, playFirst, async ({ advance }) => advance(6)),
    ready: all(says(".rs-dock", "browse.failedDlna"), sees(".rs-dock .btn")),
  },
  "dlna-play-failed-data": {
    title: "Play dialog: failed because of invalid server data",
    matrix: "compact",
    mocks: {
      ...FAILS,
      "GET /api/dlna/servers/*/start-failure": { json: { cause: "unreadable_listing" } },
    },
    actions: steps(playServer, playFirst, async ({ advance }) => advance(6)),
    ready: says(".rs-dock", "browse.failedServerData"),
  },
  "dlna-play-failed-format": {
    title: "Play dialog: failed because of the format",
    matrix: "compact",
    mocks: FAILS,
    actions: steps(playServer, playFirst, (ctx) =>
      ctx.emit("source_error", {
        device_id: D1.device_id,
        code: 1604,
        name: "ERROR",
        severity: "error",
      })
    ),
    ready: says(".rs-dock", "browse.failedFormat"),
  },
});

const combinations = group("combinations")({
  "combo-dialog-offline": {
    title: "Offline with the play dialog open: folder error in the dialog, notice behind it",
    actions: steps(playServer, async (ctx) => {
      ctx.mock({ [BROWSE]: "abort", "GET /health": "abort" });
      await openFolder()(ctx);
      await ctx.page.context().setOffline(true);
    }),
    ready: all(sees(`${dialog} [role="alert"]`), async ({ page }) =>
      expect(page.locator(banner)).toBeAttached()
    ),
  },
  "combo-dialog-toast": {
    title: "A command fails, then a dialog is opened over the toast",
    mocks: {
      "POST /api/devices/*/key": problem(503, "device_unreachable"),
      "GET /api/presets/*": { json: [preset(1, "Sender", { station_favicon: BROKEN_ART_URL })] },
    },
    actions: steps(
      sees('[data-testid="preset-empty-6"]'),
      click('[data-test="dv-PLAY_PAUSE"]'),
      sees(".toast-error"),
      assign
    ),
    ready: all(sees(".rs-search"), async ({ page }) =>
      expect(page.locator(".toast-error")).toBeAttached()
    ),
  },
  "combo-dialog-two-errors": {
    title: "Play dialog with a search error and a failed start together",
    mocks: { [NP]: now(STANDBY), [PLAY]: problem(409, "speaker_not_set_up") },
    actions: steps(browse, search, playFirst, sees(".rs-dock [role=alert]"), async (ctx) => {
      ctx.mock({ [SEARCH]: problem(502) });
      await search(ctx, "anderes");
    }),
    ready: all(sees(".search-error"), sees(".rs-dock [role=alert]")),
  },
});

export const dialogScenarios = [...radio, ...servers, ...combinations];
