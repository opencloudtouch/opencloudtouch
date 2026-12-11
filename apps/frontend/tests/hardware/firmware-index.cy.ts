/**
 * Real hardware setup: the firmware index OCT serves points every download host at OCT itself,
 * so no firmware image can reach a speaker through OCT (GAP-07, re-test guide T10).
 *
 * Local only (cypress.hardware.config.ts, npm run test:hw); skips without CYPRESS_OCT_URL.
 * Read-only; the speaker is not contacted (no update check is triggered).
 */
export {};

const octUrl = String(Cypress.expose("octUrl") ?? "").replace(/\/$/, "");

(octUrl ? describe : describe.skip)("Firmware index on the test OCT", () => {
  it("never names a Bose download host", () => {
    cy.request(`${octUrl}/updates/soundtouch`).then(({ body }) => {
      const hosts = [...String(body).matchAll(/HTTPHOST="([^"]*)"/g)].map((m) => m[1]);
      expect(hosts.length, "releases in the index").to.be.greaterThan(0);
      const own = new URL(octUrl).host;
      for (const host of hosts) {
        expect(host, "HTTPHOST").not.to.contain("bose.com");
        expect(host, "HTTPHOST").to.contain(own);
      }
    });
  });
});
