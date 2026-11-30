/**
 * E2E: "Durchsuchen" on the device card opens the dialog in play mode; a stream URL plays at once
 * on that speaker without writing a preset, and the dock reports starting, playing and failure.
 *
 * Runs against the mock backend (OCT_MOCK_MODE=true): POST /play really reaches the mock client,
 * which accepts the content-item select. The 502 answer is stubbed.
 */
const DEVICE = "112233445566";
const STREAM = "http://stream.example/live.mp3";
const card = '[data-test="device-card"]';

describe("Play now from the browse entry", () => {
  let apiUrl: string;

  before(() => {
    apiUrl = (Cypress.expose("apiUrl") as string) ?? "http://localhost:7778/api";
  });

  beforeEach(() => {
    cy.viewport(390, 844);
    cy.intercept("POST", "/api/presets/*/sync", { statusCode: 200, body: { message: "Synced 0" } });
    cy.request("DELETE", `${apiUrl}/devices`);
    cy.visit("/welcome");
    cy.get('[data-test="discover-button"]').click();
    cy.get(card, { timeout: 10000 }).should("have.length.at.least", 1);
    cy.request(`${apiUrl}/presets/${DEVICE}`).then(({ body }) => {
      body.forEach((p: { preset_number: number }) =>
        cy.request("DELETE", `${apiUrl}/presets/${DEVICE}/${p.preset_number}`)
      );
    });
    cy.visit(`/?device=${DEVICE}`, {
      onBeforeLoad(win) {
        win.localStorage.setItem("oct-lang", "de");
      },
    });
  });

  const openBrowse = () => {
    cy.contains("button", "Durchsuchen").click();
    cy.get('[role="dialog"]').within(() => {
      cy.contains("h2", /^Auf .+ abspielen$/).should("be.visible");
      cy.contains("Ändert keine Presets.").should("be.visible");
      cy.contains("Abspielen ändert keine Presets.").should("be.visible");
    });
  };

  it("plays a stream URL on the speaker and leaves every preset empty", () => {
    cy.intercept("POST", `**/api/devices/${DEVICE}/play`).as("play");
    openBrowse();

    cy.get('[role="dialog"]').within(() => {
      cy.contains("button", /^Abspielen$/).should("be.disabled");
      cy.get('[data-test="manual-stream-url"]').type(STREAM);
      cy.contains("button", /^Abspielen$/).click();
    });

    cy.wait("@play").then(({ request, response }) => {
      expect(request.body).to.deep.equal({
        kind: "radio",
        name: "stream.example",
        stream_url: STREAM,
      });
      expect(response?.statusCode).to.eq(202);
    });
    cy.get('[role="dialog"] [role="status"]')
      .should("contain.text", "Spielt auf")
      .and("contain.text", "stream.example");

    cy.request(`${apiUrl}/presets/${DEVICE}`).its("body").should("have.length", 0);
  });

  it("shows an alert when the speaker refuses the stream", () => {
    cy.intercept("POST", `**/api/devices/${DEVICE}/play`, {
      statusCode: 502,
      body: { status: 502, detail: "stubbed", code: "play_failed" },
    }).as("play");
    openBrowse();

    cy.get('[role="dialog"]').within(() => {
      cy.get('[data-test="manual-stream-url"]').type(STREAM);
      cy.contains("button", /^Abspielen$/).click();
    });
    cy.wait("@play");
    cy.get('[role="dialog"] [role="alert"]').should("contain.text", "Wiedergabe nicht möglich");
    cy.get('[role="dialog"]')
      .contains("button", /^Abspielen$/)
      .should("be.enabled");
  });
});
