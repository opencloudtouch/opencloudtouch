/**
 * E2E: media server list in the DLNA tab of the preset dialog (mock mode).
 * Prerequisites: backend with OCT_MOCK_MODE=true and its three in-process mock media servers
 * (Mock Media Server, Mock Slow Search Server, Mock Title Search Server, each on its own host).
 * States mock mode cannot produce (undiscovered, failing, empty, shared host, migration failure)
 * come from rewriting or stubbing `GET /api/dlna/native`.
 */
describe("DLNA media server list", () => {
  const apiUrl = Cypress.expose("apiUrl");
  const MOCK = "Mock Media Server";
  const TITLE = "Mock Title Search Server";
  type Server = { name: string; state: string; discovered: boolean; host: string | null };
  type List = { servers: Server[]; migration_failed: boolean; migration_reason: string | null };

  beforeEach(() => {
    // Selectors use English labels; the browser locale must not decide the UI language.
    cy.on("window:before:load", (win) => win.localStorage.setItem("oct-lang", "en"));
    cy.window().then((win) => win.sessionStorage.clear());
    cy.request("DELETE", `${apiUrl}/devices`);
    cy.visit("/welcome");
    cy.get('[data-test="discover-button"]').click();
    cy.waitForDevices();
    // Presets other specs left on the speaker would block removing a server (slots affected).
    cy.request(`${apiUrl}/devices`).then((response) => {
      const deviceId = response.body.devices[0].device_id;
      cy.request("GET", `${apiUrl}/presets/${deviceId}`).then((presets) => {
        presets.body.forEach((p: { preset_number: number }) =>
          cy.request("DELETE", `${apiUrl}/presets/${deviceId}/${p.preset_number}`)
        );
      });
    });
  });

  const openDialog = (slot: number) => {
    cy.visit("/");
    cy.get(`[data-testid="preset-empty-${slot}"]`, { timeout: 15000 }).click();
    cy.chooseSource("dlna-mode");
  };

  /** Registers the Mock Media Server on the speaker so the quick list (discover=false) has it. */
  const setUpMockServer = () => {
    openDialog(1);
    cy.get(".dsl-row", { timeout: 15000 }).should("exist");
    cy.get("body").then(($body) => {
      if ($body.find(`button[aria-label="Set up ${MOCK}"]`).length) {
        // a server that got ready opens by itself
        cy.get(`button[aria-label="Set up ${MOCK}"]`).click();
        cy.get(".dlb-list", { timeout: 15000 }).should("exist");
      } else {
        cy.get(`button[aria-label="Open ${MOCK}"]`, { timeout: 15000 }).should("exist");
      }
    });
  };

  const isQuick = (url: string) => new URL(url).searchParams.get("discover") === "false";
  const row = (name: string) => cy.contains(".dsl-row", name, { timeout: 15000 });

  /** Rewrites every real server list answer; `full` adds options for the discover=true call. */
  const rewriteLists = (edit: (list: List) => void, full: { delay?: number } = {}) =>
    cy.intercept("GET", "**/api/dlna/native*", (request) => {
      request.continue((response) => {
        edit(response.body);
        if (!isQuick(request.url) && full.delay) response.setDelay(full.delay);
      });
    });

  it("keeps a listed server usable while the full search still runs", () => {
    setUpMockServer();
    rewriteLists(() => undefined, { delay: 5000 });
    openDialog(2);
    cy.contains(".dsl-loading output", "Searching for more media servers").should("be.visible");
    cy.get(`button[aria-label="Open ${MOCK}"]`).should("be.enabled");
    // The card carries a state tag with an icon next to the word.
    row(MOCK).find(".dsl-state.ui-badge svg").should("exist");
    cy.get(".dsl-loading", { timeout: 15000 }).should("not.exist");
    cy.get(`button[aria-label="Open ${MOCK}"]`).click();
    cy.get(".dlb-list", { timeout: 15000 }).should("exist");
  });

  it("offers remove for an undiscovered server only after the full search ended", () => {
    setUpMockServer();
    rewriteLists(
      (list) =>
        list.servers.forEach((s) => {
          if (s.name === MOCK) s.discovered = false;
        }),
      { delay: 6000 }
    );
    openDialog(2);
    row(MOCK).should("have.attr", "data-state", "searching").and("contain.text", "Searching …");
    row(MOCK).find("button").should("not.exist");
    row(MOCK).find(`button[aria-label="Remove ${MOCK}"]`, { timeout: 15000 }).should("exist");
    row(MOCK).find(`button[aria-label="Open ${MOCK}"]`).should("not.exist");
  });

  it("shows a household server not yet on this speaker and sets it up here", () => {
    setUpMockServer();
    let setUpHere = false;
    // Mock speakers have no shared account: rewrite the state another speaker's setup leaves.
    rewriteLists((list) =>
      list.servers.forEach((s) => {
        if (s.name === MOCK && !setUpHere) s.state = "pending";
      })
    );
    cy.intercept("PUT", "**/api/dlna/native/*/servers/*", (request) => {
      setUpHere = true;
      request.continue();
    }).as("setUp");
    openDialog(2);
    row(MOCK)
      .should("have.attr", "data-state", "pending")
      .and("contain.text", "Becomes available once this speaker is reachable again");
    row(MOCK).find(`button[aria-label="Remove ${MOCK}"]`).should("not.exist");
    row(MOCK).find(`button[aria-label="Set up ${MOCK}"]`).click();
    cy.wait("@setUp");
    // the ready server opens by itself; back in the list it is ready
    cy.get('button[aria-label="All media servers"]', { timeout: 15000 }).click();
    row(MOCK).should("have.attr", "data-state", "ready");
    cy.get(`button[aria-label="Open ${MOCK}"]`, { timeout: 15000 }).should("exist");
  });

  it("removes a ready server for the household and leaves the presets alone", () => {
    setUpMockServer();
    let presetWrites = 0;
    cy.intercept("**/api/presets/**", (request) => {
      // The page's sync only reads the speaker's presets; it writes none.
      if (request.method !== "GET" && !request.url.endsWith("/sync")) presetWrites += 1;
    });
    cy.intercept("DELETE", "**/api/dlna/native/*/servers/*").as("remove");
    openDialog(2);
    row(MOCK).should("have.attr", "data-state", "ready");
    row(MOCK).find(`button[aria-label="Remove ${MOCK}"]`).click();
    cy.get("#confirm-dialog-message").should(
      "contain.text",
      "removed from all speakers of this household"
    );
    cy.get('[data-testid="confirm-dialog-confirm"]').click();
    cy.wait("@remove").its("response.statusCode").should("eq", 204);
    row(MOCK).should("have.attr", "data-state", "not_enabled").and("contain.text", "Not set up");
    row(MOCK).find(`button[aria-label="Set up ${MOCK}"]`).should("exist");
    cy.then(() => expect(presetWrites).to.eq(0));
  });

  it("keeps the quick list with a retry row when the full search fails", () => {
    setUpMockServer();
    let fail = true;
    cy.intercept("GET", "**/api/dlna/native*", (request) => {
      if (fail && !isQuick(request.url)) request.reply({ statusCode: 500, body: {} });
    });
    openDialog(2);
    cy.contains(".dsl-loading", "The search for more media servers failed.", {
      timeout: 15000,
    }).should("be.visible");
    cy.get(`button[aria-label="Open ${MOCK}"]`).should("exist");
    cy.then(() => (fail = false));
    cy.contains(".dsl-loading button", "Retry").click();
    // Only the full search knows the servers that are not set up yet.
    row("Mock Slow Search Server").should("exist");
    cy.contains("The search for more media servers failed.").should("not.exist");
  });

  it("shows the error box when the first load fails and recovers on retry", () => {
    let fail = true;
    cy.intercept("GET", "**/api/dlna/native*", (request) => {
      if (fail) request.reply({ statusCode: 500, body: {} });
    });
    openDialog(1);
    cy.contains('[role="alert"]', "Media servers could not be loaded", { timeout: 15000 }).should(
      "be.visible"
    );
    cy.get(".dsl-row").should("not.exist");
    cy.then(() => (fail = false));
    cy.contains('[role="alert"] button', "Retry").click();
    row(MOCK).should("exist");
  });

  it("warns when two servers share one host", () => {
    openDialog(1);
    row(MOCK).should("exist");
    cy.contains("Two servers on one IP address").should("not.exist");
    rewriteLists((list) => list.servers.forEach((s) => (s.host = "192.0.2.10")));
    openDialog(1);
    cy.contains(".wz-status--warning", "Two servers on one IP address", { timeout: 15000 }).should(
      "contain.text",
      "Prefer one server per IP."
    );
  });

  it("offers a rescan on an empty list that sends a new search", () => {
    let fullCalls = 0;
    cy.intercept("GET", "**/api/dlna/native*", (request) => {
      if (!isQuick(request.url)) fullCalls += 1;
      request.reply({ servers: [], migration_failed: false, migration_reason: null });
    });
    openDialog(1);
    cy.contains(".dsl-empty", "No media servers found", { timeout: 15000 }).should("be.visible");
    cy.then(() => {
      const before = fullCalls;
      cy.contains(".dsl-empty button", "Rescan").click();
      cy.wrap(null).should(() => expect(fullCalls).to.be.greaterThan(before));
    });
  });

  it("shows set-up progress, a generic failure and the missing account message", () => {
    rewriteLists((list) =>
      list.servers.forEach((s) => {
        if (s.name === TITLE) Object.assign(s, { state: "not_enabled", discovered: true });
      })
    );
    let puts = 0;
    cy.intercept("PUT", "**/api/dlna/native/*/servers/*", (request) => {
      puts += 1;
      if (puts === 1) {
        request.reply({ statusCode: 500, body: { detail: "boom" }, delay: 1500 });
      } else {
        request.reply({
          statusCode: 409,
          body: { status: 409, detail: "No account", code: "dlna_speaker_no_account" },
        });
      }
    });
    openDialog(1);
    const setUp = `button[aria-label="Set up ${TITLE}"]`;
    cy.get(setUp, { timeout: 15000 }).click();
    cy.contains(".dsl-acts button", "Setting up …")
      .should("have.attr", "aria-busy", "true")
      .and("have.attr", "aria-disabled", "true");
    cy.contains('[role="alert"]', `${TITLE} could not be set up. Try again.`, {
      timeout: 15000,
    }).should("be.visible");
    cy.get(setUp)
      .should("be.enabled")
      .and("not.have.attr", "aria-disabled", "true")
      .and("not.have.attr", "aria-busy", "true")
      .click();
    cy.contains('[role="alert"]', "the speaker has no OpenCloudTouch account yet").should(
      "be.visible"
    );
  });

  it("says what to do after a failed migration, without the raw reason, and blocks set-up", () => {
    rewriteLists((list) => {
      list.migration_failed = true;
      list.migration_reason = "speaker rejected the source list";
      list.servers.forEach((s) => {
        if (s.name === TITLE) s.state = "not_enabled";
      });
    });
    openDialog(1);
    cy.contains('[role="alert"]', "Media servers cannot be set up on this speaker", {
      timeout: 15000,
    })
      .should("contain.text", "Unplug it for a moment")
      .and("not.contain.text", "speaker rejected the source list");
    cy.get(`button[aria-label="Set up ${TITLE}"]`).should("be.disabled");
  });
});
