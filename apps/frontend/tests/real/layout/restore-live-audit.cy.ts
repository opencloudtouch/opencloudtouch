/**
 * Live responsive audit of the Restore Wizard against a real device (exploratory, not for CI).
 * Runs the "clean restore" path with REAL API calls; the backup-restore path is only
 * opened up to the backup scan screen.
 */
import {
  collectLayoutIssues,
  waitForStableLayout,
  LayoutIssue,
} from "../../e2e/support/layoutAudit";

const DEVICE = "68C90B32AF6E";
const WIDTH = Number(Cypress.expose("auditWidth") ?? 320);
const LONG = { timeout: 1200000 }; // device operations (backup, restore) can take 10+ minutes; wait until they finish
const RESTART_WAIT_MS = 35000; // user requirement: wait >= 30 s after restarts

const results: Record<string, LayoutIssue[]> = {};

/** Fixed pause that is required by the device (restart time), not a synchronisation point. */
function waitForDeviceRestart() {
  cy.then(
    { timeout: RESTART_WAIT_MS + 10000 },
    () => new Cypress.Promise((resolve) => setTimeout(resolve, RESTART_WAIT_MS))
  );
}

function snap(name: string) {
  cy.window().then((win) => waitForStableLayout(win));
  cy.window().then((win) => {
    results[`${name}@${WIDTH}`] = collectLayoutIssues(win);
  });
  cy.screenshot(`restore-live/${name}-${WIDTH}`, { capture: "fullPage" });
}

describe("Restore wizard live audit", () => {
  after(() => {
    cy.writeFile(`tests/e2e/reports/restore-live-audit-${WIDTH}.json`, results);
  });

  it("walks the clean restore path", { retries: 0, defaultCommandTimeout: 180000 }, () => {
    cy.viewport(WIDTH, 800);
    cy.visit(`/setup-wizard?deviceId=${DEVICE}&mode=restore`);
    cy.get(".wz-radio", LONG).should("have.length", 2);
    snap("10-restore-choice");

    // Backup path: only up to the scan screen, then back
    cy.get(".wz-radio").eq(1).click();
    cy.get(".wizard-btn-next").click();
    cy.get(".backup-scan__result", LONG).should("exist");
    snap("11-backup-scan");
    cy.get(".wizard-btn-previous").first().click();

    // Clean path: real execution
    cy.get(".wz-radio", LONG).first().click();
    cy.get(".wizard-btn-next").click();
    cy.get(".restore-execution__progress, .restore-execution__steps", LONG).should("exist");
    snap("12-execution-running");
    cy.get(".wizard-btn-next:not([disabled])", { timeout: 1200000 }).should("exist");
    snap("13-execution-done");
    waitForDeviceRestart();
    cy.get(".wizard-btn-next").click();

    // Verification (device reboots; allow time to come back)
    cy.get(
      ".restore-verification__countdown, .restore-verification__online, .restore-verification__timeout",
      LONG
    ).should("exist");
    snap("14-verification-waiting");
    cy.get(".wizard-btn-next:not([disabled])", { timeout: 1200000 }).should("exist");
    snap("15-verification-online");
    waitForDeviceRestart();
    cy.get(".wizard-btn-next").click();

    // Completion
    cy.get(".restore-completion", LONG).should("be.visible");
    snap("16-completion");
  });
});
