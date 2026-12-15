/**
 * Real hardware: a preset tapped while the speaker is in standby starts at the firmware's
 * turn-on volume, and OCT sets the user's volume again (GAP-32, re-test guide T24). A transport
 * key in standby is answered as accepted, without claiming the speaker acted (GAP-42, T25).
 *
 * Local only (cypress.hardware.config.ts, npm run test:hw); skips without CYPRESS_OCT_URL,
 * CYPRESS_HW_DEVICE_ID and CYPRESS_HW_PRESET (a filled slot). Changes on the speaker: volume 1,
 * plays the preset briefly (the firmware raises the volume to its turn-on value for about a
 * second), standby at the end.
 */
import { pollUntil } from "./poll";

const octUrl = String(Cypress.expose("octUrl") ?? "").replace(/\/$/, "");
const deviceId = String(Cypress.expose("deviceId") ?? "");
const slot = Number(Cypress.expose("preset") ?? 0);
const device = `${octUrl}/api/devices/${encodeURIComponent(deviceId)}`;
const card = '[data-test="device-card"]';

function waitFor(path: string, ok: (body: string) => boolean, what: string, tries = 20) {
  pollUntil(
    () =>
      cy.request(path).then(({ body }) => (typeof body === "string" ? body : JSON.stringify(body))),
    ok,
    what,
    tries,
    500
  );
}

(octUrl && deviceId && slot >= 1 && slot <= 6 ? describe : describe.skip)(
  "Volume after a start from standby on real hardware",
  () => {
    before(() => {
      cy.request(`${device}/now-playing`).then(({ body }) => {
        if (body?.source !== "STANDBY") throw new Error("Speaker is not in standby.");
      });
      cy.request("PUT", `${device}/volume`, { level: 1 });
      waitFor(`${device}/volume`, (b) => JSON.parse(b).actual === 1, "volume 1");
    });

    after(() => {
      cy.request("PUT", `${device}/volume`, { level: 1 });
      // cy.get would fail on a card already in standby: look without retrying
      cy.get(card).then(($card) => {
        const $on = $card.find(".rp-power--on");
        if ($on.length) cy.wrap($on).click();
      });
      cy.get(`${card} .rp-power--off`, { timeout: 20000 }).should("exist");
    });

    it("answers a transport key in standby as accepted, without an effect", () => {
      cy.request("POST", `${device}/key?key=PLAY_PAUSE&state=both`).then(({ body }) => {
        expect(body.message).to.contain("accepted by the speaker");
      });
      // nothing happens: the speaker stays in standby over 2 s, checked on every sample
      pollUntil(
        () => cy.request(`${device}/now-playing`).its("body.source"),
        (source, attempt) => {
          expect(source, "source in standby").to.equal("STANDBY");
          return attempt >= 4;
        },
        "the standby window",
        4,
        500
      );
    });

    it("sets the volume back after the firmware raised it on the start", () => {
      cy.visit(`/?device=${encodeURIComponent(deviceId)}`);
      cy.get(`[data-testid="preset-play-${slot}"]`, { timeout: 20000 }).click();
      // The wake is what moves the volume; whether the stream then plays depends on the account
      waitFor(`${device}/now-playing`, (b) => JSON.parse(b).source !== "STANDBY", "wake");
      // OCT re-asserts the standby volume within its 3 s window after the firmware's 10
      waitFor(`${device}/volume`, (b) => JSON.parse(b).actual === 1, "volume back at 1", 12);
    });
  }
);
