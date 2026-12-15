/**
 * Real hardware: the device card offers a source key only for a source the speaker lists in its
 * own /sources (re-test guide T02, T20). SoundTouch 300 lists no AUX, Portable no BLUETOOTH.
 *
 * Local only (cypress.hardware.config.ts, npm run test:hw); skips without CYPRESS_OCT_URL and
 * CYPRESS_HW_DEVICE_ID. Read-only: nothing changes on the speaker. Runs OCT's device sync
 * first: OCT stores the source list and refreshes it only on discovery/sync, and a speaker's list
 * changes when it is reset or paired (e.g. ALEXA, LOCAL_INTERNET_RADIO come and go).
 */
export {};

const octUrl = String(Cypress.expose("octUrl") ?? "").replace(/\/$/, "");
const deviceId = String(Cypress.expose("deviceId") ?? "");

(octUrl && deviceId ? describe : describe.skip)("Source keys on real hardware", () => {
  it("shows exactly the keys of the sources the speaker lists", () => {
    const device = `${octUrl}/api/devices/${encodeURIComponent(deviceId)}`;
    cy.request("POST", `${octUrl}/api/devices/sync`);
    cy.request(device).then(({ body: row }) => {
      cy.request(`http://${row.ip}:8090/sources`).then(({ body: xml }) => {
        const listed = [...String(xml).matchAll(/source="([A-Z_]+)"/g)].map((m) => m[1]);
        const unique = [...new Set(listed)].sort();

        cy.request(`${device}/capabilities`).then(({ body: caps }) => {
          expect([...caps.listed_sources].sort(), "capabilities vs speaker").to.deep.equal(unique);
        });

        cy.visit(`/?device=${encodeURIComponent(deviceId)}`);
        cy.get('[data-testid="source-presets"]', { timeout: 20000 }).should("exist");
        cy.get('[data-testid="source-bluetooth"]').should(
          unique.includes("BLUETOOTH") ? "exist" : "not.exist"
        );
        cy.get('[data-testid="source-aux"]').should(unique.includes("AUX") ? "exist" : "not.exist");
      });
    });
  });
});
