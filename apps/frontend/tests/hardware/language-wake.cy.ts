/**
 * Real hardware: a speaker whose language is 0 counts as not set up and wakes into the SETUP
 * source. The diagnostics report it ("language.not_set"); "Sprache einstellen" gives it the page
 * language (German: 2), and after standby it wakes with its last source, not SETUP
 * (Milestone 14, re-test guide T40).
 *
 * Local only (cypress.hardware.config.ts, npm run test:hw); skips without CYPRESS_OCT_URL and
 * CYPRESS_HW_DEVICE_ID. Writes the speaker's language only while it is 0, never back to 0.
 * Every wake is followed by volume 1; the speaker ends in standby.
 */
import { pollUntil } from "./poll";

const octUrl = String(Cypress.expose("octUrl") ?? "").replace(/\/$/, "");
const deviceId = String(Cypress.expose("deviceId") ?? "");

const api = (path: string) => `${octUrl}/api/devices/${encodeURIComponent(deviceId)}${path}`;
const check = `[data-test="device-diagnosis"][data-device-id="${deviceId}"]`;
let speaker = "";

const language = () =>
  cy
    .request(`${speaker}/language`)
    .then(({ body }) => Number(/<sysLanguage>(\d+)</.exec(String(body))?.[1] ?? NaN));

const source = () =>
  cy
    .request(`${speaker}/now_playing`)
    .then(({ body }) => /<nowPlaying[^>]*source="([^"]*)"/.exec(String(body))?.[1] ?? "");

/** Polls the speaker's source until `done` holds, at most 40 x 500 ms. */
const sourceUntil = (done: (s: string) => boolean) =>
  pollUntil(source, done, "the speaker's source", 40, 500);

const power = () => cy.request("POST", api("/key?key=POWER&state=both"));

const toStandby = () =>
  source().then((s) => {
    if (s === "STANDBY") return;
    power();
    sourceUntil((x) => x === "STANDBY").should("equal", "STANDBY");
  });

/** Wakes the speaker with its power key and returns the source it settles on. */
const wake = () => {
  power();
  // The firmware restores its power-on volume on a wake: every poll holds it at 1. A SETUP wake
  // shows within about 2 s; the source counts as settled when it stayed the same for 5 s.
  let last = "";
  let steady = 0;
  return pollUntil(
    () => cy.request("PUT", api("/volume"), { level: 1 }).then(source),
    (s) => {
      steady = s !== "STANDBY" && s !== "" && s === last ? steady + 1 : 0;
      last = s;
      return steady >= 10;
    },
    "the speaker to settle on its source",
    60,
    500
  );
};

(octUrl && deviceId ? describe : describe.skip)("Speaker language on real hardware", () => {
  before(() => {
    cy.request(api("")).then(({ body }) => {
      speaker = `http://${body.ip}:8090`;
    });
  });

  after(() => {
    cy.request("PUT", api("/volume"), { level: 1 });
    toStandby();
  });

  it("reports a missing language, sets it and the speaker no longer wakes into setup", () => {
    language().then((before) => {
      cy.log(`speaker language before: ${before}`);
      if (before === 0) {
        // Baseline: the defect this milestone fixes
        toStandby();
        wake().should("equal", "SETUP");
      }

      cy.visit("/diagnostics", {
        onBeforeLoad: (win) => win.localStorage.setItem("oct-lang", "de"),
      });
      cy.get(check, { timeout: 20000 }).find('[data-test="device-diagnosis-run"]').click();

      if (before === 0) {
        cy.get(check)
          .find('li[data-code="language.not_set"]', { timeout: 20000 })
          .should("have.attr", "data-status", "problem")
          .find('[data-test="device-diagnosis-set-language"]')
          .click();
        cy.get('[role="alertdialog"]').contains("button", "Sprache einstellen").click();
        cy.get(check).contains("output", "Sprache eingestellt", { timeout: 20000 });
        language().should("equal", 2);
      }
      // After the action (or with a language already set) the check reports it as set
      cy.get(check).find('li[data-code="language.ok"]', { timeout: 20000 }).should("exist");
      cy.get(check).find('[data-test="device-diagnosis-set-language"]').should("not.exist");

      language().should("not.equal", 0);
      toStandby();
      wake().should("not.equal", "SETUP");
    });
  });
});
