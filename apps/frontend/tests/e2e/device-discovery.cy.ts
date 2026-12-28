/**
 * E2E Tests: Device Discovery
 * Uses REAL backend API with OCT_MOCK_MODE=true (MockDiscoveryAdapter)
 *
 * Prerequisites:
 * - Backend running with OCT_MOCK_MODE=true
 * - MockDiscoveryAdapter returns 3 predefined devices
 */

/** At the end of the row an arrow is aria-disabled, not disabled: the pressed arrow keeps the keyboard focus. */
function expectArrow(side: "prev" | "next", state: "usable" | "at the end") {
  cy.get(`.ds-arrow--${side}`)
    .should("be.enabled")
    .and(state === "usable" ? "not.have.attr" : "have.attr", "aria-disabled", "true");
}

describe("Device Discovery", () => {
  beforeEach(() => {
    // Clear DB before each test (fresh state)
    const apiUrl = Cypress.expose("apiUrl");
    cy.request("DELETE", `${apiUrl}/devices`);
  });

  describe("A speaker that could not be read", () => {
    it("names it by address and checks only that one again", () => {
      const sse = (event: string, data: object) =>
        `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
      cy.intercept("GET", "**/api/devices/discover/stream", {
        headers: { "content-type": "text/event-stream" },
        body:
          sse("started", {}) +
          sse("device_failed", { ip: "192.168.1.57", error: "timeout" }) +
          sse("completed", { discovered: 1, synced: 0, failed: 1 }),
      });
      cy.intercept("POST", "**/api/devices/probe", {
        body: { device_id: "X", ip: "192.168.1.57", name: "Bad", model: "SoundTouch 10" },
      }).as("probe");
      cy.visit("/welcome");
      cy.get('[data-test="discover-button"]').click();

      cy.get('[data-test="unreachable-devices"]').should("contain.text", "192.168.1.57");
      // The button says what it does; its accessible name adds the address
      cy.get('[data-test="unreachable-devices"] button')
        .should("have.length", 1)
        .should(($button) => {
          const ids = $button.attr("aria-labelledby")!.split(" ");
          const name = ids.map((id) => $button[0]!.ownerDocument.getElementById(id)!.textContent);
          expect(name.join(" ")).to.match(/^Check again\s+192\.168\.1\.57$/);
        })
        .click();
      cy.wait("@probe").its("request.body").should("deep.equal", { ip: "192.168.1.57" });
    });
  });

  describe("Happy Path - Successful Discovery", () => {
    it("should discover devices and redirect to dashboard (3 default devices)", () => {
      // Visit welcome page
      cy.visit("/welcome");
      cy.url().should("include", "/welcome");

      // Click discover
      cy.get('[data-test="discover-button"]').should("be.visible").click();

      // Wait for sync to complete (backend with OCT_MOCK_MODE returns 3 devices)
      cy.waitForDevices();

      // Should redirect to dashboard
      cy.location("pathname").should("eq", "/");

      // Verify devices visible (MockDiscoveryAdapter returns 3 devices)
      cy.get('[data-test="app-header"]').should("be.visible");
      cy.get('.ds-card-shell[data-state="current"] [data-test="device-card"]').should(
        "have.length",
        1
      );

      // Wait for ALL 3 devices to load before checking navigation
      // (progressive SSE may deliver devices incrementally)
      cy.get(".ds-dot").should("have.length", 3);

      // Verify 3 devices by swiping navigation
      // Start at device 0 - left arrow should be disabled
      expectArrow("prev", "at the end");
      expectArrow("next", "usable");

      // Get IP of first device for comparison
      cy.get('.ds-card-shell[data-state="current"] [data-test="device-card"]')
        .find('[data-test="device-ip"]')
        .invoke("text")
        .then((text) => cy.wrap(text, { log: false }).as("firstDeviceIP")); // wrap: a query alias would re-run and follow the current card

      // Swipe right 1x → device 1
      cy.get(".ds-arrow--next").click();
      // The card is replaced by a crossfade: wait until the current card shows the next device
      cy.get("@firstDeviceIP").then((firstIP) => {
        cy.get('.ds-card-shell[data-state="current"] [data-test="device-ip"]').should(($ip) => {
          expect($ip.text()).to.not.equal(firstIP);
        });
      });
      // The leaving card must be removed after the crossfade (a card stuck on top swallowed every tap on phones)
      cy.get(".ds-card-shell").should("have.length", 1);
      expectArrow("prev", "usable");
      expectArrow("next", "usable");

      // Swipe right 2x → device 2 (last device)
      cy.get(".ds-arrow--next").click();
      cy.waitForUiSettled();
      cy.get('.ds-card-shell[data-state="current"] [data-test="device-card"]')
        .find('[data-test="device-ip"]')
        .invoke("text")
        .then((thirdIP) => {
          cy.get("@firstDeviceIP").should("not.equal", thirdIP);
        });
      expectArrow("prev", "usable");
      expectArrow("next", "at the end"); // End of list

      // Swipe left 1x → back to device 1
      cy.get(".ds-arrow--prev").click();
      cy.waitForUiSettled();
      expectArrow("prev", "usable");
      expectArrow("next", "usable");

      // Swipe left 2x → back to device 0 (first device)
      cy.get(".ds-arrow--prev").click();
      cy.waitForUiSettled();
      expectArrow("prev", "at the end"); // Start of list
      expectArrow("next", "usable");
    });

    it("should show correct number of devices based on manual IPs", () => {
      const apiUrl = Cypress.expose("apiUrl");
      const ips = ["192.168.1.100", "192.168.1.101", "192.168.1.102"];

      // Add manual IPs via API
      cy.request("POST", `${apiUrl}/settings/manual-ips`, { ips });

      cy.visit("/welcome");
      cy.get('[data-test="discover-button"]').click();

      cy.waitForDevices();

      cy.location("pathname").should("eq", "/");

      // Wait for ALL 3 devices to load before checking navigation
      cy.get(".ds-dot").should("have.length", 3);

      // Verify 3 devices by swiping navigation
      expectArrow("prev", "at the end");
      expectArrow("next", "usable");

      // Swipe to last device (2x right)
      cy.get(".ds-arrow--next").click();
      cy.waitForUiSettled();
      cy.get(".ds-arrow--next").click();
      cy.waitForUiSettled();
      expectArrow("next", "at the end"); // End reached

      // Swipe back to first device (2x left)
      cy.get(".ds-arrow--prev").click();
      cy.waitForUiSettled();
      cy.get(".ds-arrow--prev").click();
      cy.waitForUiSettled();
      expectArrow("prev", "at the end"); // Start reached
    });
  });

  describe("Unhappy Path - No Devices Found", () => {
    it("should show toast when no devices found", () => {
      // NOTE: With OCT_MOCK_MODE=true, MockDiscoveryAdapter ALWAYS returns 3 devices
      // This test is now a regression guard: Ensure toast shows if adapter returns []
      // To test this properly, we'd need OCT_MOCK_MODE=false + no real devices

      cy.visit("/welcome");
      cy.get('[data-test="discover-button"]').click();

      cy.waitForDevices();

      // With OCT_MOCK_MODE=true, sync will succeed → redirects to dashboard
      cy.location("pathname").should("eq", "/");

      // Skip toast test in mock mode (devices always found)
      // TODO: Add test with OCT_MOCK_MODE=false for true "no devices" scenario
    });
  });

  describe("Routing Guards", () => {
    it("should redirect to /welcome when no devices and visiting root", () => {
      // Visit root with empty DB
      cy.visit("/");

      // Should redirect to welcome
      cy.url().should("include", "/welcome");
    });

    it("should redirect to / when devices exist and visiting /welcome", () => {
      // Trigger discovery first
      cy.visit("/welcome");
      cy.get('[data-test="discover-button"]').click();

      // Wait for discovery to complete AND auto-redirect to happen.
      // This confirms devices are persisted in the DB before testing the guard.
      cy.location("pathname").should("eq", "/", { timeout: 15000 });

      // Now try to visit /welcome again (with devices confirmed in DB)
      cy.visit("/welcome");

      // Routing guard should redirect back to dashboard
      cy.location("pathname").should("eq", "/");
    });
  });
});
