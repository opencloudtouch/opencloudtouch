/**
 * Real hardware: a DLNA folder and a DLNA track saved through the preset dialog reach the
 * speaker. Every step is a click in the OCT UI; the speaker's own preset list is read back with
 * "Load presets from speaker", which replaces OCT's list by the speaker's.
 *
 * Local only (cypress.hardware.config.ts, npm run test:hw); skips without CYPRESS_OCT_URL,
 * CYPRESS_HW_DEVICE_ID, CYPRESS_HW_DLNA_PRESET, CYPRESS_HW_DLNA_SERVER and the folder or track
 * path. The slot must be empty and the folder/track must not be on another slot: the speaker
 * keeps each content on one slot only and silently removes it from the other. The run checks
 * that every other slot is unchanged and empties its slot again at the end; plays nothing.
 */
export {};

const deviceId = String(Cypress.expose("deviceId") ?? "");
const octUrl = String(Cypress.expose("octUrl") ?? "").replace(/\/$/, "");
// Own slot, not CYPRESS_HW_PRESET: other specs need a radio preset there.
const preset = Number(Cypress.expose("dlnaPreset"));
const server = String(Cypress.expose("dlnaServer") ?? "");
const folderPath = String(Cypress.expose("dlnaFolder") ?? "");
const trackPath = String(Cypress.expose("dlnaTrack") ?? "");
const configured = !!octUrl && !!deviceId && preset >= 1 && preset <= 6 && !!server;

const segments = (path: string) => path.split(">").map((s) => s.trim());
const row = `[data-testid="preset-${preset}"]`;
const presetsApi = `${octUrl}/api/presets/${encodeURIComponent(deviceId)}`;

interface PresetRecord {
  preset_number: number;
  station_url: string;
}
/** The other slots as "number=location", read from OCT after a sync with the speaker. */
const otherSlots = () =>
  cy
    .request("POST", `${presetsApi}/sync`)
    .then(() => cy.request<PresetRecord[]>(presetsApi))
    .then(({ body }) =>
      body
        .filter((p) => p.preset_number !== preset)
        .map((p) => `${p.preset_number}=${p.station_url}`)
        .sort()
    );
let othersBefore: string[] = [];

/** Opens the slot's dialog at the server root, whatever the slot holds now. */
const openServerRoot = () => {
  cy.visit(`/?device=${encodeURIComponent(deviceId)}`);
  cy.get(row, { timeout: 20000 }).should("exist");
  cy.get(`[data-testid="preset-change-${preset}"], [data-testid="preset-empty-${preset}"]`)
    .first()
    .click();
  // The radio itself is visually hidden; a user clicks its label
  cy.get('[data-test="dlna-mode"]').next("label").click();
  // A DLNA slot reopens at its saved folder (the server list may show first, then gives way):
  // OCT's own record says which view to wait for.
  cy.request({
    url: `${presetsApi}/${preset}`,
    failOnStatusCode: false,
  }).then(({ body }) => {
    cy.get(body?.dlna ? ".dlb-crumbs" : ".dsl-row", { timeout: 30000 }).should("exist");
  });
  // On this server the first crumb leads to the root; else back to the server list.
  cy.get("body").then(($body) => {
    if ($body.find(`.dlb-crumb[title="${server}"]`).length) return;
    const all = $body.find('button[aria-label="All media servers"]');
    if (all.length) cy.wrap(all).click();
    // The network search (~6 s) re-renders the rows: open the server once it has ended.
    const open = `button[aria-label="Open ${server}"]`;
    cy.get(open, { timeout: 30000 }).should("exist");
    cy.get(".dsl-loading", { timeout: 30000 }).should("not.exist");
    cy.get(open).click();
  });
  // Until the saved folder's path resolves, the server shows as the current crumb.
  cy.get(".dlb-list", { timeout: 30000 }).should("exist");
  cy.get(".dlb-loading", { timeout: 30000 }).should("not.exist");
  cy.get("body").then(($body) => {
    const root = $body.find(`button.dlb-crumb[title="${server}"]`);
    if (root.length) cy.wrap(root).click();
  });
  cy.get('.dlb-crumb--current[aria-current="location"]').should("have.text", server);
};

/** Opens every folder of the path but the last segment, then presses "Save" on that one. */
const selectPath = (path: string) => {
  cy.intercept("POST", "**/api/presets/dlna").as("save");
  const parts = segments(path);
  parts.slice(0, -1).forEach((title) => {
    cy.get(`button[aria-label="Open folder ${title}"]`, { timeout: 30000 }).click();
  });
  cy.get(`button[aria-label^="Save “${parts.at(-1)}” to preset"]`, { timeout: 30000 }).click();
};

/** Saved, then confirmed by the speaker's own preset list. */
const expectOnSpeaker = (title: string) => {
  cy.wait("@save", { timeout: 30000 }).then(({ response }) => {
    expect(response?.statusCode, `save: ${JSON.stringify(response?.body)}`).to.eq(201);
  });
  cy.get(row, { timeout: 30000 }).should("contain.text", title);
  cy.intercept("POST", "**/api/presets/*/sync").as("sync");
  cy.get(".rp-sync").click();
  // stored presets are replaced only after a yes
  cy.get('[data-testid="confirm-dialog-confirm"]').click();
  cy.wait("@sync", { timeout: 30000 }).its("response.statusCode").should("eq", 200);
  cy.get(row, { timeout: 30000 }).should("contain.text", title);
  otherSlots().then((others) => {
    expect(others, "other slots (the content must not be on another slot)").to.deep.eq(
      othersBefore
    );
  });
};

/** The case's body when its CYPRESS_HW_* value is set; without one, Mocha reports the case pending. */
const when = (ready: unknown, body: () => void) => (ready ? body : undefined);

(configured ? describe : describe.skip)("DLNA preset save on real hardware", () => {
  before(() => {
    cy.request({ url: `${presetsApi}/${preset}`, failOnStatusCode: false }).then(({ status }) => {
      if (status !== 404) throw new Error(`Slot ${preset} is not empty: choose an empty slot.`);
    });
    otherSlots().then((others) => {
      othersBefore = others;
    });
  });

  after(() => {
    // Leave the slot empty again, on the speaker (DELETE removes it there) and in OCT.
    cy.request({ method: "DELETE", url: `${presetsApi}/${preset}`, failOnStatusCode: false });
    cy.request({ url: `${presetsApi}/${preset}`, failOnStatusCode: false })
      .its("status")
      .should("eq", 404);
  });

  beforeEach(() => {
    // Selectors use English labels; the browser locale must not decide the UI language.
    cy.on("window:before:load", (win) => win.localStorage.setItem("oct-lang", "en"));
  });

  it(
    "saves a folder as preset",
    when(folderPath, () => {
      openServerRoot();
      selectPath(folderPath);
      // A folder whose first item is no song asks first: the question must be in view.
      // Otherwise the dialog closes at once and the slot shows the progress.
      const WARNING = '.dlp [role="alert"]';
      cy.get("body", { timeout: 30000 }).should(($body) => {
        const warned = $body.find(WARNING).length > 0;
        expect(warned || $body.find(".dlp").length === 0, "warning or closed").to.equal(true);
      });
      cy.get("body").then(($body) => {
        const box = $body.find(WARNING).get(0)?.getBoundingClientRect();
        if (!box) return;
        expect(box.top, "warning top").to.be.at.least(0);
        expect(box.bottom, "warning bottom").to.be.at.most(Cypress.config("viewportHeight"));
        cy.contains("button", "Save anyway").click();
      });
      expectOnSpeaker(segments(folderPath).at(-1) ?? "");
    })
  );

  it(
    "saves a track as preset",
    when(trackPath, () => {
      openServerRoot();
      selectPath(trackPath);
      expectOnSpeaker(segments(trackPath).at(-1) ?? "");
    })
  );
});
