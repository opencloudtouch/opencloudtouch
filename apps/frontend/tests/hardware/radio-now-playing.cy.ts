/**
 * Real hardware: a TuneIn station saved through the preset dialog and started from its preset
 * row shows the current title (and the artist, when the ICY title carries one) in the device
 * card, like the same station from RadioBrowser. OCT saves TuneIn presets without a stream URL,
 * so it has to resolve the station to read the stream's ICY titles. For both providers the
 * started preset row shows "playing".
 *
 * Local only (cypress.hardware.config.ts, npm run test:hw); skips without CYPRESS_OCT_URL,
 * CYPRESS_HW_DEVICE_ID, CYPRESS_HW_PRESET and CYPRESS_HW_TUNEIN_STATION (a TuneIn station that
 * sends ICY titles; the search term and the result to pick). The RadioBrowser case also needs
 * CYPRESS_HW_RADIOBROWSER_STATION. Overwrites that preset slot, sets the volume to 1, plays the
 * stations and switches the speaker to standby at the end.
 */
export {};

const octUrl = String(Cypress.expose("octUrl") ?? "").replace(/\/$/, "");
const deviceId = String(Cypress.expose("deviceId") ?? "");
const preset = Number(Cypress.expose("preset"));
const station = String(Cypress.expose("tuneinStation") ?? "");
const rbStation = String(Cypress.expose("radiobrowserStation") ?? "");
const configured = !!octUrl && !!deviceId && preset >= 1 && preset <= 6 && !!station;

const api = (path: string) => `${octUrl}/api/devices/${encodeURIComponent(deviceId)}${path}`;
const card = '[data-test="device-card"]';

/** Save `term` from the provider tab into the preset slot and start it from its row at volume 1. */
function saveAndPlay(provider: "TuneIn" | "Radio-Browser", term: string, tab: string) {
  cy.visit(`/?device=${encodeURIComponent(deviceId)}`);
  cy.get(`[data-testid="preset-${preset}"]`, { timeout: 20000 }).should("exist");

  cy.intercept("POST", "**/api/presets/set").as("save");
  cy.get(`[data-testid="preset-change-${preset}"], [data-testid="preset-empty-${preset}"]`)
    .first()
    .click();
  cy.get("dialog.dlg", { timeout: 10000 }).should("be.visible");
  cy.contains(".rs-src label", provider).click();
  cy.get(".rs-search").clear().type(term);
  cy.contains(".rs-open", term, { timeout: 30000 }).first().click();
  cy.get(".sd-actions .btn-primary", { timeout: 10000 }).should("be.visible").click();
  cy.wait("@save", { timeout: 30000 }).then(({ request, response }) => {
    expect(response?.statusCode, `save: ${JSON.stringify(response?.body)}`).to.eq(201);
    expect(request.body.source_tab).to.eq(tab);
  });
  cy.get("dialog.dlg", { timeout: 10000 }).should("not.exist");
  // A replaced preset is not shown as playing (the speaker may still play the old station)
  cy.get(`[data-testid="preset-${preset}"]`, { timeout: 10000 }).should(
    "not.have.class",
    "pr--playing"
  );

  cy.get(`[data-testid="preset-play-${preset}"]`).scrollIntoView().click();
  // A speaker woken from standby may restore its power-on volume: hold it at 1.
  cy.get(`${card} .rp-power--on`, { timeout: 20000 }).should("exist");
  cy.request("PUT", api("/volume"), { level: 1 });
}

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
    // Standby through the card's power button, as a user would. Elements are looked up without
    // retrying: no card when before() stopped the run, no power-on button on a card in standby.
    cy.get("body").then(($body) => {
      if (!$body.find(card).length) return;
      // A dialog a failed case left open would cover the button
      if ($body.find("dialog.dlg[open]").length) cy.get("dialog.dlg[open]").type("{esc}");
      const $on = $body.find(`${card} .rp-power--on`);
      if ($on.length) cy.wrap($on).click();
      cy.get(`${card} .rp-power--off`, { timeout: 20000 }).should("exist");
    });
  });

  it("shows title and artist of a TuneIn station and marks its preset row", () => {
    saveAndPlay("TuneIn", station, "tunein");

    // ICY titles come from OCT's stream probe: allow for buffering and the probe interval.
    cy.get(`${card} .np-track`, { timeout: 60000 }).invoke("text").should("not.be.empty");
    // A news or talk segment sends a title without " - " (e.g. "*** Beitrag"): no artist then.
    // The card must show an artist whenever OCT reports one.
    cy.request(api("/now-playing")).then(({ body }) => {
      if (body?.artist) {
        cy.get(`${card} .np-artist`, { timeout: 30000 }).invoke("text").should("not.be.empty");
      } else cy.log(`No artist in the ICY title "${body?.track}": artist check skipped`);
    });
    cy.get(`[data-testid="preset-${preset}"]`, { timeout: 30000 }).should(
      "have.class",
      "pr--playing"
    );
  });

  (rbStation ? it : it.skip)("marks the preset row of a playing RadioBrowser station", () => {
    saveAndPlay("Radio-Browser", rbStation, "radiobrowser");
    cy.get(`[data-testid="preset-${preset}"]`, { timeout: 60000 }).should(
      "have.class",
      "pr--playing"
    );
  });
});
