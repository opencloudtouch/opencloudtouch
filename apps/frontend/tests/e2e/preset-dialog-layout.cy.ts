/**
 * E2E: chrome and layout of the preset dialog (mock mode).
 * Prerequisites: backend with OCT_MOCK_MODE=true (same setup as dlna-preset.cy.ts; the mock
 * "Many Tracks" folder has 124 children, so its list scrolls at every viewport).
 */
import { collectLayoutIssues, waitForStableLayout } from "./support/layoutAudit";

describe("Preset dialog chrome and layout", () => {
  const apiUrl = Cypress.expose("apiUrl");
  let deviceId: string;
  let lang = "de";

  beforeEach(() => {
    // The browser locale must not decide the UI language; the DLNA selectors use English labels.
    lang = "de";
    cy.on("window:before:load", (win) => win.localStorage.setItem("oct-lang", lang));
    cy.window().then((win) => win.sessionStorage.clear());
    cy.request("DELETE", `${apiUrl}/devices`);
    cy.visit("/welcome");
    cy.get('[data-test="discover-button"]').click();
    cy.waitForDevices();
    cy.request(`${apiUrl}/devices`).then((response) => {
      deviceId = response.body.devices[0].device_id;
      cy.request("GET", `${apiUrl}/presets/${deviceId}`).then((presets) => {
        presets.body.forEach((p: { preset_number: number }) =>
          cy.request("DELETE", `${apiUrl}/presets/${deviceId}/${p.preset_number}`)
        );
      });
    });
  });

  const openEmpty = (slot: number) => {
    cy.visit("/");
    cy.get(`[data-testid="preset-empty-${slot}"]`, { timeout: 15000 }).click();
    cy.get("dialog.dlg", { timeout: 10000 }).should("be.visible");
  };

  const openManyTracks = () => {
    openEmpty(1);
    cy.chooseSource("dlna-mode");
    cy.get(".dsl-row", { timeout: 15000 }).should("exist");
    cy.get("body").then(($body) => {
      if ($body.find('button[aria-label="Set up Mock Media Server"]').length) {
        cy.get('button[aria-label="Set up Mock Media Server"]').click();
      } else {
        cy.get('button[aria-label="Open Mock Media Server"]', { timeout: 15000 }).click();
      }
    });
    cy.get('button[aria-label="Open folder Many Tracks"]').click();
    cy.get(".dlb-list li", { timeout: 15000 }).should("have.length.at.least", 20);
  };

  it("titles the dialog with the slot number for an empty and a filled slot", () => {
    openEmpty(2);
    cy.get("#rs-title").should("have.text", "Preset 2 belegen");
    cy.get(".rs-close").click();
    cy.request("POST", `${apiUrl}/presets/set`, {
      device_id: deviceId,
      preset_number: 3,
      station_uuid: "mock-bbc-1",
      station_name: "BBC Radio 1",
      station_url: "https://stream.bbc.co.uk/radio1",
    });
    cy.visit("/");
    cy.get('[data-testid="preset-change-3"]', { timeout: 15000 }).click();
    cy.get("dialog.dlg").should("be.visible");
    cy.get("#rs-title").should("have.text", "Preset 3 belegen");
  });

  it("shows the provider search only for TuneIn and RadioBrowser", () => {
    openEmpty(1);
    cy.contains(".rs-src label", "Radio-Browser").click();
    cy.get(".rs-search").should("be.visible");
    cy.get("body").then(($body) => {
      if ($body.find(".rs-src label:contains('TuneIn')").length) {
        cy.contains(".rs-src label", "TuneIn").click();
        cy.get(".rs-search").should("be.visible");
      }
    });
    cy.chooseSource("manual-stream-mode");
    cy.get(".rs-search").should("not.exist");
    cy.get('[data-test="manual-stream-url"]').should("be.visible");
    cy.chooseSource("dlna-mode");
    cy.get(".rs-search").should("not.exist");
  });

  [320, 390, 1280].forEach((width) => {
    it(`keeps head, source switch and DLNA navigation fixed while the list scrolls at ${width}px`, () => {
      lang = "en";
      cy.viewport(width, 800);
      openManyTracks();
      cy.window().then((win) => waitForStableLayout(win));

      // The folder navigation lives in the head's context slot, the filter in the scroller.
      cy.get(".rs-bar .rs-ctx .dlb-crumbs").should("exist");
      cy.get(".rs-dlna .dlb-filter").should("exist");

      const rects = () =>
        cy.window().then((win) => {
          const top = (sel: string) => win.document.querySelector(sel)!.getBoundingClientRect().top;
          return {
            head: top(".rs-head"),
            bar: top(".rs-bar"),
            crumbs: top(".rs-bar .dlb-crumbs"),
            filter: top(".rs-dlna .dlb-filter"),
          };
        });

      // A gap between the title and the control bar, and the list starts below the bar.
      cy.window().then((win) => {
        const q = (sel: string) => win.document.querySelector(sel)!.getBoundingClientRect();
        expect(q(".rs-bar").top - q("#rs-title").bottom, "gap below the title").to.be.at.least(8);
        expect(q(".rs-dlna").top, "list below the bar").to.be.at.least(q(".rs-bar").bottom - 1);
      });

      rects().then((before) => {
        cy.get(".rs-dlna").then(($s) => {
          expect($s[0]!.scrollHeight, "list scrolls").to.be.greaterThan($s[0]!.clientHeight + 100);
        });
        cy.get(".rs-dlna").scrollTo("bottom", { ensureScrollable: false });
        cy.get(".rs-dlna").should(($s) => expect($s[0]!.scrollTop).to.be.greaterThan(100));
        rects().then((after) => {
          expect(after.head, "head").to.eq(before.head);
          expect(after.bar, "source switch").to.eq(before.bar);
          expect(after.crumbs, "folder navigation").to.eq(before.crumbs);
          // Sticky filter: its field is pinned to the top of the scroller, only its label scrolls away.
          cy.get(".rs-dlna").then(($s) => {
            const field = $s[0]!.querySelector(".dlb-filter input")!.getBoundingClientRect();
            expect(field.top - $s[0]!.getBoundingClientRect().top, "field pinned").to.be.within(
              0,
              16
            );
          });
        });
      });

      cy.window().then((win) => {
        const issues = collectLayoutIssues(win).filter(
          (i) => i.kind === "page-overflow" || i.kind === "edge-overflow"
        );
        expect(issues, JSON.stringify(issues)).to.have.length(0);
      });
    });
  });

  it("announces folder loading and saving in live regions of the DLNA tab", () => {
    lang = "en";
    cy.intercept("GET", "**/browse*", (req) =>
      req.on("response", (res) => {
        res.setDelay(800);
      })
    );
    cy.intercept("GET", "**/first-child-audio*", (req) =>
      req.on("response", (res) => {
        res.setDelay(800);
      })
    );
    openEmpty(3);
    cy.chooseSource("dlna-mode");
    cy.get(".dsl-row", { timeout: 15000 }).should("exist");
    cy.get("body").then(($body) => {
      if ($body.find('button[aria-label="Set up Mock Media Server"]').length) {
        cy.get('button[aria-label="Set up Mock Media Server"]').click();
      } else {
        cy.get('button[aria-label="Open Mock Media Server"]', { timeout: 15000 }).click();
      }
    });
    cy.get('button[aria-label="Open folder Albums"]').click();
    // <output> is an implicit polite live region (role status)
    cy.get(".rs-dlna .dlb-loading output").should("contain.text", "Loading folder");
    cy.get('button[aria-label^="Save “Album One” to preset"]', { timeout: 15000 }).click();
    cy.get(".rs-dlna output.dlp-loading").should("contain.text", "Saving to preset 3");
    // The toast outlives the dialog; the announcer reads it out, it carries no role itself.
    cy.get(".toast-success", { timeout: 15000 })
      .should("contain.text", "Preset 3 saved.")
      .and("have.attr", "data-test", "toast-notification");
  });
});
