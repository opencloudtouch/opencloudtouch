/**
 * E2E: the Play key of a speaker that is on but has no source (INVALID_SOURCE) or in STANDBY
 * starts the most recent item, falls back to the last preset, or explains that there is nothing
 * to play. In STANDBY a preset row starts its preset as well; the other transport keys stay locked.
 *
 * Runs against the mock backend (OCT_MOCK_MODE=true). The recent is seeded through the Marge
 * recents POST a speaker sends and really played through POST /play-recent. The mock answers
 * now-playing from a cache that no speaker event updates, so now-playing is stubbed: no source
 * until the key was pressed, the played item afterwards. The 404/502/503 answers are stubbed.
 */
const DEVICE = "112233445566";
const RECENT_NAME = "E2E Recent Radio";
const PLAY = '[data-test="dv-PLAY_PAUSE"]';
const card = '[data-test="device-card"]';

describe("Play key without a source", () => {
  let apiUrl: string;
  let root: string;

  const visitNoSourceDevice = () =>
    cy.visit(`/?device=${DEVICE}`, {
      onBeforeLoad(win) {
        win.localStorage.setItem("oct-lang", "de");
      },
    });

  /** The speaker is on but has no source selected. */
  const stubNoSource = () =>
    cy.intercept("GET", "/api/devices/*/now-playing", {
      statusCode: 200,
      body: { source: "INVALID_SOURCE", state: "STOP_STATE" },
    });

  const stubPlayRecent = (statusCode: number, code: string) =>
    cy
      .intercept("POST", "**/api/devices/*/play-recent", {
        statusCode,
        body: { status: statusCode, detail: "stubbed", code },
      })
      .as("playRecent");

  before(() => {
    apiUrl = (Cypress.expose("apiUrl") as string) ?? "http://localhost:7778/api";
    root = apiUrl.replace(/\/api$/, "");
  });

  beforeEach(() => {
    cy.viewport(390, 844);
    cy.intercept("POST", "/api/presets/*/sync", { statusCode: 200, body: { message: "Synced 0" } });
    cy.request("DELETE", `${apiUrl}/devices`);
    cy.visit("/welcome");
    cy.get('[data-test="discover-button"]').click();
    cy.get(card, { timeout: 10000 }).should("have.length.at.least", 1);
    cy.request(`${apiUrl}/presets/${DEVICE}`).then(({ body }) => {
      body.forEach((p: { preset_number: number }) =>
        cy.request("DELETE", `${apiUrl}/presets/${DEVICE}/${p.preset_number}`)
      );
    });
  });

  it("starts the most recent item and shows it as now playing", () => {
    const data = btoa(
      JSON.stringify({ streamUrl: "http://stream.example/live.mp3", name: RECENT_NAME })
    )
      .replace(/\+/g, "-")
      .replace(/\//g, "_");
    cy.request({
      method: "POST",
      url: `${root}/streaming/account/e2e/device/${DEVICE}/recent`,
      headers: { "Content-Type": "application/xml" },
      body:
        `<recent><lastplayedat>2026-11-18T14:09:13+00:00</lastplayedat><sourceid>11</sourceid>` +
        `<name>${RECENT_NAME}</name><location>http://oct.test/core02/svc-bmx-adapter-orion/prod/orion/station?data=${data}</location>` +
        `<contentItemType>stationurl</contentItemType></recent>`,
    })
      .its("status")
      .should("eq", 201);

    let played = false;
    cy.intercept("GET", "/api/devices/*/now-playing", (req) =>
      req.reply({
        statusCode: 200,
        body: played
          ? { source: "LOCAL_INTERNET_RADIO", state: "PLAY_STATE", station_name: RECENT_NAME }
          : { source: "INVALID_SOURCE", state: "STOP_STATE" },
      })
    );
    cy.intercept("POST", "**/api/devices/*/play-recent", (req) => {
      req.continue(() => {
        played = true;
      });
    }).as("playRecent");
    visitNoSourceDevice();
    cy.get(`${card} ${PLAY}`).should("be.enabled").click();
    cy.wait("@playRecent").its("response.body.name").should("eq", RECENT_NAME);

    cy.contains('[role="status"]', `${RECENT_NAME} spielt`);
    cy.get(`${card} .np-station`).should("contain", RECENT_NAME);
  });

  it("sends the last preset when nothing was played recently", () => {
    cy.request("POST", `${apiUrl}/presets/set`, {
      device_id: DEVICE,
      preset_number: 2,
      station_uuid: "e2e-preset",
      station_name: "E2E Preset",
      station_url: "http://stream.example/preset.mp3",
      source_tab: "radiobrowser",
    });
    stubNoSource();
    stubPlayRecent(404, "no_recent_item");
    cy.intercept("POST", "**/api/devices/*/key*").as("key");
    cy.visit(`/?device=${DEVICE}`, {
      onBeforeLoad(win) {
        win.localStorage.setItem("oct-lang", "de");
        win.localStorage.setItem(`oct.lastPreset.${DEVICE}`, "2");
      },
    });

    // The fallback needs the preset row: wait until it is loaded
    cy.get('[data-testid="preset-2"]').should("contain", "E2E Preset");
    cy.get(`${card} ${PLAY}`).should("be.enabled").click();
    cy.wait("@playRecent");
    cy.wait("@key").its("request.url").should("include", "key=PRESET_2");
  });

  it("disables Play with an explanation when there is nothing to play", () => {
    stubNoSource();
    stubPlayRecent(404, "no_recent_item");
    visitNoSourceDevice();

    cy.get(`${card} ${PLAY}`).should("be.enabled").click();
    cy.wait("@playRecent");
    cy.get(`${card} ${PLAY}`).should("be.disabled");
    cy.get('[data-test="dv-play-hint"]').should("contain", "Noch nichts zuletzt gespielt");
    cy.contains('[role="status"]', "Noch nichts zuletzt gespielt");
  });

  describe("in standby", () => {
    const stubStandby = () =>
      cy.intercept("GET", "/api/devices/*/now-playing", {
        statusCode: 200,
        body: { source: "STANDBY", state: "STOP_STATE" },
      });

    it("keeps Play usable and the other keys locked, and explains when there is nothing to play", () => {
      stubStandby();
      stubPlayRecent(404, "no_recent_item");
      visitNoSourceDevice();

      cy.get(`${card} .rp-power--off`).should("exist");
      cy.get(`${card} ${PLAY}`).should("be.enabled");
      cy.get(`${card} [data-test="dv-PREV_TRACK"]`).should("be.disabled");
      cy.get(`${card} [data-test="dv-NEXT_TRACK"]`).should("be.disabled");
      cy.get(`${card} ${PLAY}`).click();
      cy.wait("@playRecent");
      cy.get(`${card} ${PLAY}`).should("be.disabled");
      cy.get('[data-test="dv-play-hint"]').should("contain", "Noch nichts zuletzt gespielt");
    });

    it("sends play-recent when Play is pressed", () => {
      stubStandby();
      cy.intercept("POST", "**/api/devices/*/play-recent", {
        statusCode: 202,
        body: { device_id: DEVICE, source: "TUNEIN", location: "/x", name: RECENT_NAME },
      }).as("playRecent");
      visitNoSourceDevice();

      cy.get(`${card} ${PLAY}`).should("be.enabled").click();
      cy.wait("@playRecent");
      cy.contains('[role="status"]', `${RECENT_NAME} spielt`);
    });

    it("starts the preset of a clicked row", () => {
      cy.request("POST", `${apiUrl}/presets/set`, {
        device_id: DEVICE,
        preset_number: 2,
        station_uuid: "e2e-preset",
        station_name: "E2E Preset",
        station_url: "http://stream.example/preset.mp3",
        source_tab: "radiobrowser",
      });
      stubStandby();
      cy.intercept("POST", "**/api/devices/*/key*").as("key");
      visitNoSourceDevice();

      cy.get('[data-testid="preset-2"]').should("contain", "E2E Preset");
      cy.get('[data-testid="preset-play-2"]').click();
      cy.wait("@key").its("request.url").should("include", "key=PRESET_2");
    });
  });

  [
    { status: 502, code: "play_failed" },
    { status: 503, code: "device_unreachable" },
  ].forEach(({ status, code }) => {
    it(`shows an error toast when the speaker answers ${status}`, () => {
      stubNoSource();
      stubPlayRecent(status, code);
      visitNoSourceDevice();

      cy.get(`${card} ${PLAY}`).should("be.enabled").click();
      cy.wait("@playRecent");
      cy.get(".toast-error").should("be.visible");
      cy.get(`${card} ${PLAY}`).should("be.enabled");
    });
  });
});
