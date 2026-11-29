/**
 * Real hardware: right after a page load the preset slots are not offered as empty before the
 * presets answered (a click would open an "empty slot" dialog for a slot that holds a preset).
 *
 * Local only (cypress.hardware.config.ts, npm run test:hw); skips without CYPRESS_OCT_URL and
 * CYPRESS_HW_DEVICE_ID; the speaker needs at least one preset. Read-only: nothing changes on it.
 */
export {};

const octUrl = String(Cypress.expose("octUrl") ?? "");
const deviceId = String(Cypress.expose("deviceId") ?? "");

(octUrl && deviceId ? describe : describe.skip)("Preset slots on page load", () => {
  it("never shows empty slots before the first presets answer", () => {
    cy.visit(`/?device=${encodeURIComponent(deviceId)}`, {
      onBeforeLoad(win) {
        // Empty slots rendered while no filled row exists yet: the page had no presets answer then.
        const seen: string[] = [];
        Object.assign(win, { emptyBeforeAnswer: seen });
        new win.MutationObserver(() => {
          const doc = win.document;
          if (doc.querySelector('[data-testid^="preset-play-"]')) return;
          doc
            .querySelectorAll('[data-testid^="preset-empty-"]')
            .forEach((el) => seen.push(el.getAttribute("data-testid") ?? ""));
        }).observe(win.document, { childList: true, subtree: true });
      },
    });
    cy.get('[data-testid="preset-list"]', { timeout: 20000 }).should("exist");
    cy.get('[data-testid="loading-indicator"]', { timeout: 20000 }).should("not.exist");
    cy.window().its("emptyBeforeAnswer").should("have.length", 0);
  });
});
