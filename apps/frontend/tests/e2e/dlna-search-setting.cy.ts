/**
 * E2E: library search switch in Settings and its effect on the DLNA tab (mock mode).
 * Prerequisites: backend with OCT_MOCK_MODE=true. "Mock Media Server" passes the search probe,
 * "Mock Slow Search Server" times out on every field (autoSlow), "Mock Title Search Server"
 * passes the title only. The settings live in the backend process: every test starts with the
 * Mock Media Server switched on again.
 */
import { collectLayoutIssues, waitForStableLayout } from "./support/layoutAudit";

describe("Library search setting", () => {
  const apiUrl = Cypress.expose("apiUrl");
  const MEDIA_ID = "4d696e69-0000-0000-0000-00000000c0de";
  const SLOW_ID = "4d696e69-0000-0000-0000-00000000c0df";
  const rowOf = (name: string) => cy.contains(".ms-row", name);
  // Each row also has a switch that hides the server
  const SEARCH_SWITCH = '[role="switch"][aria-label^="Library search"]';

  beforeEach(() => {
    // Mock speakers have no OCT account; without one the list blocks "Set up".
    cy.assumeSpeakerAccount();
    cy.on("window:before:load", (win) => win.localStorage.setItem("oct-lang", "en"));
    cy.window().then((win) => win.sessionStorage.clear());
    cy.request("DELETE", `${apiUrl}/devices`);
    cy.visit("/welcome");
    cy.get('[data-test="discover-button"]').click();
    cy.waitForDevices();
    cy.request("PUT", `${apiUrl}/dlna/servers/${MEDIA_ID}/search`, { enabled: true });
    // Make sure the one-time probe of the slow server has run.
    cy.request({
      url: `${apiUrl}/dlna/servers/${SLOW_ID}/search?q=single`,
      failOnStatusCode: false,
    });
  });

  const openServerInDialog = (name = "Mock Media Server") => {
    cy.visit("/");
    cy.get('[data-testid="preset-empty-4"]', { timeout: 15000 }).click();
    cy.chooseSource("dlna-mode");
    cy.get(".dsl-row", { timeout: 15000 }).should("exist");
    cy.get("body").then(($body) => {
      if ($body.find(`button[aria-label="Set up ${name}"]`).length) {
        cy.get(`button[aria-label="Set up ${name}"]`).click();
      }
    });
    cy.get(`button[aria-label="Open ${name}"]`, { timeout: 15000 }).click();
    cy.get(".dlb-list").should("exist");
  };

  it("lists the mock servers with their state", () => {
    cy.visit("/settings");
    cy.get("#st-dlna-title").should("have.text", "Media servers (DLNA)");
    rowOf("Mock Media Server").find(SEARCH_SWITCH).should("have.attr", "aria-checked", "true");
    rowOf("Mock Slow Search Server").within(() => {
      cy.get(SEARCH_SWITCH).should("have.attr", "aria-checked", "false");
      cy.contains("Switched off automatically").should("be.visible");
    });
  });

  it("shows the failed re-test of the slow server", () => {
    // The mock answers at once; hold the real answer back so the busy state is observable.
    cy.intercept("POST", "**/search/retest", (req) =>
      req.continue((res) => {
        res.setDelay(1500);
      })
    );
    cy.visit("/settings");
    rowOf("Mock Slow Search Server").within(() => {
      cy.contains("button", "Test again").click();
      cy.get('button[aria-busy="true"]').should("exist");
      cy.get(".ms-result", { timeout: 30000 }).should(
        "contain.text",
        "Tested again: no answer within 3 seconds."
      );
    });
  });

  it("switching off disables the library scope in the DLNA tab and links back to the row", () => {
    cy.visit("/settings");
    rowOf("Mock Media Server").find(SEARCH_SWITCH).click();
    rowOf("Mock Media Server").find(SEARCH_SWITCH).should("have.attr", "aria-checked", "false");
    cy.contains(".ms-row", "Mock Media Server").should("contain.text", "Switched off by you");

    openServerInDialog();
    cy.contains("button", "Whole library").should("have.attr", "aria-disabled", "true");
    cy.get(".ls-note").should("contain.text", "You switched it off in Settings");
    cy.contains("button", "Whole library").click();
    cy.contains("button", "This folder").should("have.attr", "aria-pressed", "true");

    cy.get(".ls-note-link").click();
    cy.location("pathname").should("eq", "/settings");
    cy.location("hash").should("eq", `#st-dlna-${MEDIA_ID}`);
    cy.get(`#st-dlna-${MEDIA_ID}`).should("have.focus");

    rowOf("Mock Media Server").find(SEARCH_SWITCH).click();
    rowOf("Mock Media Server").find(SEARCH_SWITCH).should("have.attr", "aria-checked", "true");
    openServerInDialog();
    cy.contains("button", "Whole library").should("not.have.attr", "aria-disabled");
    cy.get(".ls-note").should("not.exist");
  });

  [320, 375, 1280].forEach((width) => {
    it(`lays the section out without overflow at ${width}px`, () => {
      cy.viewport(width, 900);
      cy.visit("/settings");
      cy.contains(".ms-row", "Mock Slow Search Server").should("be.visible");
      cy.contains(".ms-row", "Mock Slow Search Server").within(() => {
        cy.contains("button", "Test again").click();
        cy.get(".ms-result", { timeout: 30000 }).should("be.visible");
      });
      cy.window().then((win) => waitForStableLayout(win));
      cy.window().then((win) => {
        const issues = collectLayoutIssues(win).filter(
          (i) => i.kind === "page-overflow" || i.kind === "edge-overflow"
        );
        expect(issues, JSON.stringify(issues)).to.have.length(0);
      });
    });
  });

  it("keeps the disabled scope and its note inside the dialog at 320px", () => {
    cy.viewport(320, 700);
    openServerInDialog("Mock Slow Search Server");
    cy.get(".ls-note").should("be.visible");
    cy.window().then((win) => waitForStableLayout(win));
    cy.window().then((win) => {
      const issues = collectLayoutIssues(win).filter(
        (i) => i.kind === "page-overflow" || i.kind === "edge-overflow"
      );
      expect(issues, JSON.stringify(issues)).to.have.length(0);
    });
  });
});
