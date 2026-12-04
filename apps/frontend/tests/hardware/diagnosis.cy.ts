/**
 * Real hardware: "Gerät prüfen" on the diagnostics page diagnoses the test speaker from reads
 * only, and the exported report carries no address, account or full deviceID (re-test guide
 * T01, T17, T18).
 *
 * Local only (cypress.hardware.config.ts, npm run test:hw); skips without CYPRESS_OCT_URL and
 * CYPRESS_HW_DEVICE_ID. Read-only: nothing changes on the speaker.
 */
export {};

const octUrl = String(Cypress.expose("octUrl") ?? "").replace(/\/$/, "");
const deviceId = String(Cypress.expose("deviceId") ?? "");

(octUrl && deviceId ? describe : describe.skip)("Device diagnosis on real hardware", () => {
  it("checks the speaker and exports a redacted report", () => {
    cy.request(`${octUrl}/api/devices/${encodeURIComponent(deviceId)}`).then(({ body }) => {
      const ip: string = body.ip;
      const account: string = body.marge_account_uuid ?? "";

      cy.visit("/diagnostics");
      cy.get(`[data-test="device-diagnosis"][data-device-id="${deviceId}"]`, { timeout: 20000 })
        .as("check")
        .find('[data-test="device-diagnosis-run"]')
        .click();

      cy.get("@check").find("li[data-code]", { timeout: 20000 }).should("have.length", 7);
      // The speaker answers and is the one OCT expects at this address (T01)
      cy.get("@check").find('li[data-code="reachable.ok"]').should("exist");
      cy.get("@check").find('li[data-code="identity.ok"]').should("exist");
      // Findings come sorted by severity: no "ok" before a non-ok finding
      cy.get("@check")
        .find("li[data-status]")
        .then(($items) => {
          const order = { problem: 0, warning: 1, unknown: 2, ok: 3 } as Record<string, number>;
          const ranks = [...$items].map((li) => order[li.dataset.status ?? ""]);
          expect(ranks).to.deep.equal([...ranks].sort((a, b) => a - b));
        });

      cy.get("@check").find('[data-test="device-diagnosis-export"]').should("have.attr", "download");
      cy.request(`${octUrl}/api/diagnostics/devices/${encodeURIComponent(deviceId)}/export`).then(
        (response) => {
          const text = JSON.stringify(response.body);
          expect(response.headers["content-disposition"]).to.contain("attachment");
          expect(text, "speaker address").not.to.contain(ip);
          expect(text, "deviceID").not.to.contain(deviceId.slice(0, 8));
          if (account) expect(text, "account").not.to.contain(account);
          expect(text.length).to.be.lessThan(64 * 1024);
        }
      );
    });
  });
});
