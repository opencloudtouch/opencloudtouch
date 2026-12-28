/**
 * E2E: "Presets vom Lautsprecher laden" says inline when OCT kept its stored presets because the
 * speaker uses another Marge server (import gate), instead of the success notice.
 *
 * Runs against the mock backend (OCT_MOCK_MODE=true). The mock never gates, so the sync answer
 * is stubbed: kept_stored_presets true for the gate, false for a normal sync. One preset is stored, so
 * the page asks before it replaces anything.
 */
const DEVICE = "112233445566";
const KEPT = "Gespeicherte Presets bleiben unverändert";
const SYNCED = "Presets übernommen";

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
    // With a stored preset the page does not load the empty list from the speaker by itself
    cy.intercept("GET", `/api/presets/${DEVICE}`, {
      statusCode: 200,
      body: [
        {
          id: 1,
          device_id: DEVICE,
          preset_number: 1,
          station_uuid: "u1",
          station_name: "SWR3",
          station_url: "http://s1.example/stream",
          created_at: "2026-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:00:00Z",
        },
      ],
    });
    cy.visit(`/?device=${DEVICE}`, {
      onBeforeLoad(win) {
        win.localStorage.setItem("oct-lang", "de");
      },
    });
    cy.get(".rp-sync", { timeout: 10000 }).should("be.enabled").click();
    // Stored presets are replaced only after a yes: until then nothing was sent
    cy.get('[role="alertdialog"]')
      .should("be.visible")
      .and("contain.text", "Das lässt sich nicht rückgängig machen.");
    cy.get("@sync.all").should("have.length", 0);
    cy.get('[data-testid="confirm-dialog-confirm"]').click();
    cy.wait("@sync");
  };

  beforeEach(() => {
    apiUrl = (Cypress.expose("apiUrl") as string) ?? "http://localhost:7778/api";
    cy.request("DELETE", `${apiUrl}/devices`);
    cy.visit("/welcome");
    cy.get('[data-test="discover-button"]').click();
    cy.get('[data-test="device-card"]', { timeout: 10000 }).should("have.length.at.least", 1);
  });

  it("shows the kept-presets notice, not the success notice, when the gate blocks the import", () => {
    stubSync(true);
    syncFromDevice();
    cy.get('[data-testid="sync-result"]').should("contain.text", KEPT).and("be.visible");
    cy.contains(SYNCED).should("not.exist");
    cy.get('[data-testid="sync-result"]')
      .contains("button", "Erneut versuchen")
      .should("not.exist");
  });

  it("still shows the success notice for a normal sync", () => {
    stubSync(false);
    syncFromDevice();
    cy.get('[data-testid="sync-result"]').should("contain.text", SYNCED);
    cy.contains(KEPT).should("not.exist");
  });
});
