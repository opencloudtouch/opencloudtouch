/**
 * E2E: "Vom Gerät laden" tells the user when OCT kept its stored presets because the speaker
 * uses another Marge server (import gate), instead of the success toast.
 *
 * Runs against the mock backend (OCT_MOCK_MODE=true). The mock never gates, so the sync answer
 * is stubbed: kept_stored_presets true for the gate, false for a normal sync.
 */
const DEVICE = "112233445566";
const KEPT =
  "Dieser Lautsprecher nutzt einen anderen Server, die gespeicherten Presets bleiben unverändert.";
const SYNCED = "Presets erfolgreich vom Gerät geladen.";

describe("Preset sync from a speaker of another server", () => {
  let apiUrl: string;

  const stubSync = (kept: boolean) =>
    cy
      .intercept("POST", "/api/presets/*/sync", {
        statusCode: 200,
        body: { message: "Synced 0 presets", kept_stored_presets: kept },
      })
      .as("sync");

  const syncFromDevice = () => {
    cy.visit(`/?device=${DEVICE}`, {
      onBeforeLoad(win) {
        win.localStorage.setItem("oct-lang", "de");
      },
    });
    cy.get(".rp-sync", { timeout: 10000 }).should("be.enabled").click();
    cy.wait("@sync");
  };

  beforeEach(() => {
    apiUrl = (Cypress.expose("apiUrl") as string) ?? "http://localhost:7778/api";
    cy.request("DELETE", `${apiUrl}/devices`);
    cy.visit("/welcome");
    cy.get('[data-test="discover-button"]').click();
    cy.get('[data-test="device-card"]', { timeout: 10000 }).should("have.length.at.least", 1);
  });

  it("shows the kept-presets hint, not the success toast, when the gate blocks the import", () => {
    stubSync(true);
    syncFromDevice();
    cy.get('[data-test="toast-message"]').should("have.text", KEPT);
    cy.get(".toast-info").should("be.visible");
    cy.contains(SYNCED).should("not.exist");
  });

  it("still shows the success toast for a normal sync", () => {
    stubSync(false);
    syncFromDevice();
    cy.get('[data-test="toast-message"]').should("have.text", SYNCED);
    cy.contains(KEPT).should("not.exist");
  });
});
