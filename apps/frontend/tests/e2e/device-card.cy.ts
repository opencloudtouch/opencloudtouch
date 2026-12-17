/**
 * E2E: the device card on the Devices page (source switch, track keys, preset rows as toggles).
 *
 * The device list, now-playing, volume, presets and the device endpoints are mocked with cy.intercept, so the result
 * does not depend on the database or on real devices. Layout and axe of the card are covered by app-states.cy.ts.
 */
import { DEVICES, mockApi, visitDe } from "./support/wizardMocks";

const DEVICE = DEVICES[0]!;

const PRESETS = [
  {
    id: 1,
    device_id: DEVICE.device_id,
    preset_number: 1,
    station_uuid: "u1",
    station_name: "SWR3",
    station_url: "http://a.example/stream",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 2,
    device_id: DEVICE.device_id,
    preset_number: 2,
    station_uuid: "u2",
    station_name: "NDR 2",
    station_url: "http://b.example/stream",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

/** Serves the device event stream; events pushed to the returned queue are sent on the next reconnect (every 500 ms). */
function stubEvents() {
  const queue: string[] = [];
  cy.intercept("GET", "**/api/events/device-stream*", (req) => {
    const events = queue.splice(0).join("");
    req.reply({
      headers: { "Content-Type": "text/event-stream" },
      body: `retry: 500\n\n${events}`,
    });
  });
  return (type: string, data: Record<string, unknown>) =>
    queue.push(
      `event: ${type}\ndata: ${JSON.stringify({ device_id: DEVICE.device_id, ...data })}\n\n`
    );
}

function mockDeviceCard(nowPlaying: Record<string, unknown>) {
  mockApi();
  cy.intercept("GET", "/api/zones", { statusCode: 200, body: [] });
  cy.intercept("GET", "/api/devices/*/now-playing", { statusCode: 200, body: nowPlaying }).as(
    "nowPlaying"
  );
  cy.intercept("GET", "/api/devices/*/volume", {
    statusCode: 200,
    body: { actual: 40, target: 40, muted: false },
  });
  cy.intercept("GET", `/api/presets/${DEVICE.device_id}`, { statusCode: 200, body: PRESETS });
  cy.intercept("PUT", "/api/devices/*/source", { statusCode: 200, body: {} }).as("selectSource");
  cy.intercept("POST", "/api/devices/*/key*", { statusCode: 200, body: {} }).as("key");
}

describe("Device card", () => {
  beforeEach(() => {
    cy.viewport(390, 844);
  });

  it("is reached through the Devices navigation entry and has no Local control page", () => {
    mockDeviceCard({
      source: "BLUETOOTH",
      state: "PLAY_STATE",
      station_name: "iPhone",
      track: "Song",
      artist: "Band",
    });
    visitDe(`/?device=${DEVICE.device_id}`);

    cy.contains("a.nav-link", "Geräte").should("have.attr", "aria-current", "page");
    cy.get("h1").should("contain", "Geräte");
    visitDe("/local");
    cy.get('[data-test="device-card"]').should("not.exist");
  });

  it("switches the source with the three buttons", () => {
    mockDeviceCard({ source: "INTERNET_RADIO", state: "PLAY_STATE", station_name: "SWR3" });
    visitDe(`/?device=${DEVICE.device_id}`);

    cy.get('[data-testid="source-presets"]').should("have.attr", "aria-pressed", "true");
    cy.get('[data-testid="source-bluetooth"]').click();
    cy.wait("@selectSource").its("request.body").should("deep.equal", { source: "BLUETOOTH" });
  });

  it("enables previous/next when the speaker allows skipping", () => {
    mockDeviceCard({
      source: "STORED_MUSIC",
      state: "PLAY_STATE",
      station_name: "Album",
      track: "Song",
      artist: "Band",
      skip_enabled: true,
      skip_previous_enabled: true,
    });
    visitDe(`/?device=${DEVICE.device_id}`);

    cy.get('[data-test="dv-PREV_TRACK"]').should("be.visible");
    cy.get('[data-test="dv-NEXT_TRACK"]').click();
    cy.wait("@key").its("request.url").should("include", "key=NEXT_TRACK");
  });

  it("shows the keys dashed and aria-disabled on Bluetooth and AUX, with the reason", () => {
    for (const [source, hint] of [
      ["BLUETOOTH", "Bluetooth: Die Wiedergabe-Tasten haben hier keine Wirkung"],
      ["AUX", "AUX: Die Wiedergabe-Tasten haben hier keine Wirkung"],
    ]) {
      mockDeviceCard({ source, state: "PLAY_STATE", station_name: "iPhone", skip_enabled: true });
      visitDe(`/?device=${DEVICE.device_id}`);
      for (const key of ["PREV_TRACK", "PLAY_PAUSE", "NEXT_TRACK"]) {
        cy.get(`[data-test="dv-${key}"]`).should("have.attr", "aria-disabled", "true");
      }
      cy.get('[data-test="dv-inert-hint"]').should("contain.text", hint);
    }
  });

  it("shows previous/next disabled for radio", () => {
    mockDeviceCard({
      source: "INTERNET_RADIO",
      state: "PLAY_STATE",
      station_name: "SWR3",
      skip_enabled: false,
      skip_previous_enabled: false,
    });
    visitDe(`/?device=${DEVICE.device_id}`);

    cy.get('[data-test="dv-PLAY_PAUSE"]').should("be.visible");
    cy.get('[data-test="dv-PREV_TRACK"]').should("be.disabled");
    cy.get('[data-test="dv-NEXT_TRACK"]').should("be.disabled");
  });

  it("a preset row starts the preset when tapped; the pencil opens the station search", () => {
    mockDeviceCard({ source: "AUX", state: "PLAY_STATE" });
    visitDe(`/?device=${DEVICE.device_id}`);

    cy.get('[data-testid="preset-play-2"]').scrollIntoView().click();
    cy.wait("@key").its("request.url").should("include", "key=PRESET_2");

    cy.get('[data-testid="preset-change-2"]').click();
    cy.get("dialog[open]").should("exist");
  });

  it("a running preset is paused by tapping its row", () => {
    mockDeviceCard({ source: "INTERNET_RADIO", state: "PLAY_STATE", station_name: "NDR 2" });
    visitDe(`/?device=${DEVICE.device_id}`);

    cy.get('[data-testid="preset-play-2"]')
      .scrollIntoView()
      .should("have.attr", "aria-label")
      .and("include", "pausieren");
    cy.get('[data-testid="preset-play-2"]').click();
    cy.wait("@key").its("request.url").should("include", "key=PLAY_PAUSE");
  });

  it("shows shuffle and repeat enabled for stored music and disabled for radio", () => {
    mockDeviceCard({
      source: "STORED_MUSIC",
      state: "PLAY_STATE",
      track: "Song",
      shuffle_setting: "SHUFFLE_OFF",
      repeat_setting: "REPEAT_OFF",
    });
    visitDe(`/?device=${DEVICE.device_id}`);
    cy.get('[data-test="dv-SHUFFLE"]')
      .should("be.visible")
      .and("be.enabled")
      .and("have.attr", "aria-pressed", "false");
    cy.get('[data-test="dv-REPEAT"]').should("be.visible").and("be.enabled");

    mockDeviceCard({
      source: "INTERNET_RADIO",
      state: "PLAY_STATE",
      station_name: "SWR3",
      shuffle_setting: "SHUFFLE_OFF",
      repeat_setting: "REPEAT_OFF",
    });
    visitDe(`/?device=${DEVICE.device_id}`);
    cy.get(".np-station").should("contain", "SWR3");
    cy.get('[data-test="dv-SHUFFLE"]').should("be.visible").and("be.disabled");
    cy.get('[data-test="dv-REPEAT"]').should("be.visible").and("be.disabled");
  });

  it("toggles shuffle and cycles repeat and shows the setting the speaker answered", () => {
    const state = {
      source: "STORED_MUSIC",
      state: "PLAY_STATE",
      track: "Song",
      shuffle_setting: "SHUFFLE_OFF",
      repeat_setting: "REPEAT_OFF",
    };
    mockDeviceCard(state);
    cy.intercept("GET", "/api/devices/*/now-playing", (req) =>
      req.reply({ statusCode: 200, body: state })
    );
    cy.intercept("POST", "/api/devices/*/key*", (req) => {
      const key = new URL(req.url).searchParams.get("key") ?? "";
      if (key.startsWith("SHUFFLE")) state.shuffle_setting = key;
      else state.repeat_setting = key;
      req.reply({
        statusCode: 200,
        body: {
          success: true,
          shuffle_setting: state.shuffle_setting,
          repeat_setting: state.repeat_setting,
        },
      });
    }).as("modeKey");
    visitDe(`/?device=${DEVICE.device_id}`);

    cy.get('[data-test="dv-SHUFFLE"]').click();
    cy.wait("@modeKey").its("request.url").should("include", "key=SHUFFLE_ON");
    cy.get('[data-test="dv-SHUFFLE"]').should("have.attr", "aria-pressed", "true");
    cy.get('[data-test="dv-SHUFFLE"]').click();
    cy.wait("@modeKey").its("request.url").should("include", "key=SHUFFLE_OFF");
    cy.get('[data-test="dv-SHUFFLE"]').should("have.attr", "aria-pressed", "false");

    cy.get('[data-test="dv-REPEAT"]')
      .should("have.attr", "aria-label", "Wiederholen: aus")
      .and("not.have.class", "tp-key--on");
    cy.get('[data-test="dv-REPEAT"]').click();
    cy.wait("@modeKey").its("request.url").should("include", "key=REPEAT_ALL");
    cy.get('[data-test="dv-REPEAT"]')
      .should("have.attr", "aria-label", "Wiederholen: alle")
      .and("have.class", "tp-key--on");
    cy.get('[data-test="dv-REPEAT"] .tp-badge').should("not.exist");
    cy.get('[data-test="dv-REPEAT"]').click();
    cy.wait("@modeKey").its("request.url").should("include", "key=REPEAT_ONE");
    cy.get('[data-test="dv-REPEAT"]').should("have.attr", "aria-label", "Wiederholen: einen Titel");
    cy.get('[data-test="dv-REPEAT"] .tp-badge').should("have.text", "1");
    cy.get('[data-test="dv-REPEAT"]').click();
    cy.wait("@modeKey").its("request.url").should("include", "key=REPEAT_OFF");
    cy.get('[data-test="dv-REPEAT"]')
      .should("have.attr", "aria-label", "Wiederholen: aus")
      .and("not.have.class", "tp-key--on");
  });

  for (const { source, code } of [
    { source: "STORED_MUSIC", code: 1652 },
    { source: "INTERNET_RADIO", code: 3102 },
  ]) {
    it(`explains speaker error ${code} for ${source} as a format the speaker cannot play`, () => {
      const push = stubEvents();
      mockDeviceCard({ source, state: "PLAY_STATE", station_name: "SWR3", track: "Song" });
      visitDe(`/?device=${DEVICE.device_id}`);
      cy.get('[data-testid="preset-play-1"]')
        .should("exist")
        .then(() => push("source_error", { code }));

      cy.get('[data-testid="source-error"]', { timeout: 10000 })
        .should("be.visible")
        .and("have.class", "wz-status--error")
        .and("contain.text", "Inhalt nicht unterstützt")
        .and("contain.text", "Format nicht unterstützt")
        .and("not.contain.text", String(code));
      cy.get('[data-testid="source-error"] .ui-alert-close').click();
      cy.get('[data-testid="source-error"]').should("not.exist");
    });
  }

  it("explains an unavailable source after a preset press", () => {
    const push = stubEvents();
    mockDeviceCard({ source: "STANDBY", state: "STOP_STATE" });
    visitDe(`/?device=${DEVICE.device_id}`);
    cy.get('[data-testid="preset-play-1"]').scrollIntoView().click();
    cy.wait("@key").then(() => push("source_error", { code: 0 }));

    cy.get('[data-testid="source-error"]', { timeout: 10000 })
      .should("be.visible")
      .and("contain.text", "Quelle nicht verfügbar")
      .and("contain.text", "Medienserver im Tab DLNA");
  });

  it("names the playing DLNA preset in now-playing, with the slot number only as fallback", () => {
    const np = {
      source: "STORED_MUSIC",
      state: "PLAY_STATE",
      dlna: true,
      preset_number: 3,
      track: "Song",
      artist: "Band",
    };
    mockDeviceCard(np);
    cy.intercept("GET", `/api/presets/${DEVICE.device_id}`, {
      statusCode: 200,
      body: [
        ...PRESETS,
        {
          ...PRESETS[0],
          id: 3,
          preset_number: 3,
          station_uuid: "u3",
          station_name: "Jazz-Sammlung",
          source: "STORED_MUSIC",
        },
      ],
    });
    visitDe(`/?device=${DEVICE.device_id}`);
    cy.get(".np-station").should("have.text", "Jazz-Sammlung");
    cy.get(".np-source")
      .should("be.visible")
      .and("have.attr", "role", "img")
      .and("have.attr", "aria-label", "Mediathek");

    mockDeviceCard(np);
    visitDe(`/?device=${DEVICE.device_id}`);
    cy.get(".np-station").should("have.text", "DLNA · Preset 3");
  });

  it("lists the device notes under their heading, with the Presets section and the DLNA hint", () => {
    mockDeviceCard({ source: "INTERNET_RADIO", state: "PLAY_STATE", station_name: "SWR3" });
    visitDe(`/?device=${DEVICE.device_id}`);
    cy.get("#dv-presets-title").should("have.text", "Presets");
    cy.get("aside.rp-info").within(() => {
      cy.get("h2").should("have.text", "Geräte-Hinweise");
      cy.get("li").should("have.length", 6);
      cy.contains("li", "Im Preset-Dialog unter „DLNA“ den Server einmal einrichten").should(
        "exist"
      );
    });
  });

  it("draws every disabled key in the shared disabled colour", () => {
    mockDeviceCard({
      source: "INTERNET_RADIO",
      state: "PLAY_STATE",
      station_name: "SWR3",
      skip_enabled: false,
      skip_previous_enabled: false,
      shuffle_setting: "SHUFFLE_OFF",
      repeat_setting: "REPEAT_OFF",
    });
    visitDe(`/?device=${DEVICE.device_id}`);
    const DISABLED_FG = "rgb(107, 107, 107)";
    for (const key of ["PREV_TRACK", "NEXT_TRACK", "SHUFFLE", "REPEAT"]) {
      cy.get(`[data-test="dv-${key}"]`)
        .should("be.disabled")
        .and("have.css", "color", DISABLED_FG)
        .and("have.css", "border-top-color", DISABLED_FG)
        .and("have.css", "opacity", "1");
    }
    cy.get('[data-test="dv-PLAY_PAUSE"]')
      .should("be.enabled")
      .and("not.have.css", "color", DISABLED_FG);
  });
});
