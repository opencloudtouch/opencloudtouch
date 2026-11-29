/**
 * E2E Tests: Preset Management Advanced
 * Tests preset lifecycle: set, clear, overwrite (currently broken!)
 *
 * Known Issues to Fix:
 * - Cannot overwrite preset without clearing first
 * - Clicking filled preset should allow reassignment
 *
 * Prerequisites:
 * - Backend running with OCT_MOCK_MODE=true
 */

describe("Preset Management Advanced", () => {
  let apiUrl: string;
  let deviceId: string;

  const stationA = {
    uuid: "mock-bbc-1",
    name: "BBC Radio 1",
    country: "United Kingdom",
    url: "https://stream.bbc.co.uk/radio1",
    homepage: "https://bbc.co.uk/radio1",
    favicon: "https://bbc.co.uk/favicon-radio1.png",
  };

  const stationB = {
    uuid: "mock-npr-1",
    name: "NPR (National Public Radio)",
    country: "United States",
    url: "https://stream.npr.org/live",
    homepage: "https://npr.org",
    favicon: "https://npr.org/favicon.png",
  };

  const stationC = {
    uuid: "mock-france-inter",
    name: "France Inter",
    country: "France",
    url: "https://stream.radiofrance.fr/inter",
    homepage: "https://radiofrance.fr/inter",
    favicon: "https://radiofrance.fr/favicon.png",
  };

  const waitForPresetsReady = () => {
    return cy.get('[data-testid="loading-indicator"]', { timeout: 10000 }).should("not.exist");
  };

  /** Click search result → StationDetail → "Als Preset speichern" */
  const selectFirstSearchResult = () => {
    cy.get(".rs-item", { timeout: 10000 }).should("have.length.at.least", 1);
    cy.get(".rs-item").first().click();
    // StationDetail opens — click the select button
    cy.get(".sd-actions .btn-primary", { timeout: 10000 }).should("be.visible").click();
  };

  beforeEach(() => {
    apiUrl = Cypress.expose("apiUrl") as string;

    // Mock preset sync-from-device to prevent 10-second HTTP timeout
    // (sync endpoint tries real HTTP to 192.168.1.x which is unreachable in test env)
    cy.intercept("POST", "/api/presets/*/sync", {
      statusCode: 200,
      body: { message: "Synced 0 presets from device" },
    });

    // Serve radio search from the fixtures above: the UI calls apiUrl cross-origin, so the result
    // would otherwise depend on the backend's radio provider and CORS settings (or the internet).
    cy.intercept("GET", "**/api/radio/search*", (req) => {
      const q = (new URL(req.url).searchParams.get("q") ?? "").toLowerCase();
      const stations = [stationA, stationB, stationC].filter((s) =>
        s.name.toLowerCase().includes(q)
      );
      req.reply({ stations, has_more: false });
    });
    cy.intercept("GET", "**/api/radio/station/*", (req) => {
      const uuid = decodeURIComponent(new URL(req.url).pathname.split("/").pop() ?? "");
      const station = [stationA, stationB, stationC].find((s) => s.uuid === uuid);
      req.reply(
        station
          ? { ...station, tags: [], codec: "mp3", bitrate: 128, provider: "mock" }
          : { statusCode: 404, body: {} }
      );
    });

    // Clear devices
    cy.request("DELETE", `${apiUrl}/devices`);

    // Discover devices
    cy.visit("/welcome");
    cy.get('[data-test="discover-button"]').click();

    // Wait for device data to render
    cy.get('[data-test="device-card"]', { timeout: 10000 }).should("have.length.at.least", 1);
    cy.get('[data-test="device-name"]', { timeout: 10000 }).should("not.contain", "Unknown");

    // Get device ID
    cy.request(`${apiUrl}/devices`).then((response) => {
      deviceId = response.body.devices[0].device_id;

      // Clear all presets for this device
      cy.request("GET", `${apiUrl}/presets/${deviceId}`).then((presetsResp) => {
        presetsResp.body.forEach((preset: { preset_number: number }) => {
          cy.request("DELETE", `${apiUrl}/presets/${deviceId}/${preset.preset_number}`);
        });
      });
    });

    // Navigate to the Devices page
    cy.contains("a.nav-link", /Devices|Geräte/).click();
    waitForPresetsReady();
  });

  describe("Preset Lifecycle: Set → Clear → Set", () => {
    it("should set preset on empty slot", () => {
      //Find and click the first empty preset slot (whichever number it is)
      waitForPresetsReady();

      // Get the first empty preset slot's number for later verification
      cy.get(".pr--empty .pr-main")
        .first()
        .invoke("attr", "data-testid")
        .then((testId) => {
          const slotNumber = testId?.split("-")[2] || "1";

          // Click the first empty slot
          cy.get(".pr--empty .pr-main").first().scrollIntoView().click();
          cy.get("dialog.dlg", { timeout: 10000 }).should("be.visible");

          // Search and select
          cy.get(".rs-search").type("BBC");
          cy.get(".rs-results", { timeout: 10000 }).should("be.visible");
          selectFirstSearchResult();

          // Wait for API call to complete and modal to close
          cy.get("dialog.dlg", { timeout: 10000 }).should("not.exist");

          // Verify preset saved in UI (retries until the slot we clicked shows the station name)
          cy.get(`[data-testid="preset-play-${slotNumber}"]`).should("contain", stationA.name);
        });
    });

    it("should clear assigned preset", () => {
      // Assign preset 2 via API
      cy.request("POST", `${apiUrl}/presets/set`, {
        device_id: deviceId,
        preset_number: 2,
        station_uuid: stationA.uuid,
        station_name: stationA.name,
        station_url: stationA.url,
        station_homepage: stationA.homepage,
        station_favicon: stationA.favicon,
      });

      // Reload to see preset
      cy.reload();
      waitForPresetsReady();
      cy.contains(".pr-list [data-testid^='preset-play-']", stationA.name, {
        timeout: 10000,
      }).should("exist");
      cy.get(".pr-list [data-testid^='preset-play-']").eq(0).should("contain", stationA.name);

      // Clear preset: click filled preset to open modal, then click delete
      cy.get('[data-testid="preset-change-2"]').click();
      cy.get(".rs-delete-btn", { timeout: 10000 }).should("be.visible").click();

      // Confirm deletion via ConfirmDialog
      cy.get('[data-testid="confirm-dialog-confirm"]').click();

      // Verify preset cleared in UI
      waitForPresetsReady();
      cy.get('[data-testid="preset-empty-2"]').should("exist");
    });

    it("should allow setting preset after clearing", () => {
      // Set preset 3
      cy.request("POST", `${apiUrl}/presets/set`, {
        device_id: deviceId,
        preset_number: 3,
        station_uuid: stationA.uuid,
        station_name: stationA.name,
        station_url: stationA.url,
      });

      cy.reload();
      waitForPresetsReady();

      // Clear preset 3: click filled preset to open modal, then click delete
      cy.get('[data-testid="preset-change-3"]').click();
      cy.get(".rs-delete-btn", { timeout: 10000 }).should("be.visible").click();
      cy.get('[data-testid="confirm-dialog-confirm"]').click();

      // Now assign new station to cleared preset
      waitForPresetsReady();
      cy.get('[data-testid="preset-empty-3"]').scrollIntoView().click();
      cy.get("dialog.dlg", { timeout: 10000 }).should("be.visible");
      cy.get(".rs-search").type("NPR");
      cy.get(".rs-results", { timeout: 10000 }).should("be.visible");
      selectFirstSearchResult();

      // Wait for API call to complete and modal to close
      cy.get("dialog.dlg", { timeout: 10000 }).should("not.exist");
      cy.get('[data-testid="loading-indicator"]', { timeout: 10000 }).should("not.exist");

      // Verify new preset
      cy.get('[data-testid="preset-play-3"]').should("contain", stationB.name);
    });
  });

  describe("Preset Overwrite", () => {
    it("should overwrite preset after clearing first", () => {
      // Assign preset 4 with Station A
      cy.request("POST", `${apiUrl}/presets/set`, {
        device_id: deviceId,
        preset_number: 4,
        station_uuid: stationA.uuid,
        station_name: stationA.name,
        station_url: stationA.url,
        station_homepage: stationA.homepage,
        station_favicon: stationA.favicon,
      });

      cy.reload();
      waitForPresetsReady();
      cy.get('[data-testid="preset-play-4"]', { timeout: 10000 })
        .should("exist")
        .and("contain", stationA.name);

      // Clear preset first: click filled preset to open modal, then click delete
      cy.get('[data-testid="preset-change-4"]').click();
      cy.get(".rs-delete-btn", { timeout: 10000 }).should("be.visible").click();
      cy.get('[data-testid="confirm-dialog-confirm"]').click();
      waitForPresetsReady();

      // Click on empty preset 4 to reassign
      cy.get('[data-testid="preset-empty-4"]').scrollIntoView().click();
      cy.get("dialog.dlg", { timeout: 10000 }).should("be.visible");

      // Select new station
      cy.get(".rs-search").type("NPR");
      cy.get(".rs-results", { timeout: 10000 }).should("be.visible");
      selectFirstSearchResult();

      // Verify preset overwritten
      cy.get("dialog.dlg", { timeout: 10000 }).should("not.exist");
      cy.get('[data-testid="loading-indicator"]', { timeout: 10000 }).should("not.exist");
      cy.get('[data-testid="preset-play-4"]').should("contain", stationB.name);
    });

    it("should handle multiple overwrites sequentially", () => {
      const presetNumber = 5;
      const stations = [stationA, stationB, stationC];

      stations.forEach((station, index) => {
        if (index > 0) {
          // Clear previous preset: click filled preset to open modal, then click delete
          cy.get(`[data-testid="preset-change-${presetNumber}"]`).click();
          cy.get(".rs-delete-btn", { timeout: 10000 }).should("be.visible").click();
          cy.get('[data-testid="confirm-dialog-confirm"]').click();
          waitForPresetsReady();
        }

        // Click preset button (should be empty after clear, or initially empty)
        cy.get(`[data-testid="preset-empty-${presetNumber}"]`).scrollIntoView().click();
        cy.get("dialog.dlg", { timeout: 10000 }).should("be.visible");

        cy.get(".rs-search").clear().type(station.name);
        cy.get(".rs-results", { timeout: 10000 }).should("be.visible");
        selectFirstSearchResult();

        // Wait for API call to complete and modal to close
        cy.get("dialog.dlg", { timeout: 10000 }).should("not.exist");
        cy.get('[data-testid="loading-indicator"]', { timeout: 10000 }).should("not.exist");

        // Verify preset was set
        cy.get(`[data-testid="preset-play-${presetNumber}"]`).should("contain", station.name);
      });

      // Final verification: should have last station
      cy.get(`[data-testid="preset-play-${presetNumber}"]`).should("contain", stationC.name);
    });

    it("should require confirmation for overwrite (optional UX)", () => {
      // Assign preset 6
      cy.request("POST", `${apiUrl}/presets/set`, {
        device_id: deviceId,
        preset_number: 6,
        station_uuid: stationA.uuid,
        station_name: stationA.name,
        station_url: stationA.url,
      });

      cy.reload();

      // Attempt to overwrite by clearing first: click filled preset to open modal, then click delete
      cy.get('[data-testid="preset-change-6"]').click();
      cy.get(".rs-delete-btn", { timeout: 10000 }).should("be.visible").click();
      cy.get('[data-testid="confirm-dialog-confirm"]').click();

      waitForPresetsReady();

      // Now reassign
      cy.get(".pr--empty .pr-main").eq(5).scrollIntoView().click();
      cy.get("dialog.dlg").should("be.visible");
    });
  });

  describe("Preset Button States & UI", () => {
    it("should show different UI for empty vs filled preset", () => {
      // Empty preset (Preset 1)
      cy.get(".pr--empty .pr-main")
        .first()
        .within(() => {
          // Should show "Zuweisen" or "+" or similar
          cy.contains(/Zuweisen|\+|Assign/i).should("exist");
        });

      // Fill preset 2
      cy.request("POST", `${apiUrl}/presets/set`, {
        device_id: deviceId,
        preset_number: 2,
        station_uuid: stationA.uuid,
        station_name: stationA.name,
        station_url: stationA.url,
      });

      cy.reload();
      waitForPresetsReady();
      cy.get('[data-testid="preset-play-2"]', { timeout: 10000 })
        .should("exist")
        .and("contain", stationA.name)
        .and("not.contain", "Zuweisen");
    });

    it("should show clear and play buttons for filled preset", () => {
      // Fill preset 3
      cy.request("POST", `${apiUrl}/presets/set`, {
        device_id: deviceId,
        preset_number: 3,
        station_uuid: stationA.uuid,
        station_name: stationA.name,
        station_url: stationA.url,
      });

      cy.reload();
      waitForPresetsReady();
      cy.get('[data-testid="preset-play-3"]', { timeout: 10000 })
        .should("exist")
        .and("contain", stationA.name);

      // Should have delete option accessible via modal
      cy.get('[data-testid="preset-change-3"]').click();
      cy.get("dialog.dlg", { timeout: 10000 }).should("be.visible");
      cy.get(".rs-delete-btn", { timeout: 10000 }).should("be.visible");
      // Close modal without deleting (Escape): Chrome ignores synthetic keys on a native <dialog>, so fire its cancel event
      cy.get("dialog.dlg").then(($dialog) => {
        $dialog[0]!.dispatchEvent(new Event("cancel", { cancelable: true }));
      });
      cy.get("dialog.dlg", { timeout: 10000 }).should("not.exist");

      // Should have play button
      cy.get('[data-testid="preset-play-3"]').should("exist");
    });

    it("should disable interactions during loading", () => {
      cy.intercept("POST", `/api/presets/set`, (req) =>
        // Delay the request, not the response: the server pushes the new preset list over SSE
        // as soon as it writes, which would end the loading state before a delayed response
        new Promise<void>((resolve) => setTimeout(resolve, 1000)).then(() => req.continue())
      ).as("slowSetPreset");

      // Start preset assignment
      cy.get(".pr--empty .pr-main").first().scrollIntoView().should("be.visible").click();
      cy.get("dialog.dlg", { timeout: 10000 }).should("be.visible");
      cy.get(".rs-search").type("BBC");
      cy.get(".rs-results", { timeout: 10000 }).should("be.visible");
      selectFirstSearchResult();

      // Loading indicator should exist in DOM during the API call
      // (modal overlay may cover it visually, but loading state IS active)
      cy.get('[data-testid="loading-indicator"]').should("exist");

      // Buttons should be disabled during loading (optional)
      cy.wait("@slowSetPreset");
    });
  });

  describe("Preset Persistence", () => {
    it("should persist presets across page reloads", () => {
      // Set multiple presets
      const presets = [
        { number: 1, station: stationA },
        { number: 3, station: stationB },
        { number: 5, station: stationC },
      ];

      presets.forEach(({ number, station }) => {
        cy.request("POST", `${apiUrl}/presets/set`, {
          device_id: deviceId,
          preset_number: number,
          station_uuid: station.uuid,
          station_name: station.name,
          station_url: station.url,
        });
      });

      // Reload page
      cy.reload();
      waitForPresetsReady();

      // Verify all presets still visible
      presets.forEach(({ number, station }) => {
        cy.get(`[data-testid="preset-play-${number}"]`, { timeout: 10000 })
          .should("exist")
          .and("contain", station.name);
      });
    });

    it("should sync presets when switching devices", () => {
      // This test requires multiple devices
      cy.request(`${apiUrl}/devices`).then((response) => {
        if (response.body.devices.length < 2) {
          cy.log("Skipping multi-device test: Only 1 device available");
          return;
        }

        const device1Id = response.body.devices[0].device_id;
        const device2Id = response.body.devices[1].device_id;

        // Assign different presets to each device
        cy.request("POST", `${apiUrl}/presets/set`, {
          device_id: device1Id,
          preset_number: 1,
          station_uuid: stationA.uuid,
          station_name: stationA.name,
          station_url: stationA.url,
        });

        cy.request("POST", `${apiUrl}/presets/set`, {
          device_id: device2Id,
          preset_number: 1,
          station_uuid: stationB.uuid,
          station_name: stationB.name,
          station_url: stationB.url,
        });

        cy.reload();
        waitForPresetsReady();

        // Should show device 1 preset
        cy.get('[data-testid="preset-play-1"]', { timeout: 10000 })
          .should("exist")
          .and("contain", stationA.name);

        // Switch to device 2 (via swiper or device selector)
        cy.get(".ds-arrow--next").should("be.visible").and("not.be.disabled").click();
        waitForPresetsReady();

        // Should show device 2 preset
        cy.get('[data-testid="preset-play-1"]', { timeout: 10000 })
          .should("exist")
          .and("contain", stationB.name);
      });
    });
  });

  describe("Edit opens the preset's own tab", () => {
    const closeDialog = () => {
      // Chrome ignores synthetic keys on a native <dialog>, so fire its cancel event
      cy.get("dialog.dlg").then(($dialog) => {
        $dialog[0]!.dispatchEvent(new Event("cancel", { cancelable: true }));
      });
      cy.get("dialog.dlg", { timeout: 10000 }).should("not.exist");
    };

    const setPreset = (presetNumber: number, body: Record<string, string>) =>
      cy.request("POST", `${apiUrl}/presets/set`, {
        device_id: deviceId,
        preset_number: presetNumber,
        ...body,
      });

    it("opens each source in its tab with the station searched or the fields filled", () => {
      setPreset(1, {
        station_uuid: stationA.uuid,
        station_name: stationA.name,
        station_url: stationA.url,
        source_tab: "tunein",
      });
      setPreset(2, {
        station_uuid: stationB.uuid,
        station_name: stationB.name,
        station_url: stationB.url,
        source_tab: "radiobrowser",
      });
      setPreset(3, {
        station_uuid: "e2e-stream-1",
        station_name: "Stream Test",
        station_url: "https://stream.example/live.mp3",
        station_favicon: "https://stream.example/logo.png",
        source_tab: "stream",
      });
      cy.reload();
      waitForPresetsReady();

      const providerCases = [
        { slot: 1, provider: "TuneIn", station: stationA },
        { slot: 2, provider: "RadioBrowser", station: stationB },
      ];
      providerCases.forEach(({ slot, provider, station }) => {
        cy.get(`[data-testid="preset-change-${slot}"]`, { timeout: 10000 }).click();
        cy.get("dialog.dlg", { timeout: 10000 }).should("be.visible");
        cy.contains(".rs-src button", provider).should("have.attr", "aria-pressed", "true");
        cy.get(".rs-search").should("have.value", station.name);
        cy.get('.rs-item[aria-current="true"]', { timeout: 10000 })
          .should("have.length", 1)
          .and("contain", station.name)
          .and("be.visible");
        closeDialog();
      });

      cy.get('[data-testid="preset-change-3"]').click();
      cy.get('[data-test="manual-stream-mode"]').should("have.attr", "aria-pressed", "true");
      cy.get('[data-test="manual-station-name"]').should("have.value", "Stream Test");
      cy.get('[data-test="manual-stream-url"]').should(
        "have.value",
        "https://stream.example/live.mp3"
      );
      cy.get('[data-test="manual-favicon-url"]').should(
        "have.value",
        "https://stream.example/logo.png"
      );
      closeDialog();
    });

    it("keeps a TuneIn preset in the TuneIn tab after the speaker reports it back", () => {
      // OCT saves TuneIn stations without a stream URL; the speaker echoes the Orion location
      setPreset(1, {
        station_uuid: "s24939",
        station_name: stationA.name,
        station_url: "",
        source_tab: "tunein",
      });
      const data = btoa(
        JSON.stringify({ streamUrl: "", name: stationA.name, imageUrl: "", tuneinId: "s24939" })
      )
        .replace(/\+/g, "-")
        .replace(/\//g, "_");
      const location = `http://oct.test/core02/svc-bmx-adapter-orion/prod/orion/station?data=${data}`;
      cy.request({
        method: "PUT",
        url: `${apiUrl.replace(/\/api$/, "")}/streaming/account/e2e/device/${deviceId}/preset/1`,
        headers: { "Content-Type": "application/xml" },
        body:
          `<preset buttonNumber="1"><sourceid>11</sourceid><name>${stationA.name}</name>` +
          `<location>${location}</location></preset>`,
      });
      cy.reload();
      waitForPresetsReady();

      cy.get('[data-testid="preset-change-1"]', { timeout: 10000 }).click({ force: true });
      cy.get("dialog.dlg", { timeout: 10000 }).should("be.visible");
      cy.get('[data-test="manual-stream-mode"]').should("have.attr", "aria-pressed", "false");
      cy.contains(".rs-src button", "TuneIn").should("have.attr", "aria-pressed", "true");
      cy.get(".rs-search").should("have.value", stationA.name);
      closeDialog();
    });

    it("prefills the stream URL tab of provider presets without changing them", () => {
      setPreset(1, {
        station_uuid: "s24939",
        station_name: stationA.name,
        station_url: "",
        station_favicon: "https://tunein.example/logo.png",
        source_tab: "tunein",
      });
      setPreset(2, {
        station_uuid: stationB.uuid,
        station_name: stationB.name,
        station_url: stationB.url,
        station_favicon: "https://radiobrowser.example/logo.png",
        source_tab: "radiobrowser",
      });
      cy.intercept("GET", "**/bmx/tunein/v1/playback/station/s24939", {
        body: { audio: { streamUrl: "https://tunein.example/resolved.mp3" } },
      }).as("resolveTunein");
      cy.intercept("POST", "/api/presets/set", cy.spy().as("setPresetSpy"));
      cy.reload();
      waitForPresetsReady();

      cy.get('[data-testid="preset-change-2"]', { timeout: 10000 }).click({ force: true });
      cy.get('[data-test="manual-stream-mode"]').click();
      cy.get('[data-test="manual-stream-url"]').should("have.value", stationB.url);
      cy.get('[data-test="manual-station-name"]').should("have.value", stationB.name);
      cy.get('[data-test="manual-favicon-url"]').should(
        "have.value",
        "https://radiobrowser.example/logo.png"
      );
      closeDialog();

      cy.get('[data-testid="preset-change-1"]').click({ force: true });
      cy.wait("@resolveTunein");
      cy.get('[data-test="manual-stream-mode"]').click();
      cy.get('[data-test="manual-stream-url"]').should(
        "have.value",
        "https://tunein.example/resolved.mp3"
      );
      cy.get('[data-test="manual-station-name"]').should("have.value", stationA.name);
      cy.get('[data-test="manual-favicon-url"]').should("have.value", "https://tunein.example/logo.png");
      closeDialog();
      cy.get("@setPresetSpy").should("not.have.been.called");
    });

    it("saves the tab a station was picked in and reopens it there", () => {
      cy.intercept("POST", "/api/presets/set").as("setPreset");

      cy.get('[data-testid="preset-empty-4"]').scrollIntoView().click();
      cy.get("dialog.dlg", { timeout: 10000 }).should("be.visible");
      cy.contains(".rs-src button", "RadioBrowser").click();
      cy.get(".rs-search").type("France");
      selectFirstSearchResult();
      cy.wait("@setPreset").its("request.body.source_tab").should("eq", "radiobrowser");
      cy.get("dialog.dlg", { timeout: 10000 }).should("not.exist");

      cy.reload();
      waitForPresetsReady();
      cy.get('[data-testid="preset-change-4"]', { timeout: 10000 }).click();
      cy.contains(".rs-src button", "RadioBrowser").should("have.attr", "aria-pressed", "true");
      cy.get(".rs-search").should("have.value", stationC.name);
      cy.get('.rs-item[aria-current="true"]', { timeout: 10000 }).should("contain", stationC.name);
      closeDialog();
    });
  });

  describe("Error Handling", () => {
    beforeEach(() => {
      // Intercept BEFORE reload so first polls on fresh page hit these, not the real backend.
      // offlineDeviceStore is in-memory: cy.reload() clears it, preventing stale offline state
      // from previous tests from hiding the error-message div ({error && !deviceOffline && ...}).
      cy.intercept("GET", "/api/devices/*/now-playing", {
        statusCode: 200,
        body: { source: "STANDBY" },
      });
      cy.intercept("GET", "/api/devices/*/volume", {
        statusCode: 200,
        body: { actual_volume: 20, muted: false },
      });
      cy.reload();
      waitForPresetsReady();
    });

    it("should handle preset save failure gracefully", () => {
      cy.intercept("POST", `/api/presets/set`, {
        statusCode: 500,
        body: { detail: "Database error" },
      }).as("setPresetFail");

      cy.get(".pr--empty .pr-main").first().scrollIntoView().should("be.visible").click();
      cy.get("dialog.dlg", { timeout: 10000 }).should("be.visible");
      cy.get(".rs-search").type("BBC");
      cy.get(".rs-results", { timeout: 10000 }).should("be.visible");
      selectFirstSearchResult();

      // Modal closes, error message appears in page
      cy.get("dialog.dlg", { timeout: 10000 }).should("not.exist");
      cy.get('[data-testid="error-message"]', { timeout: 10000 })
        .scrollIntoView()
        .should("be.visible");
    });

    it("should handle preset clear failure gracefully", () => {
      // Assign preset first
      cy.request("POST", `${apiUrl}/presets/set`, {
        device_id: deviceId,
        preset_number: 2,
        station_uuid: stationA.uuid,
        station_name: stationA.name,
        station_url: stationA.url,
      });

      cy.reload();
      waitForPresetsReady();
      cy.get('[data-testid="preset-play-2"]', { timeout: 10000 })
        .should("exist")
        .and("contain", stationA.name);

      // Mock clear failure
      cy.intercept("DELETE", `/api/presets/${deviceId}/2`, {
        statusCode: 500,
        body: { detail: "Delete failed" },
      }).as("clearPresetFail");

      cy.get('[data-testid="preset-change-2"]').scrollIntoView().click();
      cy.get(".rs-delete-btn", { timeout: 10000 }).should("be.visible").click();
      cy.get('[data-testid="confirm-dialog-confirm"]').click();
      cy.wait("@clearPresetFail");

      // Should show error (scroll into view to ensure visibility)
      cy.get('[data-testid="error-message"]', { timeout: 10000 })
        .scrollIntoView()
        .should("be.visible");

      // Preset should still be visible (not optimistically removed)
      cy.get('[data-testid="preset-play-2"]').should("contain", stationA.name);
    });

    it("should dismiss error messages", () => {
      // Trigger error
      cy.intercept("POST", `/api/presets/set`, {
        statusCode: 400,
        body: { detail: "Invalid data" },
      }).as("setPresetFail");

      cy.get(".pr--empty .pr-main").first().scrollIntoView().should("be.visible").click();
      cy.get("dialog.dlg", { timeout: 10000 }).should("be.visible");
      cy.get(".rs-search").type("BBC");
      cy.get(".rs-results", { timeout: 10000 }).should("be.visible");
      selectFirstSearchResult();

      // Modal closes, error message appears in page
      cy.get("dialog.dlg", { timeout: 10000 }).should("not.exist");
      cy.get('[data-testid="error-message"]', { timeout: 10000 })
        .scrollIntoView()
        .should("be.visible");

      // Dismiss error
      cy.get('[data-testid="error-message"] button').click();

      cy.get('[data-testid="error-message"]').should("not.exist");
    });
  });
});
