/**
 * Real hardware: "Gerät prüfen" on the diagnostics page diagnoses the test speaker from reads
 * only, and the exported report carries no address, account, full deviceID or Wi-Fi name
 * (re-test guide T01, T17, T18, T35, T40).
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

      // 10 findings; a device-error finding is added only after the speaker reported one
      cy.get("@check")
        .find("li[data-code]", { timeout: 20000 })
        .should("have.length.within", 10, 11);
      // Milestone 10: network link and service availability are read from the speaker
      cy.get("@check")
        .find('li[data-code^="network."]')
        .should("not.have.attr", "data-code", "network.unknown");
      cy.get("@check")
        .find('li[data-code^="services."]')
        .should("not.have.attr", "data-code", "services.unknown");
      // Milestone 14: the speaker's language (0 makes it wake into setup) is read too
      cy.get("@check")
        .find('li[data-code^="language."]')
        .should("not.have.attr", "data-code", "language.unknown");
      // The speaker answers and is the one OCT expects at this address (T01)
      cy.get("@check").find('li[data-code="reachable.ok"]').should("exist");
      cy.get("@check").find('li[data-code="identity.ok"]').should("exist");
      // Findings come sorted by severity: no "ok" before a non-ok finding
      cy.get("@check")
        .find("li[data-status]")
        .then(($items) => {
          const order = { problem: 0, warning: 1, unknown: 2, ok: 3 } as Record<string, number>;
          const ranks = [...$items].map((li) => order[li.dataset.status ?? ""] ?? -1);
          expect(ranks).to.deep.equal([...ranks].sort((a, b) => a - b));
        });

      cy.get("@check")
        .find('[data-test="device-diagnosis-export"]')
        .should("have.attr", "download");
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
      cy.request(`http://${ip}:8090/networkInfo`).then(({ body: xml }) => {
        const ssid = /ssid="([^"]+)"/.exec(String(xml))?.[1] ?? "";
        cy.request(`${octUrl}/api/diagnostics/devices/${encodeURIComponent(deviceId)}/export`).then(
          ({ body: report }) => {
            if (ssid) expect(JSON.stringify(report), "Wi-Fi name").not.to.contain(ssid);
          }
        );
      });
    });
  });
});
