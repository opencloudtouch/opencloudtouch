/**
 * Real hardware: the Play key of a speaker in standby starts the most recent item from OCT's
 * recents (POST /play-recent). The speaker is not woken through the power button first.
 *
 * Local only (cypress.hardware.config.ts, npm run test:hw); skips without CYPRESS_OCT_URL and
 * CYPRESS_HW_DEVICE_ID. The device needs at least one recent item OCT knows (play something on
 * it once). Sets the volume to 1, plays the most recent item and switches to standby at the end.
 */
export {};

const octUrl = String(Cypress.expose("octUrl") ?? "").replace(/\/$/, "");
const deviceId = String(Cypress.expose("deviceId") ?? "");
const configured = !!octUrl && !!deviceId;

const api = (path: string) => `${octUrl}/api/devices/${encodeURIComponent(deviceId)}${path}`;
const card = '[data-test="device-card"]';

/** Polls now-playing once a second (Cypress retry pattern) until the speaker reports playback. */
function waitForPlayback(triesLeft: number) {
  cy.request(api("/now-playing")).then(({ body }) => {
    if (["PLAY_STATE", "BUFFERING_STATE"].includes(body?.state)) return;
    expect(triesLeft, `speaker state ${body?.state}`).to.be.greaterThan(0);
    cy.wait(1000);
    waitForPlayback(triesLeft - 1);
  });
}

(configured ? describe : describe.skip)("Play key without a source on real hardware", () => {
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
    // cy.get would fail on a card already in standby: look without retrying
    cy.get(card).then(($card) => {
      const $on = $card.find(".rp-power--on");
      if ($on.length) cy.wrap($on).click();
    });
    cy.get(`${card} .rp-power--off`, { timeout: 20000 }).should("exist");
  });

  it("starts the most recent item from the Play key", () => {
    cy.visit(`/?device=${encodeURIComponent(deviceId)}`);
    cy.get(`${card} .rp-power--off`, { timeout: 20000 }).should("exist");

    cy.intercept("POST", "**/api/devices/*/play-recent").as("playRecent");
    cy.get(`${card} [data-test="dv-PLAY_PAUSE"]`, { timeout: 10000 }).should("be.enabled").click();
    cy.wait("@playRecent", { timeout: 30000 }).then(({ response }) => {
      expect(response?.statusCode, `play-recent: ${JSON.stringify(response?.body)}`).to.eq(202);
    });
    cy.request("PUT", api("/volume"), { level: 1 }); // right after the start

    cy.get(`${card} .rp-power--on`, { timeout: 20000 }).should("exist");
    cy.get(`${card} .np-station`, { timeout: 30000 }).invoke("text").should("not.be.empty");

    waitForPlayback(30);
  });
});
