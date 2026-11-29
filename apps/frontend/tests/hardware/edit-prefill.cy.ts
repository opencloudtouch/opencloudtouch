/**
 * Real hardware: editing a radio preset saved from RadioBrowser or TuneIn prefills the stream URL
 * tab with the preset's stream URL (TuneIn: resolved by OCT), name and logo, so the user sees
 * where the preset plays from. Opening the dialog never changes the preset.
 *
 * Local only (cypress.hardware.config.ts, npm run test:hw); skips without CYPRESS_OCT_URL,
 * CYPRESS_HW_DEVICE_ID, CYPRESS_HW_PRESET, CYPRESS_HW_RADIOBROWSER_STATION and
 * CYPRESS_HW_TUNEIN_STATION (search term and result to pick). Overwrites that preset slot;
 * nothing is played.
 */
export {};

const octUrl = String(Cypress.expose("octUrl") ?? "").replace(/\/$/, "");
const deviceId = String(Cypress.expose("deviceId") ?? "");
const preset = Number(Cypress.expose("preset"));
const stations = {
  RadioBrowser: String(Cypress.expose("radiobrowserStation") ?? ""),
  TuneIn: String(Cypress.expose("tuneinStation") ?? ""),
};
const configured =
  !!octUrl &&
  !!deviceId &&
  preset >= 1 &&
  preset <= 6 &&
  !!stations.RadioBrowser &&
  !!stations.TuneIn;

const closeDialog = () => {
  // Chrome ignores synthetic keys on a native <dialog>, so fire its cancel event
  cy.get("dialog.dlg").then(($dialog) => {
    $dialog.get(0).dispatchEvent(new Event("cancel", { cancelable: true }));
  });
  cy.get("dialog.dlg", { timeout: 10000 }).should("not.exist");
};

type Saved = { station_name: string; station_url: string; station_favicon?: string };

/** Saves the station through the dialog's provider tab and yields the saved request body. */
const saveStation = (provider: keyof typeof stations) => {
  cy.intercept("POST", "**/api/presets/set").as("save");
  cy.get(`[data-testid="preset-change-${preset}"], [data-testid="preset-empty-${preset}"]`)
    .first()
    .click();
  cy.get("dialog.dlg", { timeout: 10000 }).should("be.visible");
  cy.contains(".rs-src button", provider).click();
  cy.get(".rs-search").clear().type(stations[provider]);
  cy.contains(".rs-item", stations[provider], { timeout: 30000 }).first().click();
  cy.get(".sd-actions .btn-primary", { timeout: 10000 }).should("be.visible").click();
  cy.wait("@save", { timeout: 30000 }).then(({ response }) => {
    expect(response?.statusCode, `save: ${JSON.stringify(response?.body)}`).to.eq(201);
  });
  cy.get("dialog.dlg", { timeout: 10000 }).should("not.exist");
  return cy.get<{ request: { body: Saved } }>("@save").its("request.body");
};

/** Reopens the preset, switches to the stream URL tab and yields the prefilled URL. */
const openStreamTab = (saved: Saved) => {
  // The speaker reports the new preset back a few seconds after the save; that push resets an
  // open dialog, so let it arrive first.
  cy.contains(`[data-testid="preset-${preset}"]`, saved.station_name, { timeout: 20000 });
  cy.wait(5000);
  cy.get(`[data-testid="preset-change-${preset}"]`).scrollIntoView().click();
  cy.get("dialog.dlg", { timeout: 10000 }).should("be.visible");
  cy.get('[data-test="manual-stream-mode"]').click();
  cy.get('[data-test="manual-stream-mode"]').should("have.attr", "aria-pressed", "true");
  cy.get('[data-test="manual-station-name"]').should("have.value", saved.station_name);
  cy.get('[data-test="manual-favicon-url"]').should("have.value", saved.station_favicon ?? "");
  return cy.get('[data-test="manual-stream-url"]');
};

(configured ? describe : describe.skip)("Edit prefills the stream URL tab on real hardware", () => {
  beforeEach(() => {
    // The page reloads the presets shortly after start; a dialog opened earlier would be reset
    cy.intercept("GET", `**/api/presets/${deviceId}`).as("presets");
    cy.visit(`/?device=${encodeURIComponent(deviceId)}`);
    cy.wait("@presets", { timeout: 20000 });
    cy.get(`[data-testid="preset-${preset}"]`, { timeout: 20000 }).should("exist");
  });

  it("RadioBrowser: shows the station's stream URL", () => {
    saveStation("RadioBrowser").then((saved) => {
      expect(saved.station_url).to.match(/^https?:\/\//);
      openStreamTab(saved).should("have.value", saved.station_url);
      closeDialog();
    });
  });

  it("TuneIn: shows the resolved stream URL", () => {
    saveStation("TuneIn").then((saved) => {
      // TuneIn presets are saved without a stream URL; OCT resolves it when the dialog opens
      openStreamTab(saved)
        .invoke("val", undefined)
        .should("match", /^https?:\/\//);
      closeDialog();
    });
  });
});
