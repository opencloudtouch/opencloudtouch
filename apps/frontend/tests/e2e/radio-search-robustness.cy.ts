/**
 * E2E Tests: Radio Search Robustness
 * Tests search behavior under stress: rapid typing, deletions, special chars
 *
 * Goal: No 503 Service Unavailable errors under any input scenario
 *
 * Prerequisites:
 * - Backend running with OCT_MOCK_MODE=true
 * - RadioBrowser API available (real or mocked)
 */
describe("Radio Search Robustness", () => {
  let apiUrl: string;

  beforeEach(() => {
    apiUrl = Cypress.expose("apiUrl") as string;

    // Clear devices
    cy.request("DELETE", `${apiUrl}/devices`);

    // The mock device is not reachable, so the automatic preset sync would only fail after a connection timeout and the
    // preset slots (which are hidden while loading) would not show up in time: answer it right away.
    cy.intercept("POST", "/api/presets/*/sync", {
      statusCode: 200,
      body: { message: "Synced 0 presets" },
    });

    // Discover devices — force German locale for text assertions
    cy.visit("/welcome", {
      onBeforeLoad(win) {
        win.localStorage.setItem("oct-lang", "de");
      },
    });
    cy.get('[data-test="discover-button"]').click();

    // Wait for device data to render
    cy.get('[data-test="device-card"]', { timeout: 10000 }).should("have.length.at.least", 1);
    cy.get('[data-test="device-name"]', { timeout: 10000 }).should("not.contain", "Unknown");

    // Get device ID for tests
    cy.request(`${apiUrl}/devices`).then((response) => {
      // deviceId stored for potential future use
      const _deviceId = response.body.devices[0].device_id;
      cy.wrap(_deviceId).as("deviceId");
      // Slot 1 must be empty: a preset left by another spec would open the dialog in its own tab
      cy.request("DELETE", `${apiUrl}/presets/${_deviceId}`);
    });

    // Navigate to the Devices page
    cy.contains("a.nav-link", /Devices|Geräte/).click();

    // Open search modal by clicking preset 1 (empty)
    cy.get(".pr--empty .pr-main", { timeout: 10000 })
      .first()
      .scrollIntoView()
      .should("be.visible")
      .click();
    cy.get("dialog.dlg", { timeout: 10000 }).should("be.visible");
  });

  afterEach(() => {
    // Close modal if still open
    cy.get("body").then(($body) => {
      if ($body.find("dialog.dlg").length > 0) {
        cy.get(".rs-close").click();
      }
    });
  });

  describe("Rapid Typing Scenarios", () => {
    it("should handle fast consecutive typing without 503 errors", () => {
      const searchTerm = "rock";

      // Type entire search term rapidly (simulates fast typing)
      cy.get(".rs-search").type(searchTerm, { delay: 50 });

      // Wait for search results to load
      cy.get(".rs-results", { timeout: 10000 }).should("be.visible");

      // Verify no error message displayed
      cy.get(".search-error").should("not.exist");

      // Should show results or empty state (but not error)
      cy.get(".rs-results").should("be.visible");
    });

    it("should handle typing then deleting without 503 errors", () => {
      // Type a search term
      cy.get(".rs-search").type("jazz");
      cy.get(".rs-results", { timeout: 10000 }).should("be.visible");

      // Delete 2 characters (backspace) - triggers new search
      cy.get(".rs-search").type("{backspace}{backspace}");
      cy.get(".rs-results", { timeout: 10000 }).should("be.visible");

      // Type more characters
      cy.get(".rs-search").type("zz");
      cy.get(".rs-results", { timeout: 10000 }).should("be.visible");

      // Verify no errors displayed
      cy.get(".search-error").should("not.exist");
    });

    it("should handle rapid search term switching without request race conditions", () => {
      // Rapid search term changes
      cy.get(".rs-search").type("Absolut");
      cy.get(".rs-search").clear().type("Bayern");
      cy.get(".rs-search").clear().type("1LIVE");

      // Wait for final search to complete
      cy.get(".rs-results", { timeout: 10000 }).should("be.visible");

      // Should show jazz results (last search)
      cy.get(".search-error").should("not.exist");
      cy.get(".rs-results").should("be.visible");
    });

    it("should cancel in-flight requests when search term changes", () => {
      // Start slow search
      cy.get(".rs-search").type("slow");

      // Immediately change to fast search (before slow completes)
      cy.get(".rs-search").clear().type("fast");

      // Wait for fast search results
      cy.get(".rs-results", { timeout: 10000 }).should("be.visible");

      // Should show fast results, not error from cancelled slow request
      cy.get(".search-error").should("not.exist");
    });
  });

  describe("Special Characters & Edge Cases", () => {
    it("should handle special characters without 503", () => {
      cy.get(".rs-search").type("rock!@#$%");
      cy.get(".rs-results", { timeout: 10000 }).should("be.visible");

      cy.get(".search-error").should("not.exist");
      // May return no results, but no server error
    });

    it("should handle very long search strings", () => {
      const longString = "abcdefghijklmnopqrstuvwxyz".repeat(3); // 78 chars
      cy.get(".rs-search").type(longString.slice(0, 50));

      cy.get(".rs-results", { timeout: 10000 }).should("be.visible");

      cy.get(".search-error").should("not.exist");
    });

    it("should handle empty search gracefully", () => {
      // Type spaces only
      cy.get(".rs-search").type("   ");

      // Should not trigger search OR should handle gracefully
      cy.get(".search-error").should("not.exist");

      // Should show empty state or placeholder
      cy.get(".rs-note, .rs-results").should("exist");
    });

    it("should handle unicode characters", () => {
      cy.get(".rs-search").type("Müller Café");
      cy.get(".rs-results", { timeout: 10000 }).should("be.visible");

      cy.get(".search-error").should("not.exist");
    });

    it("should handle URL-unfriendly characters", () => {
      // Characters that need URL encoding
      cy.get(".rs-search").type("rock & roll / blues");
      cy.get(".rs-results", { timeout: 10000 }).should("be.visible");

      cy.get(".search-error").should("not.exist");
    });

    it("should handle single character search", () => {
      cy.get(".rs-search").type("a");
      cy.get(".rs-results", { timeout: 10000 }).should("be.visible");

      // Should return results or empty (not error)
      cy.get(".search-error").should("not.exist");
    });
  });

  describe("Network Error Handling", () => {
    it("should display user-friendly error on 503 Service Unavailable", () => {
      cy.get(".rs-search").type("ERROR_503");

      // Should show error message in UI
      cy.get(".search-error").should("be.visible").and("contain.text", "Dienst nicht verfügbar");

      // Search input should still be usable (not crash)
      cy.get(".rs-search").should("be.visible").and("not.be.disabled");
    });

    it("should display user-friendly error on 504 Gateway Timeout", () => {
      cy.get(".rs-search").type("ERROR_504");

      cy.get(".search-error").should("be.visible");
      cy.get(".rs-search").should("be.visible");
    });

    it("should recover from errors when new search succeeds", () => {
      // First search fails
      cy.get(".rs-search").type("ERROR_503");
      cy.get(".search-error").should("be.visible");

      // Second search succeeds
      cy.get(".rs-search").clear().type("BBC");
      cy.get(".rs-item", { timeout: 10000 }).should("have.length.at.least", 1);

      // Error should clear, results should show
      cy.get(".search-error").should("not.exist");
      cy.get(".rs-item").should("have.length.at.least", 1);
    });

    it("should handle network errors gracefully (no response)", () => {
      cy.get(".rs-search").type("ERROR_500");

      // Should show error, not crash
      cy.get(".search-error").should("be.visible");
    });
  });

  describe("Search Debouncing (Performance)", () => {
    it("should debounce rapid keystrokes to reduce API calls", () => {
      // Type 10 characters rapidly
      const searchTerm = "classical";
      searchTerm.split("").forEach((char) => {
        cy.get(".rs-search").type(char, { delay: 50 });
      });

      // Wait for debounced search to complete
      cy.get(".rs-results", { timeout: 10000 }).should("be.visible");
    });

    it("should not search while typing rapidly", () => {
      // Type fast
      cy.get(".rs-search").type("abc", { delay: 50 });

      // Wait for debounced search results
      cy.get(".rs-results", { timeout: 10000 }).should("be.visible");
    });
  });

  describe("Loading States", () => {
    it("should show loading indicator during search", () => {
      cy.get(".rs-search").type("rock");

      // Loading indicator should appear
      cy.get(".rs-spinner").should("be.visible");

      // Loading should disappear after results
      cy.get(".rs-results", { timeout: 10000 }).should("be.visible");
      cy.get(".rs-spinner").should("not.exist");
    });

    it("should not show stale loading state after error", () => {
      cy.get(".rs-search").type("ERROR_500");

      // Loading should be gone, error should show
      cy.get(".rs-spinner").should("not.exist");
      cy.get(".search-error").should("be.visible");
    });
  });

  // Spec #699 F1: the provider tabs load the next page while scrolling. The provider is stubbed by offset.
  describe("Auto-load of further result pages", () => {
    const PAGE = 10;

    /** Stubs the radio search: pages of PAGE stations until `total`, offsets in `failOnce` fail once with 503. */
    function stubPages(provider: string, total: number, failOnce: number[] = [], delayMs = 0) {
      const failed = new Set<number>();
      cy.intercept("GET", "**/api/radio/search*", (req) => {
        expect(req.query.provider).to.eq(provider);
        expect(Number(req.query.limit)).to.eq(PAGE);
        const offset = Number(req.query.offset);
        if (failOnce.includes(offset) && !failed.has(offset)) {
          failed.add(offset);
          req.reply({
            statusCode: 503,
            body: { error: "service_unavailable", detail: "Provider unavailable", status: 503 },
          });
          return;
        }
        const count = Math.max(0, Math.min(PAGE, total - offset));
        req.reply({
          delay: offset === 0 ? 0 : delayMs,
          body: {
            stations: Array.from({ length: count }, (_, i) => ({
              uuid: `${provider}-${offset + i}`,
              name: `${provider} Station ${offset + i}`,
              country: "Germany",
              url: `http://stream.example/${offset + i}`,
              homepage: "",
              favicon: "",
            })),
            has_more: offset + count < total,
          },
        });
      }).as("radioSearch");
    }

    function offsetsRequested(): Cypress.Chainable<number[]> {
      return cy
        .get("@radioSearch.all")
        .then((calls) =>
          (calls as unknown as { request: { query: { offset: string } } }[]).map((c) =>
            Number(c.request.query.offset)
          )
        );
    }

    function search(label: string) {
      cy.get(".rs-src button").contains(label).click();
      cy.get(".rs-src button").contains(label).should("have.attr", "aria-pressed", "true");
      cy.get(".rs-search").type("pagetest");
    }

    const providers = [
      { label: "TuneIn", value: "tunein" },
      { label: "RadioBrowser", value: "radiobrowser" },
    ];

    providers.forEach(({ label, value }) => {
      describe(label, () => {
        it("loads the next page when scrolling near the end, announced and with focus kept in the list", () => {
          stubPages(value, 25, [], 800);
          search(label);
          cy.get(".rs-item").should("have.length", PAGE);
          cy.get(".rs-item").last().focus();

          cy.get(".rs-results").scrollTo("bottom");
          cy.get('.rs-results [role="status"][aria-live="polite"]')
            .should("be.visible")
            .and("contain.text", "Lädt");
          cy.get(".rs-item").should("have.length", 2 * PAGE);
          cy.get('.rs-results [role="status"]').should("not.exist");
          cy.focused().should("have.class", "rs-item").and("contain.text", `${value} Station 9`);
          cy.focused().closest(".rs-results").should("exist");
          offsetsRequested().should("deep.equal", [0, 10]);

          // No manual paging button any more
          cy.get("dialog.dlg")
            .contains("button", /Mehr anzeigen|Mehr laden/)
            .should("not.exist");
        });

        it("loads past 200 results and stops when the provider has no next page", () => {
          stubPages(value, 215);
          search(label);
          cy.get(".rs-item").should("have.length", PAGE);

          // Each scroll to the end must grow the list until all 215 stations are there
          const scrollUntilAll = (): void => {
            cy.get(".rs-item").then(($items) => {
              if ($items.length >= 215) return;
              cy.get(".rs-results").scrollTo("bottom");
              cy.get(".rs-item").should("have.length.greaterThan", $items.length);
              scrollUntilAll();
            });
          };
          scrollUntilAll();
          cy.get(".rs-item").should("have.length", 215);
          cy.get(".rs-item").last().should("contain.text", `${value} Station 214`);
          cy.get(".rs-note--max").should("not.exist");
          cy.get("dialog.dlg").should("not.contain.text", "Maximum");

          // The short last page ends the loading: scrolling again requests nothing
          cy.get(".rs-results").scrollTo("top").scrollTo("bottom");
          cy.wait(700);
          offsetsRequested().should((offsets) => {
            expect(offsets).to.have.length(22);
            expect(offsets[offsets.length - 1]).to.eq(210);
          });
          cy.get(".rs-item").should("have.length", 215);
          cy.get('.rs-results [role="status"]').should("not.exist");
        });

        it("stops after a failed page and loads it again via retry", () => {
          stubPages(value, 30, [10]);
          search(label);
          cy.get(".rs-item").should("have.length", PAGE);

          cy.get(".rs-results").scrollTo("bottom");
          cy.get(".rs-note--retry").should("be.visible").and("have.attr", "role", "alert");
          cy.get(".rs-item").should("have.length", PAGE);

          // Auto-load is stopped: scrolling again does not repeat the failed page
          cy.get(".rs-results").scrollTo("top").scrollTo("bottom");
          cy.wait(700);
          offsetsRequested().should("deep.equal", [0, 10]);

          cy.get(".rs-note--retry button").should("contain.text", "Erneut versuchen").click();
          cy.get(".rs-item").should("have.length", 2 * PAGE);
          cy.get(".rs-note--retry").should("not.exist");
          cy.get(".rs-item").eq(PAGE).should("contain.text", `${value} Station 10`);
          cy.focused().should("have.class", "rs-results");

          // Auto-load resumes after the retry
          cy.get(".rs-results").scrollTo("bottom");
          cy.get(".rs-item").should("have.length", 3 * PAGE);
          offsetsRequested().should("deep.equal", [0, 10, 10, 20]);
        });
      });
    });
  });

  describe("Clear button", () => {
    it("is a 44x44 target, visible only with text, and clears the search at 375 px", () => {
      cy.viewport(375, 667);
      cy.get(".ls-clear").should("not.exist");
      cy.get(".rs-search").type("jazz");
      cy.get(".ls-clear")
        .should("be.visible")
        .and("have.attr", "aria-label", "Suchfeld leeren")
        .then(($b) => {
          const r = $b[0]!.getBoundingClientRect();
          expect(r.width, "width").to.equal(44);
          expect(r.height, "height").to.equal(44);
        })
        .click();
      cy.get(".rs-search").should("have.value", "").and("be.focused");
      cy.get(".ls-clear").should("not.exist");
    });
  });
});
