/**
 * Real hardware: a preset renamed on the speaker keeps the speaker's name in OCT after "Vom
 * Gerät laden" (Milestone 2 finding c, re-test guide T13).
 *
 * Local only (cypress.hardware.config.ts, npm run test:hw); skips without CYPRESS_OCT_URL,
 * CYPRESS_HW_DEVICE_ID and CYPRESS_HW_PRESET (a slot holding a radio preset). Changes on the
 * speaker: renames that one slot through its own API (same station), then restores the old
 * name. No playback.
 */
export {};

const octUrl = String(Cypress.expose("octUrl") ?? "").replace(/\/$/, "");
const deviceId = String(Cypress.expose("deviceId") ?? "");
const slot = Number(Cypress.expose("preset") ?? 0);
const device = `${octUrl}/api/devices/${encodeURIComponent(deviceId)}`;
const TEST_NAME = "OCT Rename Test";

const escapeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

function store(ip: string, item: string, name: string) {
  const renamed = item.replace(
    /<itemName>[^<]*<\/itemName>/,
    `<itemName>${escapeXml(name)}</itemName>`
  );
  cy.request({
    method: "POST",
    url: `http://${ip}:8090/storePreset`,
    headers: { "Content-Type": "text/xml" },
    body: `<preset id="${slot}">${renamed}</preset>`,
  });
}

(octUrl && deviceId && slot >= 1 && slot <= 6 ? describe : describe.skip)(
  "Renamed preset on real hardware",
  () => {
    let ip = "";
    let item = "";
    let original = "";

    before(() => {
      cy.request(device).then(({ body }) => {
        ip = body.ip;
        cy.request(`http://${ip}:8090/presets`).then(({ body: xml }) => {
          const preset = new RegExp(`<preset id="${slot}"[\\s\\S]*?</preset>`).exec(
            String(xml)
          )?.[0];
          if (!preset) throw new Error(`Slot ${slot} is empty: store a radio station there first.`);
          item = /<ContentItem[\s\S]*<\/ContentItem>/.exec(preset)?.[0] ?? "";
          original = /<itemName>([^<]*)/.exec(preset)?.[1] ?? "";
          expect(item, "ContentItem").to.contain("location=");
        });
      });
    });

    after(() => {
      if (ip && item) store(ip, item, original);
    });

    it("shows the speaker's name after loading from the device", () => {
      store(ip, item, TEST_NAME);
      cy.visit(`/?device=${encodeURIComponent(deviceId)}`);
      cy.get(".rp-sync", { timeout: 20000 }).click();
      // stored presets are replaced only after a yes
      cy.get('[data-testid="confirm-dialog-confirm"]').click();
      cy.get(`[data-testid="preset-play-${slot}"]`, { timeout: 20000 }).should(
        "have.attr",
        "title",
        TEST_NAME
      );
    });
  }
);
