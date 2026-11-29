/**
 * E2E: DLNA tab in the preset dialog (mock mode).
 * Prerequisites: backend with OCT_MOCK_MODE=true. Its in-process "Mock Media Server" reaches READY
 * once set up and serves Albums > Album One/Two, Many Tracks (2 hi-res FLAC + Song 001..120),
 * Photos (image first) and Single Track. Two more mock servers share that library: the search of
 * "Mock Slow Search Server" times out on every field, that of "Mock Title Search Server" on every
 * field but the title, so their one-time search probe fails or passes only the title.
 */
describe("DLNA in the preset dialog", () => {
  const apiUrl = Cypress.expose("apiUrl");
  const SERVER_ID = "4d696e69-0000-0000-0000-00000000c0de";
  const SLOW_SERVER_ID = "4d696e69-0000-0000-0000-00000000c0df";
  let deviceId: string;

  beforeEach(() => {
    // Selectors use English labels; the browser locale must not decide the UI language.
    cy.on("window:before:load", (win) => win.localStorage.setItem("oct-lang", "en"));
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

  const openDialog = (slot: number) => {
    cy.visit("/");
    cy.get(`[data-testid="preset-empty-${slot}"]`, { timeout: 15000 }).click();
    cy.get('[data-test="dlna-mode"]').click();
  };

  /** Sets a mock server up when needed (state lives in the backend process) and opens it. */
  const openServer = (name = "Mock Media Server") => {
    cy.get(".dsl-row", { timeout: 15000 }).should("exist");
    cy.get("body").then(($body) => {
      if ($body.find(`button[aria-label="Set up ${name}"]`).length) {
        cy.get(`button[aria-label="Set up ${name}"]`).click();
      }
    });
    cy.get(`button[aria-label="Open ${name}"]`, { timeout: 15000 }).click();
    cy.get(".dlb-list").should("exist");
  };

  const openFolder = (title: string) => cy.get(`button[aria-label="Open folder ${title}"]`).click();
  const select = (title: string) => cy.get(`button[aria-label="Select ${title}"]`).click();

  const saveAlbumOneToSlot3 = () => {
    openDialog(3);
    openServer();
    openFolder("Albums");
    select("Album One");
    cy.get('[data-testid="preset-play-3"]', { timeout: 15000 }).should("exist");
  };

  it("sets up the mock server, which reaches READY", () => {
    openDialog(1);
    openServer();
    cy.request(`${apiUrl}/dlna/native?device_id=${deviceId}`)
      .its("body.servers")
      .then((servers: Array<{ server_id: string; state: string }>) => {
        expect(servers.find((s) => s.server_id === SERVER_ID)?.state).to.eq("ready");
      });
  });

  it("lists a set-up server at once while the full search still runs", () => {
    openDialog(1);
    openServer();
    // The full search takes seconds on a real network (SSDP); the quick list answers at once.
    cy.intercept("GET", "**/api/dlna/native*", (request) => {
      if (request.query.discover !== "false") request.continue((r) => r.setDelay(6000));
    });
    cy.intercept("GET", "**/api/dlna/servers", (request) =>
      request.continue((r) => r.setDelay(6000))
    );
    openDialog(2);
    cy.get('button[aria-label="Open Mock Media Server"]', { timeout: 2000 }).should("exist");
  });

  it("saves an album folder to slot 3 and shows the DLNA badge", () => {
    saveAlbumOneToSlot3();
    cy.get('[data-testid="preset-3"]').should("contain.text", "Album One");
    cy.get('[data-testid="preset-3"] .pb-dlna').should("contain.text", "DLNA");
  });

  it("opens the album view from the dialog head", () => {
    openDialog(1);
    openServer();
    cy.contains("button", "Open album view").click();
    cy.get('.dlb-crumbs [aria-current="location"]', { timeout: 15000 }).should(
      "contain.text",
      "Albums"
    );
    cy.get('button[aria-label="Select Album One"]').should("exist");
  });

  it("shows an error when the album view lookup fails and keeps the button usable", () => {
    cy.intercept("GET", "**/api/dlna/servers/*/album-root", {
      statusCode: 504,
      body: { status: 504, detail: "Media server timed out", code: "dlna_server_timeout" },
    });
    openDialog(1);
    openServer();
    cy.contains("button", "Open album view").click();
    cy.get('[role="alert"]').should("contain.text", "The server did not answer. Try again.");
    cy.contains("button", "Open album view").should("not.be.disabled");
  });

  it("warns before saving a folder whose first item is an image", () => {
    openDialog(2);
    openServer();
    select("Photos");
    cy.get('.dlp [role="alert"]').should("contain.text", "Save anyway");
    cy.contains("button", "Save anyway").click();
    cy.get('[data-testid="preset-play-2"]', { timeout: 15000 }).should("exist");
  });

  it("opens the edit dialog at the parent folder and deletes the preset", () => {
    saveAlbumOneToSlot3();
    cy.get('[data-testid="preset-change-3"]').click();
    cy.get('.dlb-crumbs [aria-current="location"]', { timeout: 15000 }).should(
      "contain.text",
      "Albums"
    );
    cy.get('button[aria-label="Select Album One"]').should("exist");

    cy.get('button[aria-label="Delete preset"]').click();
    cy.get('[data-testid="confirm-dialog-confirm"]').click();
    cy.get('[data-testid="preset-empty-3"]', { timeout: 15000 }).should("exist");
  });

  it("lists the affected slots before removing a server and removes it anyway", () => {
    saveAlbumOneToSlot3();
    // Show the registered server as not found, the only case with a remove button (decision 32).
    cy.intercept("GET", "**/api/dlna/native*", (request) => {
      request.continue((response) => {
        response.body.servers = response.body.servers.map((s: object) => ({
          ...s,
          discovered: false,
        }));
      });
    });
    cy.intercept("DELETE", "**/api/dlna/native/*/servers/*?force=true").as("forceRemove");

    cy.get('[data-testid="preset-change-3"]').click();
    cy.get('button[aria-label="All media servers"]', { timeout: 15000 }).click();
    cy.get('button[aria-label="Remove Mock Media Server"]', { timeout: 15000 }).click();
    cy.get('[data-testid="confirm-dialog-confirm"]').click();
    cy.contains("Presets on slots 3 still play from this server").should("be.visible");
    cy.get('[data-testid="confirm-dialog-confirm"]').should("have.text", "Remove anyway").click();
    cy.wait("@forceRemove").its("response.statusCode").should("eq", 204);
    cy.get('[data-testid="confirm-dialog-confirm"]').should("not.exist");
    // Presets stay saved (decision 29).
    cy.get('[data-testid="preset-3"]').should("contain.text", "Album One");
  });

  it("searches the whole library and saves a result with its own folder as parent", () => {
    cy.intercept("POST", "**/api/presets/dlna").as("save");
    openDialog(5);
    openServer();
    openFolder("Albums");
    cy.contains("button", "Whole library").click();
    cy.get('input[aria-label="Search the library"]').type("track 2");
    select("Album Two Track 2");
    cy.wait("@save").its("request.body.parent_id").should("eq", "album-2");
    cy.get('[data-testid="preset-play-5"]', { timeout: 15000 }).should("exist");
  });

  it("lists a file the server keeps in several folders once in the library search", () => {
    openDialog(5);
    openServer();
    openFolder("Albums");
    cy.contains("button", "Whole library").click();
    cy.get('input[aria-label="Search the library"]').type("two track 2");
    // The mock lists "Album Two Track 2" a second time under Photos, with its own id and URL.
    cy.get('button[aria-label="Select Album Two Track 2"]').should("have.length", 1);
  });

  it("lists a reference item (refID) once in the library search", () => {
    openDialog(5);
    openServer();
    openFolder("Albums");
    cy.contains("button", "Whole library").click();
    cy.get('input[aria-label="Search the library"]').type("one track 1");
    // The mock keeps a UPnP reference item to "Album One Track 1" under Photos.
    cy.get('button[aria-label="Select Album One Track 1"]').should("have.length", 1);
  });

  it("keeps same-named tracks without duration or size apart in the library search", () => {
    openDialog(5);
    openServer();
    openFolder("Albums");
    cy.contains("button", "Whole library").click();
    cy.get('input[aria-label="Search the library"]').type("twin song");
    cy.get('button[aria-label="Select Twin Song"]').should("have.length", 2);
  });

  it("falls back to filtering the open folder on a server without search", () => {
    cy.intercept("GET", "**/api/dlna/servers/*/search*", {
      statusCode: 409,
      body: {
        status: 409,
        detail: "Media server cannot search by title",
        code: "dlna_search_unsupported",
      },
    });
    openDialog(6);
    openServer();
    cy.contains("button", "Whole library").click();
    cy.get(".dlb-filter input").type("single");
    cy.contains("This server cannot search its library").should("be.visible");
    cy.get('input[aria-label="Filter this folder"]').should("exist");
    cy.get('button[aria-label="Select Single Track"]').should("exist");
    cy.get('button[aria-label="Open folder Albums"]').should("not.exist");
  });

  describe("library search", () => {
    const SEARCH = 'input[aria-label="Search the library"]';
    const SEARCH_URL = "**/api/dlna/servers/*/search*";
    const searchLibrary = (slot: number) => {
      openDialog(slot);
      openServer();
      cy.contains("button", "Whole library").click();
    };

    it("filters the open folder by default without asking the server", () => {
      cy.intercept("GET", SEARCH_URL).as("search");
      openDialog(5);
      openServer();
      cy.contains("button", "This folder").should("have.attr", "aria-pressed", "true");
      cy.get('input[aria-label="Filter this folder"]').type("single");
      cy.get('button[aria-label="Select Single Track"]').should("exist");
      cy.get('button[aria-label="Open folder Albums"]').should("not.exist");
      cy.wait(1000); // longer than the search debounce
      cy.get("@search.all").should("have.length", 0);
    });

    it("searches only from two characters, once after typing stops", () => {
      cy.intercept("GET", SEARCH_URL).as("search");
      searchLibrary(5);
      cy.get(SEARCH).type("s");
      cy.contains("Enter at least 2 characters.").should("be.visible");
      cy.wait(1000);
      cy.get("@search.all").should("have.length", 0);
      cy.get(SEARCH).type("ong 00");
      cy.wait("@search").its("request.query.q").should("eq", "song 00");
      cy.wait(1000);
      cy.get("@search.all").should("have.length", 1);
    });

    it("lists more than one browse page of hits with their artist", () => {
      searchLibrary(5);
      cy.get(SEARCH).type("song");
      // 120 distinct hits: more than a page of 50, all within the 200 asked per field.
      cy.get('button[aria-label^="Select Song "]', { timeout: 15000 }).should("have.length", 120);
      cy.contains(".dlb-row", "Song 001").should("contain.text", "Mock Artist");
      cy.contains("More hits available").should("not.exist");
      cy.contains("Not every field answered in time.").should("not.exist");
    });

    it("shows the refine and partial notes the server reports", () => {
      cy.intercept("GET", SEARCH_URL, (request) =>
        request.continue((response) => {
          response.body.more_hits = true;
          response.body.partial = true;
        })
      );
      searchLibrary(5);
      cy.get(SEARCH).type("song");
      cy.contains("More hits available – refine your search.").should("be.visible");
      cy.contains("Not every field answered in time.").should("be.visible");
    });

    it("announces the search, retries a failed one and shows no results", () => {
      let fail = true;
      cy.intercept("GET", SEARCH_URL, (request) => {
        if (fail) {
          fail = false;
          request.reply({ statusCode: 500, body: { status: 500, detail: "Internal error" } });
        } else {
          request.continue((response) => response.setDelay(1500));
        }
      }).as("search");
      searchLibrary(5);
      cy.get(SEARCH).type("zzzz");
      cy.get('[role="alert"]', { timeout: 15000 })
        .should("contain.text", "The search failed.")
        .contains("button", "Retry")
        .click();
      cy.contains('[role="status"]', "Searching").should("be.visible");
      cy.contains('[role="status"]', "No results.", { timeout: 15000 }).should("be.visible");
      cy.get("@search.all").should("have.length", 2);
    });

    // Search probe (B2a): these go through the real backend and its mock servers, no stubbed search.
    it("searches the library of a server whose search probe passed", () => {
      searchLibrary(5);
      cy.get(SEARCH).type("single");
      cy.get('button[aria-label="Select Single Track"]', { timeout: 15000 }).should("exist");
      cy.contains("Not every field answered in time.").should("not.exist");
    });

    it("offers only the folder filter for a server whose title probe fails", () => {
      cy.intercept("GET", SEARCH_URL).as("search");
      // The probe runs when the server is set up or on its first search: make sure it has run.
      cy.request({
        url: `${apiUrl}/dlna/servers/${SLOW_SERVER_ID}/search?q=single`,
        failOnStatusCode: false,
      })
        .its("status")
        .should("eq", 409);
      openDialog(6);
      openServer("Mock Slow Search Server");
      // Known from the stored probe: the library scope is never offered, not even before typing.
      cy.contains("This server cannot search its library").should("be.visible");
      cy.contains("button", "Whole library").should("not.exist");
      cy.get('input[aria-label="Filter this folder"]').type("single");
      cy.get('button[aria-label="Select Single Track"]').should("exist");
      cy.get("@search.all").should("have.length", 0);
      // The open folder still loads page by page: Song 120 is on its third page.
      cy.get('input[aria-label="Filter this folder"]').clear();
      openFolder("Many Tracks");
      cy.get('input[aria-label="Filter this folder"]').type("song 120");
      cy.get('button[aria-label="Select Song 120"]', { timeout: 15000 }).should("exist");
    });

    it("edits a preset of a server whose title probe failed with the folder filter only", () => {
      cy.request({
        url: `${apiUrl}/dlna/servers/${SLOW_SERVER_ID}/search?q=single`,
        failOnStatusCode: false,
      })
        .its("status")
        .should("eq", 409);
      openDialog(6);
      openServer("Mock Slow Search Server");
      select("Single Track");
      cy.get('[data-testid="preset-play-6"]', { timeout: 15000 }).should("exist");

      // A fresh page knows nothing from this session: the edit opens the browser directly.
      cy.window().then((win) => win.sessionStorage.clear());
      cy.visit("/");
      cy.get('[data-testid="preset-change-6"]', { timeout: 15000 }).click();
      cy.get('button[aria-label="Select Single Track"]', { timeout: 15000 }).should("exist");
      cy.contains("This server cannot search its library").should("be.visible");
      cy.contains("button", "Whole library").should("not.exist");
      cy.get('input[aria-label="Filter this folder"]').should("exist");
    });

    it("searches the titles of a server whose probe passed only the title", () => {
      openDialog(5);
      openServer("Mock Title Search Server");
      cy.contains("button", "Whole library").click();
      cy.get(SEARCH).type("single");
      cy.get('button[aria-label="Select Single Track"]', { timeout: 15000 }).should("exist");
      cy.contains("Not every field answered in time.").should("not.exist");
      cy.contains("This server cannot search its library").should("not.exist");
    });

    it("falls back to the folder filter for the session after a search timeout", () => {
      cy.intercept("GET", SEARCH_URL, {
        statusCode: 504,
        body: { status: 504, detail: "Media server timed out", code: "dlna_server_timeout" },
      }).as("search");
      searchLibrary(6);
      cy.get(SEARCH).type("single");
      cy.wait("@search");
      cy.contains("This server cannot search its library").should("be.visible");
      cy.get('button[aria-label="Select Single Track"]').should("exist");
      cy.get('button[aria-label="Open folder Albums"]').should("not.exist");

      // Reopen without a page reload: the verdict is kept for this server.
      cy.get(".dlg-close").filter(":visible").first().click();
      cy.get('[data-testid="preset-empty-6"]').click();
      cy.get('[data-test="dlna-mode"]').click();
      openServer();
      cy.contains("This server cannot search its library").should("be.visible");
      cy.contains("button", "Whole library").should("not.exist");
      cy.get('input[aria-label="Filter this folder"]').type("single");
      cy.get('button[aria-label="Select Single Track"]').should("exist");
      cy.get("@search.all").should("have.length", 1);
    });
  });

  it("shows a source_error from the SSE stream and hides it on dismiss", () => {
    // The stream reconnects every 500 ms; the event is sent once, after the page has subscribed.
    let send = false;
    cy.intercept("GET", "**/api/events/device-stream*", (request) => {
      const event = send
        ? `event: source_error
data: {"device_id":"${deviceId}","code":1608}

`
        : "";
      send = false;
      request.reply({
        headers: { "Content-Type": "text/event-stream" },
        body: `retry: 500
${event}`,
      });
    });
    cy.visit("/");
    cy.get('[data-testid="preset-1"]', { timeout: 15000 }).then(() => {
      send = true;
    });
    cy.get('[data-testid="source-error"]', { timeout: 15000 })
      .should("be.visible")
      .and("contain.text", "Media server not found");
    cy.get('[data-testid="source-error"] .ui-alert-close').click();
    cy.get('[data-testid="source-error"]').should("not.exist");
  });

  it("shows a preset list pushed by the SSE presets event without a reload", () => {
    const preset = {
      id: 2,
      device_id: deviceId,
      preset_number: 2,
      station_uuid: "pushed-2",
      station_name: "Pushed Station",
      station_url: "http://stream.example/pushed",
      source: "TUNEIN",
      dlna: false,
      created_at: "2026-01-01T00:00:00",
      updated_at: "2026-01-01T00:00:00",
    };
    let send = false;
    cy.intercept("GET", "**/api/events/device-stream*", (request) => {
      const event = send
        ? `event: presets
data: ${JSON.stringify({ device_id: deviceId, presets: [preset] })}

`
        : "";
      send = false;
      request.reply({
        headers: { "Content-Type": "text/event-stream" },
        body: `retry: 500
${event}`,
      });
    });
    cy.visit("/");
    cy.get('[data-testid="preset-1"]', { timeout: 15000 }).then(() => {
      send = true;
    });
    cy.get('[data-testid="preset-2"]', { timeout: 15000 }).should("contain.text", "Pushed Station");
  });

  it("reaches every DLNA dialog control by focus and completes the flow", () => {
    // Cypress cannot synthesize the native Enter-to-click default action, so each control must be a
    // focusable native button that is then activated.
    const focusAndActivate = (selector: string) => {
      cy.get(selector, { timeout: 15000 }).first().focus().should("have.focus").click();
    };
    openDialog(4);
    cy.get(".dsl-row", { timeout: 15000 }).should("exist");
    cy.get("body").then(($body) => {
      if ($body.find('button[aria-label="Set up Mock Media Server"]').length) {
        focusAndActivate('button[aria-label="Set up Mock Media Server"]');
      }
    });
    focusAndActivate('button[aria-label="Open Mock Media Server"]');
    focusAndActivate('button[aria-label="Open folder Albums"]');
    focusAndActivate('button[aria-label="Select Album Two"]');
    cy.get('[data-testid="preset-play-4"]', { timeout: 15000 }).should("exist");
  });
});
