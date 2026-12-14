/**
 * E2E Tests: Bose Cloud Emulator
 *
 * Tests the three cloud emulation domains (marge, bmx, swupdate)
 * that replace Bose's real cloud services for offline SoundTouch operation.
 *
 * Prerequisites:
 * - Backend running with OCT_MOCK_MODE=true on port 7778
 *
 * Endpoints tested:
 *   marge (streaming.bose.com):
 *     GET /streaming/sourceproviders                 → Source provider table XML
 *     GET /streaming/account/{id}/provider_settings  → Provider settings XML
 *     GET /v1/systems/devices/{id}                   → 404 (no firmware calls it)
 *
 *   bmx (content.api.bose.io):
 *     GET /bmx/registry/v1/services         → Service registry JSON
 *     GET /bmx/tunein/v1/playback/station/{id} → TuneIn stream resolve
 *
 *   swupdate (worldwide.bose.com):
 *     GET /updates/soundtouch               → Firmware INDEX.XML
 *     GET /ced/eup/downloads/rel/{file}     → Firmware download (blocked)
 */
describe("Bose Cloud Emulator", () => {
  // The emulator routes are served by the backend itself, not by the vite preview proxy.
  const BACKEND = new URL(Cypress.expose("apiUrl") as string).origin;
  const TEST_DEVICE_ID = "MOCK_DEVICE_001";

  // ─── Marge (streaming.bose.com) ───────────────────────────────────────────

  describe("Marge — speaker-facing paths", () => {
    it("should return the source provider table as XML", () => {
      cy.request(`${BACKEND}/streaming/sourceproviders`).then((resp) => {
        expect(resp.status).to.eq(200);
        expect(resp.headers["content-type"]).to.include("xml");
      });
    });

    it("should return provider settings as XML", () => {
      cy.request(`${BACKEND}/streaming/account/123/provider_settings`).then((resp) => {
        expect(resp.status).to.eq(200);
        expect(resp.body).to.include("<providerSettings");
      });
    });

    it("should not serve the /v1/systems paths no firmware calls (GAP-11)", () => {
      cy.request({
        url: `${BACKEND}/v1/systems/devices/${TEST_DEVICE_ID}`,
        failOnStatusCode: false,
      }).then((resp) => {
        expect(resp.status).to.eq(404);
      });
    });
  });

  // ─── BMX (content.api.bose.io) ────────────────────────────────────────────

  describe("BMX — Service Registry", () => {
    it("should return service registry with TUNEIN", () => {
      cy.request(`${BACKEND}/bmx/registry/v1/services`).then((resp) => {
        expect(resp.status).to.eq(200);
        const body = typeof resp.body === "string" ? JSON.parse(resp.body) : resp.body;
        const services = body.bmx_services || [];
        const tuneIn = services.find((s: { id: { name: string } }) => s.id.name === "TUNEIN");
        assert.isDefined(tuneIn, "TUNEIN service");
      });
    });

    it("should list only services the firmware knows (GAP-14)", () => {
      cy.request(`${BACKEND}/bmx/registry/v1/services`).then((resp) => {
        const body = typeof resp.body === "string" ? JSON.parse(resp.body) : resp.body;
        const services = body.bmx_services || [];
        const names = services.map((s: { id: { name: string } }) => s.id.name);
        expect(names).to.deep.equal(["TUNEIN", "LOCAL_INTERNET_RADIO"]);
      });
    });

    it("should include baseUrl in each service", () => {
      cy.request(`${BACKEND}/bmx/registry/v1/services`).then((resp) => {
        const body = typeof resp.body === "string" ? JSON.parse(resp.body) : resp.body;
        const services = body.bmx_services || [];
        services.forEach((s: { baseUrl: string }) => {
          expect(s.baseUrl).to.be.a("string");
          expect(s.baseUrl.length).to.be.greaterThan(0);
        });
      });
    });
  });

  // ─── SWUpdate (worldwide.bose.com) ────────────────────────────────────────

  describe("SWUpdate — Firmware Index", () => {
    it("should return firmware INDEX.XML with 200", () => {
      cy.request(`${BACKEND}/updates/soundtouch`).then((resp) => {
        expect(resp.status).to.eq(200);
        expect(resp.headers["content-type"]).to.include("xml");
      });
    });

    it("should contain INDEX root element", () => {
      cy.request(`${BACKEND}/updates/soundtouch`).then((resp) => {
        expect(resp.body).to.include("<INDEX");
        expect(resp.body).to.include("</INDEX>");
      });
    });

    it("should contain SoundTouch device entries", () => {
      cy.request(`${BACKEND}/updates/soundtouch`).then((resp) => {
        // Must have at least SoundTouch 10 (most common device, ID 0x0939)
        expect(resp.body).to.include('ID="0x0939"');
        expect(resp.body).to.include("<DEVICE");
      });
    });

    it("should block firmware downloads with 404", () => {
      cy.request({
        url: `${BACKEND}/ced/eup/downloads/rel/SoundTouch_10.eup`,
        failOnStatusCode: false,
      }).then((resp) => {
        expect(resp.status).to.eq(404);
      });
    });
  });

  // ─── Cross-Domain Integration ─────────────────────────────────────────────

  describe("Cross-Domain — Full Stack", () => {
    it("all three domains respond without errors", () => {
      // Marge
      cy.request(`${BACKEND}/streaming/sourceproviders`).its("status").should("eq", 200);
      // BMX
      cy.request(`${BACKEND}/bmx/registry/v1/services`).its("status").should("eq", 200);
      // SWUpdate
      cy.request(`${BACKEND}/updates/soundtouch`).its("status").should("eq", 200);
    });
  });
});
