/**
 * Real hardware: a TuneIn station saved through the preset dialog and started from its preset
 * row shows the current title and artist in the device card, like the same station from
 * RadioBrowser. OCT saves TuneIn presets without a stream URL, so it has to resolve the station
 * to read the stream's ICY titles.
 *
 * Local only (cypress.hardware.config.ts, npm run test:hw); skips without CYPRESS_OCT_URL,
 * CYPRESS_HW_DEVICE_ID, CYPRESS_HW_PRESET and CYPRESS_HW_TUNEIN_STATION (a TuneIn station that
 * sends ICY titles; the search term and the result to pick). Overwrites that preset slot, sets
 * the volume to 1, plays the station and switches the speaker to standby at the end.
 */
export {};

const octUrl = String(Cypress.expose("octUrl") ?? "").replace(/\/$/, "");
const deviceId = String(Cypress.expose("deviceId") ?? "");
const preset = Number(Cypress.expose("preset"));
const station = String(Cypress.expose("tuneinStation") ?? "");
const configured = !!octUrl && !!deviceId && preset >= 1 && preset <= 6 && !!station;

const api = (path: string) => `${octUrl}/api/devices/${encodeURIComponent(deviceId)}${path}`;
const card = '[data-test="device-card"]';

(configured ? describe : describe.skip)("TuneIn now playing on real hardware", () => {
  before(() => {
    cy.request(api("/now-playing")).then(({ body }) => {
      if (body?.state === "PLAY_STATE") {
        throw new Error(`Speaker plays ${body.source}: not starting over someone's playback.`);
      }
    });
    cy.request("PUT", api("/volume"), { level: 1 });
    cy.wait(1000);
    cy.request(api("/volume")).then(({ body }) => {
      if (body?.actual !== 1) {
        throw new Error(`Speaker volume reads ${body?.actual}, not 1: aborting before playback.`);
      }
    });
  });

  after(() => {
    // Standby through the card's power button, as a user would.
    cy.get(`${card} .rp-power--on`).then(($on) => {
      if ($on.length) cy.wrap($on).click();
    });
    cy.get(`${card} .rp-power--off`, { timeout: 20000 }).should("exist");
  });

  it("shows title and artist of a TuneIn station", () => {
    cy.visit(`/?device=${encodeURIComponent(deviceId)}`);
    cy.get(`[data-testid="preset-${preset}"]`, { timeout: 20000 }).should("exist");

    cy.intercept("POST", "**/api/presets/set").as("save");
    cy.get(`[data-testid="preset-change-${preset}"], [data-testid="preset-empty-${preset}"]`)
      .first()
      .click();
    cy.get("dialog.dlg", { timeout: 10000 }).should("be.visible");
    cy.contains(".rs-src button", "TuneIn").click();
    cy.get(".rs-search").clear().type(station);
    cy.contains(".rs-item", station, { timeout: 30000 }).first().click();
    cy.get(".sd-actions .btn-primary", { timeout: 10000 }).should("be.visible").click();
    cy.wait("@save", { timeout: 30000 }).then(({ request, response }) => {
      expect(response?.statusCode, `save: ${JSON.stringify(response?.body)}`).to.eq(201);
      expect(request.body.source_tab).to.eq("tunein");
    });
    cy.get("dialog.dlg", { timeout: 10000 }).should("not.exist");

    cy.get(`[data-testid="preset-play-${preset}"]`).scrollIntoView().click();
    // A speaker woken from standby may restore its power-on volume: hold it at 1.
    cy.get(`${card} .rp-power--on`, { timeout: 20000 }).should("exist");
    cy.request("PUT", api("/volume"), { level: 1 });

    // ICY titles come from OCT's stream probe: allow for buffering and the probe interval.
    cy.get(`${card} .np-artist`, { timeout: 60000 }).invoke("text").should("not.be.empty");
    cy.get(`${card} .np-track`).invoke("text").should("not.be.empty");
  });
});
