/**
 * Mock data of the audit. Shapes follow apps/backend/openapi.yaml. Names cover short, long and
 * unbreakable text; the default answers describe one healthy household.
 */
import type { components } from "../../../src/api/generated/schema";
import type { DeviceStereoInfo, StereoPair } from "../../../src/api/stereoPairs";
import { DEVICES, SCAN_RESULT } from "../../e2e/support/wizardMocks";
import type { Mocks, Reply } from "./types";

type Schemas = components["schemas"];

export const NOW = new Date("2026-10-21T10:00:00Z");
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
export const inFuture = (minutes: number) => ago(-minutes);

export const LONG_NAME = "Lautsprecher im Schlafzimmer der Großeltern oben links";
export const UNBROKEN_NAME = "Wohnzimmerlautsprecherkombination_Erdgeschoss";
export const LONG_STATION =
  "Bayern 3 mit einem sehr langen Sendernamen ohne Leerzeichen_und_noch_mehr_Text";

const ART = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64"
);
export const ART_URL = "https://img.example.test/art.png";
export const BROKEN_ART_URL = "https://img.example.test/broken.png";

export type DeviceMock = (typeof DEVICES)[number] &
  Partial<DeviceStereoInfo> & { last_seen: string };

export const devices: DeviceMock[] = DEVICES.map((d) => ({
  ...d,
  last_seen: ago(1),
  stereo_capable: false,
  oct_provisioned: true,
  stereo_ineligible_reason: "not_capable",
}));
export const [D1, D2, D3, D4, D5] = devices as [
  DeviceMock,
  DeviceMock,
  DeviceMock,
  DeviceMock,
  DeviceMock,
];
export const three = [D1, { ...D2, name: LONG_NAME }, D3];
export const deviceList = (list: readonly DeviceMock[]): Reply => ({
  json: { count: list.length, devices: list },
});

export const home = (id = D1.device_id) => `/?device=${id}`;

/** RFC 9457 error body as the backend sends it. */
export const problem = (
  status: number,
  code?: string,
  extra?: Record<string, unknown>,
  detail = "Backend text that must not reach the user"
): Reply => ({
  status,
  json: { type: "error", title: "Error", status, detail, code, extra },
});

export const now = (state: Partial<Schemas["NowPlayingResponse"]> & Record<string, unknown>) => ({
  json: { source: "STANDBY", state: "STOP_STATE", online: true, ...state },
});
export const RADIO = {
  source: "LOCAL_INTERNET_RADIO",
  state: "PLAY_STATE",
  station_name: "Radio Paradise",
  artist: "Massive Attack",
  track: "Teardrop",
  artwork_url: ART_URL,
};
export const RADIO_LONG = {
  ...RADIO,
  station_name: LONG_STATION,
  artist: "Eine Künstlerin mit einem außergewöhnlich langen Namen und Orchester",
  track: "Ein ebenfalls sehr langer Titel, der garantiert nicht in eine Zeile passt",
};
export const DLNA_PLAYING = {
  source: "STORED_MUSIC",
  state: "PLAY_STATE",
  dlna: true,
  station_name: "Mezzanine",
  artist: "Massive Attack",
  track: "Angel",
  album: "Mezzanine",
  artwork_url: ART_URL,
  shuffle_setting: "SHUFFLE_ON",
  repeat_setting: "REPEAT_ALL",
  skip_enabled: true,
  skip_previous_enabled: true,
};
export const STANDBY = { source: "STANDBY", state: "STOP_STATE" };

export const preset = (
  n: number,
  station_name: string,
  more: Partial<Schemas["PresetResponse"]> = {}
) => ({
  id: n,
  device_id: D1.device_id,
  preset_number: n,
  station_uuid: `radio-${n}`,
  station_name,
  station_url: `http://example.test/${n}.mp3`,
  source: "INTERNET_RADIO",
  source_tab: "radiobrowser",
  created_at: ago(9000),
  updated_at: ago(9000),
  ...more,
});
export const presets = [
  preset(1, "Radio Paradise", { station_favicon: ART_URL }),
  preset(2, LONG_STATION),
  preset(3, "Mezzanine", {
    dlna: true,
    source_tab: "dlna",
    station_artist: "Massive Attack",
    source_account: "nas/0",
    station_url: "bad",
  }),
  preset(4, "Deutschlandfunk Kultur", { station_favicon: BROKEN_ART_URL }),
  preset(5, UNBROKEN_NAME, {
    dlna: true,
    source_tab: "dlna",
    station_artist: "Verschiedene Interpreten und das Rundfunk-Sinfonieorchester Berlin",
  }),
];

export const recents = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    name: i === 1 ? LONG_STATION : i === 0 ? "Radio Paradise" : `Album Nummer ${i + 1}`,
    source: ["LOCAL_INTERNET_RADIO", "LOCAL_INTERNET_RADIO", "STORED_MUSIC", "SPOTIFY"][i % 4],
    image_url: i % 3 === 0 ? ART_URL : null,
    played_at: ago(i * 700 + 5),
    playable: true,
    stream_url: i % 4 < 2 ? "http://example.test/r.mp3" : null,
    tunein_id: null,
  }));

export const zone = (members: readonly DeviceMock[]) => ({
  master_id: members[0]!.device_id,
  master_ip: members[0]!.ip,
  is_master: true,
  members: members.map((d, i) => ({
    device_id: d.device_id,
    ip_address: d.ip,
    role: i === 0 ? "master" : "slave",
    name: d.name,
  })),
});

export const PAIR_ID = 7;
const pairFields = (role: "LEFT" | "RIGHT") => ({
  model: "SoundTouch 10",
  stereo_capable: true,
  oct_provisioned: true,
  stereo_ineligible_reason: "in_pair" as const,
  stereo_pair_id: PAIR_ID,
  stereo_role: role,
  stereo_master: role === "LEFT",
  stereo_partner_name: role === "LEFT" ? "Büro rechts" : "Büro links",
  stereo_master_name: "Büro links",
  stereo_pair_name: "Büro Stereo",
});
export const PAIR_LEFT: DeviceMock = { ...D2, name: "Büro links", ...pairFields("LEFT") };
export const PAIR_RIGHT: DeviceMock = { ...D3, name: "Büro rechts", ...pairFields("RIGHT") };
export const st10 = (
  device: DeviceMock,
  reason: DeviceStereoInfo["stereo_ineligible_reason"] = null
): DeviceMock => ({
  ...device,
  model: "SoundTouch 10",
  stereo_capable: true,
  oct_provisioned: reason !== "not_provisioned",
  stereo_ineligible_reason: reason,
});
export const pair = (more: Partial<StereoPair> = {}): StereoPair => ({
  id: PAIR_ID,
  name: "Büro Stereo",
  status: "active",
  source: "oct",
  warnings: [],
  members: [
    { device_id: PAIR_LEFT.device_id, name: PAIR_LEFT.name, role: "LEFT", reachable: true },
    { device_id: PAIR_RIGHT.device_id, name: PAIR_RIGHT.name, role: "RIGHT", reachable: true },
  ],
  ...more,
});

const searchStatus = (
  state: Schemas["DlnaSearchStatus"]["state"],
  enabled: boolean
): Schemas["DlnaSearchStatus"] => ({
  state,
  enabled,
  user_choice: state === "userOff" ? "off" : state === "userOnFailed" ? "on" : null,
  probed_at: state === "untested" ? null : ago(3000),
  error_code: state === "autoError" ? "701" : null,
  failed_at: state === "runtime" ? ago(60) : null,
  timeout_seconds: 10,
});
export const server = (
  server_id: string,
  name: string,
  state: Schemas["NativeServer"]["state"] = "ready",
  search: [Schemas["DlnaSearchStatus"]["state"], boolean] = ["ok", true]
): Schemas["NativeServer"] => ({
  server_id,
  name,
  state,
  discovered: state !== "unavailable",
  host: "192.168.1.20",
  search: search[1],
  search_status: searchStatus(...search),
});
export const NAS = server("nas", "NAS Musik");
export const nativeList = (
  servers: Schemas["NativeServer"][],
  more: Partial<Schemas["NativeServerList"]> = {}
): Reply => ({
  json: {
    servers,
    migration_failed: false,
    migration_reason: null,
    speaker_has_account: true,
    ...more,
  },
});
export const searchSetting = (
  id: string,
  name: string,
  state: Schemas["DlnaSearchStatus"]["state"],
  enabled: boolean,
  hidden = false
) => ({
  ...searchStatus(state, enabled),
  server_id: id,
  name,
  host: `192.168.1.${20 + id.length}`,
  hidden,
});

export const dlnaFolder = (id: string, title: string, child_count = 12) => ({
  id,
  parent_id: "0",
  title,
  is_container: true,
  child_count,
});
export const dlnaTrack = (id: string, title: string, more: Record<string, unknown> = {}) => ({
  id,
  parent_id: "0",
  title,
  is_container: false,
  artist: "Massive Attack",
  album: "Mezzanine",
  media_class: "object.item.audioItem.musicTrack",
  resource_url: `http://192.168.1.20/${id}.mp3`,
  protocol_info: "http-get:*:audio/mpeg:*",
  duration: "0:05:30",
  album_art_url: null,
  ...more,
});
export const HIRES = {
  protocol_info: "http-get:*:audio/x-flac:*",
  bits_per_sample: 24,
  sample_frequency: 96000,
  audio_channels: 2,
};
export const dlnaPage = (items: unknown[], more: Record<string, unknown> = {}): Reply => ({
  json: {
    server_id: "nas",
    object_id: "0",
    items,
    starting_index: 0,
    number_returned: items.length,
    total_matches: items.length,
    next_index: items.length,
    has_more: false,
    more_hits: false,
    partial: false,
    ...more,
  },
});
export const ROOT_ITEMS = [
  dlnaFolder("albums", "Alben", 340),
  dlnaFolder("bad", "Bad", 17),
  dlnaFolder("long", "Die komplette Sammlung aller Sinfonien, Konzerte und Kammermusikwerke", 1),
  dlnaFolder("unbroken", "Unveröffentlichte_Aufnahmen_aus_dem_Proberaum_1997_bis_2003", 5),
  dlnaTrack("t1", "Angel", { album_art_url: ART_URL }),
  dlnaTrack("t2", "Ein sehr langer Songtitel, der auf keinem Telefon in eine Zeile passen kann", {
    artist: "Eine Künstlerin mit einem außergewöhnlich langen Namen",
  }),
];

export const station = (i: number, more: Record<string, unknown> = {}) => ({
  uuid: `st-${i}`,
  name: i === 1 ? LONG_STATION : `Radio Nummer ${i + 1}`,
  url: `http://example.test/${i}.mp3`,
  country: i === 2 ? "The United Kingdom Of Great Britain And Northern Ireland" : "Germany",
  favicon: i % 3 === 0 ? ART_URL : i % 3 === 1 ? BROKEN_ART_URL : null,
  codec: "MP3",
  bitrate: 128,
  tags: ["pop", "rock", "80s"],
  provider: "tunein",
  ...more,
});
export const stationPage = (count: number, has_more = false): Reply => ({
  json: { stations: Array.from({ length: count }, (_, i) => station(i)), has_more },
});

export const alarm = (id: number, more: Partial<Schemas["Alarm"]> = {}): Schemas["Alarm"] => ({
  id,
  device_ids: [D1.device_id],
  time: "06:30",
  time_zone: "Europe/Berlin",
  days: [0, 1, 2, 3, 4],
  preset: 1,
  duration: 30,
  raise_volume: true,
  enabled: true,
  next_run_at: inFuture(1200),
  last_run_at: ago(240),
  last_result: "played",
  last_results: [{ device_id: D1.device_id, result: "played" }],
  ...more,
});
export const alarmList = (alarms: Schemas["Alarm"][]): Reply => ({
  json: { server_time: NOW.toISOString(), time_zone: "Europe/Berlin", alarms },
});

export const backup = (i: number): Schemas["ServerBackupResponse"] => ({
  id: `b${i}`,
  created_at: ago(1440 * i + 60),
  size: 20_480 * (i + 1),
  sha256: "0".repeat(64),
  file_count: 7,
});

const range = { minimum: -9, maximum: 0, default: 0, step: 1 };
export const SPEAKER_FULL: Schemas["SpeakerSettings"] = {
  device_id: D1.device_id,
  reachable: true,
  probed_at: ago(600),
  support: {
    language: true,
    clock_display: true,
    clock_time: true,
    auto_standby: true,
    bass: range,
    balance: { ...range, minimum: -7, maximum: 7 },
    treble: { ...range, minimum: -100, maximum: 100, step: 25 },
    tone_bass: { ...range, minimum: -100, maximum: 100, step: 25 },
    center_level: { ...range, minimum: -80, maximum: 80, step: 10 },
    surround_level: { ...range, minimum: -80, maximum: 80, step: 10 },
    audio_modes: ["AUDIO_MODE_NORMAL", "AUDIO_MODE_DIALOG"],
    bluetooth: true,
  },
  values: {
    language: 2,
    clock_display: true,
    clock_format: "24",
    clock_time: NOW.toISOString(),
    auto_standby: true,
    bass: -3,
    balance: 0,
    treble: 25,
    tone_bass: -25,
    center_level: 10,
    surround_level: 0,
    audio_mode: "AUDIO_MODE_NORMAL",
  },
};

const finding = (code: string, status: Schemas["Finding"]["status"]) => ({
  id: code,
  code,
  title: code,
  status,
  confidence: "verified",
  evidence: {},
  scope: "this speaker",
  impact: "None.",
  next_step: "Nothing to do.",
});
export const diagnosis = (...codes: [string, Schemas["Finding"]["status"]][]): Reply => ({
  json: {
    device_id: D1.device_id,
    collected_at: ago(2),
    findings: codes.map(([c, s]) => finding(c, s)),
  },
});
export const DIAGNOSIS_OK = diagnosis(["reachable.ok", "ok"], ["identity.ok", "ok"]);
export const DIAGNOSIS_GONE = diagnosis(["reachable.no_answer", "problem"]);
export const DIAGNOSIS_RESTORED = diagnosis(
  ["reachable.ok", "ok"],
  ["identity.ok", "ok"],
  ["marge.bose_cloud", "ok"]
);
export const DIAGNOSIS_ALL = diagnosis(
  ["reachable.ok", "ok"],
  ["firmware.unknown", "unknown"],
  ["marge.other_host", "problem"],
  ["account.mismatch", "problem"],
  ["marge_sync.unmatched", "warning"],
  ["live.interrupted", "warning"],
  ["network.weak", "warning"],
  ["services.radio_unavailable", "problem"],
  ["language.not_set", "warning"],
  ["future.code", "unknown"]
);

export const diagnostics = (list: readonly DeviceMock[]): Reply => ({
  json: {
    server: {
      version: "3.0.0",
      python_version: "3.13.1",
      platform: "Linux-6.12.47+rpt-rpi-v8-aarch64-with-glibc2.41",
      discovery_enabled: true,
      mock_mode: false,
      log_level: "INFO",
      manual_device_ips: 2,
      timestamp: NOW.toISOString(),
    },
    devices: list.map((d, i) => ({
      ...d,
      last_seen: [ago(1), ago(12), ago(4000), null][i % 4],
      setup_status: ["configured", "pending", "outdated", "failed", "unconfigured"][i % 5],
      ssh_permanent: i % 2 === 0,
      setup_completed_at: null,
    })),
    db_stats: { devices: list.length, presets: 42 },
  },
});

const instructions = {
  model_name: "SoundTouch 20",
  display_name: "SoundTouch 20",
  usb_port_type: "micro-usb",
  usb_port_types: ["micro-usb", "usb-a"],
  usb_port_location: "Rückseite, neben dem Netzanschluss",
  adapter_needed: true,
  adapter_recommendation: "Micro-USB auf USB-A (OTG)",
  image_url: null,
  notes: [],
};

export const OK: Reply = { json: { success: true, message: "ok" } };
export const HEALTH = {
  status: "healthy",
  service: "opencloudtouch",
  version: "3.0.0",
  build: "official",
  uptime: 86_400,
  config: { discovery_enabled: true },
};
const SUPPORTERS =
  "name,type,amount,monthly,first\n" +
  ["Anna", "Hans-Peter Müller-Lüdenscheidt", "J.", "The Vintage Audio Preservation Society", "Zoë"]
    .map((n, i) => `${n},${i === 1 ? "monthly" : "one-time"},${50 - i * 7},5,2026-0${i + 1}-01`)
    .join("\n");

export const SCAN_OK = SCAN_RESULT;

/** A healthy household with twelve speakers; scenarios override single answers. */
export const defaultMocks: Mocks = {
  "GET https://img.example.test/broken.png": { status: 404, body: "", contentType: "text/plain" },
  "GET https://img.example.test/*": { body: ART, contentType: "image/png" },
  "GET https://api.github.com/repos/*/*/releases/latest": {
    json: { tag_name: "v3.0.0", html_url: "https://github.com/x/releases/tag/v3.0.0" },
  },
  "GET /supporters.csv": { body: SUPPORTERS, contentType: "text/csv" },
  "GET /health": { json: HEALTH },
  "GET /api/devices": deviceList(three),
  "GET /api/devices/*/capabilities": {
    json: { device_id: D1.device_id, listed_sources: ["BLUETOOTH", "AUX", "STORED_MUSIC"] },
  },
  "GET /api/devices/*/now-playing": now(RADIO),
  "GET /api/devices/*/volume": { json: { actual: 40, target: 40, muted: false } },
  "PUT /api/devices/*/volume": { json: { actual: 40, target: 40, muted: false } },
  "GET /api/devices/*/recents": { json: recents(14) },
  "GET /api/devices/*/sleep-timer": {
    json: { device_id: D1.device_id, server_time: NOW.toISOString(), ends_at: null },
  },
  "GET /api/devices/*/wake-timer": {
    json: { device_id: D1.device_id, server_time: NOW.toISOString(), wakes_at: null },
  },
  "GET /api/devices/*/settings": { json: SPEAKER_FULL },
  "GET /api/devices/*/backups": { json: [0, 1, 2].map(backup) },
  "GET /api/presets/*": { json: presets },
  // the app asks the speaker once when no preset is stored
  "POST /api/presets/*/sync": { json: { message: "ok", kept_stored_presets: false } },
  "GET /api/zones": { json: [] },
  "GET /api/stereo-pairs": { json: [] },
  "GET /api/alarms": alarmList([alarm(1)]),
  "GET /api/logs/level": { json: { level: "INFO" } },
  "GET /api/settings/manual-ips": { json: { ips: [] } },
  "GET /api/diagnostics": diagnostics(devices),
  "GET /api/diagnostics/devices/*": DIAGNOSIS_OK,
  "GET /api/dlna/servers": { json: [] },
  "GET /api/dlna/native": nativeList([NAS]),
  "GET /api/dlna/search-settings": { json: [searchSetting("nas", "NAS Musik", "ok", true)] },
  "GET /api/dlna/servers/*/browse": dlnaPage(ROOT_ITEMS),
  "GET /api/dlna/servers/*/search": dlnaPage(ROOT_ITEMS.slice(1)),
  "GET /api/dlna/servers/*/folder-playability": { json: { folders: [] } },
  "GET /api/dlna/servers/*/album-root": { json: { object_id: "albums" } },
  "GET /api/dlna/servers/*/objects/path": {
    json: {
      server_id: "nas",
      server_name: "NAS Musik",
      object_id: "bad",
      title: "Bad",
      is_container: true,
      path: [
        { object_id: "0", title: "NAS Musik" },
        { object_id: "albums", title: "Alben" },
      ],
    },
  },
  "GET /api/dlna/servers/*/first-child-audio": {
    json: { first_child_is_audio: true, first_child_is_container: false },
  },
  "GET /api/dlna/servers/*/start-failure": { json: { cause: "unknown" } },
  "GET /api/radio/search": stationPage(12),
  "GET /api/radio/station/*": { json: station(1, { homepage: "https://example.test/station" }) },
  "GET /bmx/tunein/v1/playback/station/*": {
    json: { audio: { streamUrl: "http://example.test/tunein.mp3" } },
  },
  "GET /api/wizard/audit-log": { json: { entries: [] } },
  "POST /api/wizard/audit-log": { json: { success: true, id: 1 } },
  "POST /api/wizard/audit-log/batch": { json: { success: true } },
  "GET /api/setup/instructions/*": { json: instructions },
  "GET /api/setup/wizard/server-info": {
    json: {
      server_url: "http://192.168.1.50:7778",
      server_ip: "192.168.1.50",
      default_port: 7778,
      supported_protocols: ["http"],
    },
  },
  "GET /api/setup/wizard/detect-strategy": {
    json: { proxy_available: false, strategy: "bmx_and_hosts", message: "" },
  },
  "POST /api/setup/wizard/validate-hostname": {
    json: {
      resolvable: true,
      resolved_ip: "192.168.1.50",
      matches_expected: true,
      oct_reachable: true,
      error: null,
      oct_error: null,
    },
  },
  "POST /api/setup/wizard/scan-backups": { json: SCAN_OK },
};
