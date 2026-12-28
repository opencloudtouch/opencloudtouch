/**
 * E2E: DLNA tab in the preset dialog (mock mode).
 * Prerequisites: backend with OCT_MOCK_MODE=true. Its in-process "Mock Media Server" reaches READY
 * once set up and serves Albums > Album One/Two, Many Tracks (4 FLAC + Song 001..120),
 * Photos (image first) and Single Track. Two more mock servers share that library: the search of
 * "Mock Slow Search Server" times out on every field, that of "Mock Title Search Server" on every
 * field but the title, so their one-time search probe fails or passes only the title.
 */
import { tick } from "./support/react";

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
    cy.chooseSource("dlna-mode");
  };

  /** Sets a mock server up when needed (state lives in the backend process) and opens it. */
  const openServer = (name = "Mock Media Server") => {
    cy.get(".dsl-row", { timeout: 15000 }).should("exist");
    cy.get("body").then(($body) => {
      if ($body.find(`button[aria-label="Set up ${name}"]`).length) {
        // a server that got ready opens by itself
        cy.get(`button[aria-label="Set up ${name}"]`).click();
      } else {
        cy.get(`button[aria-label="Open ${name}"]`, { timeout: 15000 }).click();
      }
    });
    cy.get(".dlb-list").should("exist");
  };

  const openFolder = (title: string) => cy.get(`button[aria-label="Open folder ${title}"]`).click();
  const select = (title: string) =>
    cy.get(`button[aria-label^="Save “${title}” to preset"]`).click();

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
      if (request.query.discover !== "false")
        request.continue((r) => {
          r.setDelay(6000);
        });
    });
    cy.intercept("GET", "**/api/dlna/servers", (request) =>
      request.continue((r) => {
        r.setDelay(6000);
      })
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
    cy.contains("button", "Go to all albums").click();
    cy.get('.dlb-crumbs [aria-current="location"]', { timeout: 15000 }).should(
      "contain.text",
      "Albums"
    );
    cy.get('button[aria-label^="Save “Album One” to preset"]').should("exist");
  });

  it("shows an error when the album view lookup fails and keeps the button usable", () => {
    cy.intercept("GET", "**/api/dlna/servers/*/album-root", {
      statusCode: 504,
      body: { status: 504, detail: "Media server timed out", code: "dlna_server_timeout" },
    });
    openDialog(1);
    openServer();
    cy.contains("button", "Go to all albums").click();
    cy.get('[role="alert"]').should("contain.text", "The server did not answer. Try again.");
    cy.contains("button", "Go to all albums").should("not.be.disabled");
  });

  it("warns before saving a folder whose first item is an image", () => {
    openDialog(2);
    openServer();
    select("Photos");
    cy.get('.dlp [role="alert"]').should("contain.text", "Save anyway");
    cy.get('.dlp [role="alert"]').should("contain.text", "cover image");
    cy.contains("button", "Save anyway").click();
    cy.get('[data-testid="preset-play-2"]', { timeout: 15000 }).should("exist");
  });

  it("names the subfolder in the warning for a folder whose first item is a folder", () => {
    openDialog(2);
    openServer();
    select("Albums");
    cy.get('.dlp [role="alert"]').should("contain.text", "is a subfolder");
    cy.get('.dlp [role="alert"]').should("not.contain.text", "cover image");
    cy.contains("button", "Choose something else").click();
    cy.get('.dlp [role="alert"]').should("not.exist");
  });

  it("opens the edit dialog at the parent folder and deletes the preset", () => {
    saveAlbumOneToSlot3();
    cy.get('[data-testid="preset-change-3"]').click();
    cy.get('.dlb-crumbs [aria-current="location"]', { timeout: 15000 }).should(
      "contain.text",
      "Albums"
    );
    cy.get('button[aria-label^="Save “Album One” to preset"]').should("exist");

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

  [
    {
      // The mock lists "Album Two Track 2" a second time under Photos, with its own id and URL.
      title: "lists a file the server keeps in several folders once in the library search",
      query: "two track 2",
      track: "Album Two Track 2",
      count: 1,
    },
    {
      // The mock keeps a UPnP reference item to "Album One Track 1" under Photos.
      title: "lists a reference item (refID) once in the library search",
      query: "one track 1",
      track: "Album One Track 1",
      count: 1,
    },
    {
      title: "keeps same-named tracks without duration or size apart in the library search",
      query: "twin song",
      track: "Twin Song",
      count: 2,
    },
  ].forEach(({ title, query, track, count }) => {
    it(title, () => {
      openDialog(5);
      openServer();
      openFolder("Albums");
      cy.contains("button", "Whole library").click();
      cy.get('input[aria-label="Search the library"]').type(query);
      cy.get(`button[aria-label^="Save “${track}” to preset"]`).should("have.length", count);
    });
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
    cy.get(".ls-note").should("contain.text", "The last search did not answer.");
    cy.get('input[aria-label="Filter this folder"]').should("exist");
    cy.get('button[aria-label^="Save “Single Track” to preset"]').should("exist");
    cy.get('button[aria-label="Open folder Albums"]').should("not.exist");
  });

  describe("folder navigation", () => {
    const BROWSE_URL = "**/api/dlna/servers/*/browse*";
    const current = () => cy.get('.dlb-crumbs [aria-current="location"]');

    it("links the path ancestors, goes up with focus and opens a folder at the top", () => {
      // Low enough that the root list scrolls.
      cy.viewport(1000, 360);
      openDialog(1);
      openServer();
      openFolder("Albums");
      openFolder("Album One");
      current().should("have.text", "Album One");
      cy.get(".dlb-crumbs button.dlb-crumb").should("contain.text", "Mock Media Server");
      cy.contains(".dlb-crumbs button.dlb-crumb", "Albums").should("exist");

      cy.get('button[aria-label="Up"]').click();
      current().should("have.text", "Albums");
      // The folder the way back started from takes the focus.
      cy.focused()
        .should("have.attr", "aria-label")
        .and("match", /^Save “Album One” to preset \d$/);

      cy.contains(".dlb-crumbs button.dlb-crumb", "Mock Media Server").click();
      current().should("have.text", "Mock Media Server");
      cy.get('button[aria-label="Up"]').should("not.exist");
      cy.focused()
        .should("have.attr", "aria-label")
        .and("match", /^Save “Albums” to preset \d$/);

      // Scroll the root down, then open a folder: it starts at the top.
      const scroller = () =>
        cy.get(".dlb").then(($dlb) => {
          let el = $dlb[0]!.parentElement;
          while (el && !/auto|scroll/.test(getComputedStyle(el).overflowY)) el = el.parentElement;
          assert.isNotNull(el, "scrolling ancestor");
          return cy.wrap(Cypress.$(el as HTMLElement));
        });
      scroller().then(($el) => {
        const el = $el[0]!;
        expect(el.scrollHeight).to.be.greaterThan(el.clientHeight);
        el.scrollTop = el.scrollHeight;
        expect(el.scrollTop).to.be.greaterThan(0);
      });
      openFolder("Photos");
      current().should("have.text", "Photos");
      cy.get('button[aria-label^="Save “Twin Song” to preset"]').should("exist");
      scroller().its("0.scrollTop").should("eq", 0);
    });

    it("offers the whole folder above its contents and saves the folder", () => {
      cy.intercept("POST", "**/api/presets/dlna").as("save");
      openDialog(2);
      openServer();
      openFolder("Albums");
      openFolder("Album One");
      cy.get(".dlb-row--folder")
        .should("contain.text", "Album One")
        .and("contain.text", "Whole folder");
      cy.get(".dlb-section")
        .should("have.text", "Contents")
        .invoke("attr", "id")
        .then((id) => cy.get(".dlb-list").should("have.attr", "aria-labelledby", id));
      cy.get('button[aria-label^="Save the whole folder “Album One” to preset"]').click();
      cy.wait("@save")
        .its("request.body")
        .should((body) => {
          expect(body.object_id).to.eq("album-1");
          expect(body.parent_id).to.eq("albums");
        });
      cy.get('[data-testid="preset-2"]', { timeout: 15000 }).should("contain.text", "Album One");
    });

    it("keeps the previous folder dimmed with a loading row until the next one answers", () => {
      openDialog(1);
      openServer();
      openFolder("Albums");
      cy.get('button[aria-label^="Save “Album Two” to preset"]').should("exist");
      cy.intercept(BROWSE_URL, (request) => {
        if (request.query.object_id === "album-1")
          request.continue((r) => {
            r.setDelay(2000);
          });
      }).as("slowBrowse");
      openFolder("Album One");
      cy.get(".dlb-list.dlb-list--stale").should("have.attr", "inert");
      cy.get('.dlb-list--stale button[aria-label^="Save “Album Two” to preset"]').should("exist");
      cy.contains(".dlb-loading output", "Loading folder").should("be.visible");
      cy.get(".dlb-empty").should("not.exist");
      cy.wait("@slowBrowse");
      cy.get('button[aria-label^="Save “Album One Track 1” to preset"]').should("exist");
      cy.get(".dlb-list--stale").should("not.exist");
      cy.get(".dlb-loading").should("not.exist");
      cy.get('button[aria-label^="Save “Album Two” to preset"]').should("not.exist");
    });

    it("shows a spinner while the album view loads and lets a later folder win", () => {
      cy.intercept("GET", "**/api/dlna/servers/*/album-root", (request) =>
        request.continue((r) => {
          r.setDelay(2500);
        })
      ).as("albumRoot");
      openDialog(1);
      openServer();
      cy.contains("button", "Go to all albums").click();
      cy.contains("button", "Go to all albums")
        .should("have.attr", "aria-disabled", "true")
        .and("have.attr", "aria-busy", "true")
        .find(".spinner-small")
        .should("exist");
      // Opening a folder meanwhile is the latest action: it cancels the lookup.
      openFolder("Photos");
      current().should("have.text", "Photos");
      cy.contains("button", "Go to all albums")
        .should("not.have.attr", "aria-disabled", "true")
        .and("not.have.attr", "aria-busy", "true")
        .find(".spinner-small")
        .should("not.exist");
      cy.wait("@albumRoot"); // the delayed answer arrived
      current().should("have.text", "Photos");
      cy.get('button[aria-label^="Save “Twin Song” to preset"]').should("exist");
    });

    it("filters the open folder by artist and says when nothing matches", () => {
      openDialog(1);
      openServer();
      openFolder("Photos");
      const FILTER = 'input[aria-label="Filter this folder"]';
      cy.get(FILTER).type("second artist");
      // Only the copy of "Album Two Track 2" names Second Artist; its title does not.
      cy.get(".dlb-list .dlb-row").should("have.length", 1).and("contain.text", "Second Artist");
      cy.get('button[aria-label^="Save “Album Two Track 2” to preset"]').should("exist");
      cy.get(".dlb-row--folder").should("not.exist");
      cy.get(FILTER).clear().type("zzzz");
      cy.contains("output.dlb-empty", "No items match the filter.").should("be.visible");
      cy.get(".dlb-list").should("not.exist");
    });

    it("clears the library filter with a 44x44 clear button on a phone", () => {
      cy.viewport(375, 667);
      openDialog(1);
      openServer();
      cy.get(".ls-clear").should("not.exist");
      cy.get('input[aria-label="Filter this folder"]').type("zzzz");
      cy.get(".ls-clear")
        .should("be.visible")
        .and("have.attr", "aria-label", "Clear search field")
        .then(($b) => {
          const r = $b[0]!.getBoundingClientRect();
          expect(r.width, "width").to.equal(44);
          expect(r.height, "height").to.equal(44);
        })
        .click();
      cy.get('input[aria-label="Filter this folder"]').should("have.value", "").and("be.focused");
      cy.get(".ls-clear").should("not.exist");
    });

    it("shows the save button as a named save icon on a phone", () => {
      cy.viewport(375, 667);
      openDialog(1);
      openServer();
      openFolder("Albums");
      cy.get('button[aria-label^="Save “Album One” to preset"]')
        .should("be.visible")
        .within(() => {
          cy.get("svg").should("be.visible");
          // Visually hidden (1px, clipped) but still in the DOM. Cypress does not count a
          // CSS clip as hidden, so the clip and the size are asserted directly.
          cy.get(".dlb-lbl")
            .should("have.css", "clip", "rect(0px, 0px, 0px, 0px)")
            .and(($label) => expect($label[0]!.getBoundingClientRect().width).to.be.at.most(1));
        })
        .invoke("outerWidth")
        .should("be.lessThan", 60);
    });
  });

  describe("paging and editing", () => {
    const BROWSE_URL = "**/api/dlna/servers/*/browse*";
    const PATH_URL = "**/api/dlna/servers/*/objects/path*";
    const rows = () => cy.get(".dlb-list > .dlb-row");
    // Many Tracks: 4 FLAC + Song 001..120 = 124 children, pages of 50 (Song 046 ends page 1).
    const openManyTracks = (slot = 1) => {
      openDialog(slot);
      openServer();
      openFolder("Many Tracks");
      rows().should("have.length", 50);
    };
    const nativeWithout = (full: boolean) =>
      cy.intercept("GET", "**/api/dlna/native*", (request) => {
        if ((request.query.discover !== "false") !== full) return;
        request.continue((response) => {
          response.body.servers = response.body.servers.filter(
            (s: { server_id: string }) => s.server_id !== SERVER_ID
          );
        });
      });

    it("loads the next pages while scrolling, without a load more button", () => {
      cy.intercept({ url: BROWSE_URL, query: { object_id: "many", starting_index: "50" } }).as(
        "page2"
      );
      openManyTracks();
      cy.contains("button", "Load more").should("not.exist");
      cy.get("@page2.all").should("have.length", 0);
      cy.get('button[aria-label^="Save “Song 046” to preset"]').scrollIntoView();
      cy.wait("@page2");
      rows().should("have.length", 100);
      cy.get('button[aria-label^="Save “Song 096” to preset"]').scrollIntoView();
      rows().should("have.length", 124);
      cy.get('button[aria-label^="Save “Song 120” to preset"]').should("exist");
      cy.contains("button", "Load more").should("not.exist");
    });

    it("stops after a failed page and loads it on retry", () => {
      let fail = true;
      cy.intercept(
        { url: BROWSE_URL, query: { object_id: "many", starting_index: "50" } },
        (request) => {
          if (!fail) return;
          fail = false;
          request.reply({
            statusCode: 504,
            body: { status: 504, detail: "Media server timed out", code: "dlna_server_timeout" },
          });
        }
      ).as("page2");
      openManyTracks();
      cy.get('button[aria-label^="Save “Song 046” to preset"]').scrollIntoView();
      cy.wait("@page2");
      cy.contains('p[role="alert"]', "The server did not answer. Try again.").should("be.visible");
      rows().should("have.length", 50);
      // No further automatic attempt while the failed page waits for the user.
      cy.wait(1000);
      cy.get("@page2.all").should("have.length", 1);
      cy.contains("button", "Load more").click();
      rows().should("have.length", 100);
      cy.contains('p[role="alert"]', "The server did not answer.").should("not.exist");
    });

    it("shows a failed first page as a folder error, not as a paging error", () => {
      let fail = true;
      cy.intercept(BROWSE_URL, (request) => {
        if (request.query.object_id !== "many" || !fail) return;
        fail = false;
        request.reply({
          statusCode: 504,
          body: { status: 504, detail: "Media server timed out", code: "dlna_server_timeout" },
        });
      });
      openDialog(1);
      openServer();
      openFolder("Many Tracks");
      cy.get(".wz-status--error[role=alert]")
        .should("contain.text", "The server did not answer. Try again.")
        .contains("button", "Retry")
        .as("retry");
      cy.get('p.ui-small[role="alert"]').should("not.exist");
      cy.contains("button", "Load more").should("not.exist");
      cy.get("@retry").click();
      rows().should("have.length", 50);
      cy.get(".wz-status--error").should("not.exist");
    });

    it("pages on to a saved track beyond the first page and focuses it when editing", () => {
      openDialog(1);
      openServer();
      cy.request("POST", `${apiUrl}/presets/dlna`, {
        device_id: deviceId,
        preset_number: 4,
        server_id: SERVER_ID,
        parent_id: "many",
        object_id: "song-110",
      });
      cy.visit("/");
      cy.get('[data-testid="preset-change-4"]', { timeout: 15000 }).click();
      // Song 110 sits on the third page of Many Tracks.
      cy.focused({ timeout: 15000 })
        .should("have.attr", "aria-label")
        .and("match", /^Save “Song 110” to preset \d$/);
      cy.get('.dlb-crumbs [aria-current="location"]').should("have.text", "Many Tracks");
    });

    it("opens the server root with a notice when the saved object is gone", () => {
      saveAlbumOneToSlot3();
      cy.intercept("GET", PATH_URL, {
        statusCode: 404,
        body: { status: 404, detail: "Object not found", code: "dlna_object_not_found" },
      });
      cy.get('[data-testid="preset-change-3"]').click();
      cy.contains(
        "output",
        "The saved item no longer exists on the server. You are at the top level.",
        { timeout: 15000 }
      ).should("be.visible");
      cy.get('.dlb-crumbs [aria-current="location"]').should("have.text", "Mock Media Server");
      cy.get('button[aria-label="Open folder Albums"]').should("exist");
    });

    it("opens the server list with a notice when the saved server is gone", () => {
      saveAlbumOneToSlot3();
      cy.intercept("GET", PATH_URL, {
        statusCode: 404,
        body: { status: 404, detail: "Server not found", code: "dlna_server_not_found" },
      });
      nativeWithout(true);
      cy.get('[data-testid="preset-change-3"]').click();
      cy.contains(
        "output",
        "The media server of this preset is no longer available. Pick a server below.",
        { timeout: 15000 }
      ).should("be.visible");
      cy.get(".dsl-row", { timeout: 15000 }).should("exist");
      cy.get(".dlb").should("not.exist");
    });

    it("waits for the full server search before calling a saved server gone", () => {
      saveAlbumOneToSlot3();
      // After a backend restart the first path lookup misses the server; the full search finds it.
      let missed = false;
      cy.intercept("GET", PATH_URL, (request) => {
        if (missed) return;
        missed = true;
        request.reply({
          statusCode: 404,
          body: { status: 404, detail: "Server not found", code: "dlna_server_not_found" },
        });
      });
      nativeWithout(false);
      cy.intercept("GET", "**/api/dlna/native*", (request) => {
        if (request.query.discover !== "false")
          request.continue((r) => {
            r.setDelay(3000);
          });
      }).as("fullList");
      cy.get('[data-testid="preset-change-3"]').click();
      cy.contains("output", "Looking up the saved item").should("be.visible");
      cy.contains("no longer available").should("not.exist");
      cy.wait("@fullList");
      cy.focused({ timeout: 15000 })
        .should("have.attr", "aria-label")
        .and("match", /^Save “Album One” to preset \d$/);
      cy.get('.dlb-crumbs [aria-current="location"]').should("have.text", "Albums");
      cy.contains("no longer available").should("not.exist");
    });
  });

  describe("save flow", () => {
    const SAVE_URL = "**/api/presets/dlna";
    const FLAC_WARNING = "The speaker plays FLAC only as 8-bit or 16-bit stereo up to 48 kHz.";
    const openManyTracks = (slot: number) => {
      openDialog(slot);
      openServer();
      openFolder("Many Tracks");
      cy.get('button[aria-label^="Save “Song 001” to preset"]').should("exist");
    };

    it("marks a FLAC the speaker cannot play, by bit depth, channels and sample rate", () => {
      cy.intercept("POST", SAVE_URL).as("save");
      openManyTracks(1);
      // Mock FLAC: Hi-Res = 24 bit/96 kHz stereo (flac, x-flac), Mono = 16 bit mono:
      // all fail on the ST10 (T31) and ST20 (T43). Tag with icon and one notice; the mark is only
      // a hint (another model may play them), so the save button stays enabled.
      ["Hi-Res FLAC", "Hi-Res X-FLAC", "Mono FLAC"].forEach((title) => {
        cy.contains(".dlb-row", title).within(() => {
          cy.get(".dlb-flac .dlb-flac-icon svg").should("exist");
          cy.contains("Not playable on the speaker").should("be.visible");
          cy.get(".dlb-select").should("be.enabled");
        });
      });
      cy.get(".wz-status--warning").should("have.length", 1).and("contain.text", FLAC_WARNING);
      cy.get("@save.all").should("have.length", 0);
      // 16 bit stereo at 44.1 kHz plays: no mark, saved without a warning.
      cy.contains(".dlb-row", "CD FLAC").should("not.contain.text", "Not playable");
      select("CD FLAC");
      cy.wait("@save").its("request.body.object_id").should("eq", "cd-flac");
      cy.get('[data-testid="preset-1"]', { timeout: 15000 }).should("contain.text", "CD FLAC");
    });

    it("closes the dialog at once and shows the saving row until the answer", () => {
      cy.intercept("POST", SAVE_URL, (request) =>
        request.continue((r) => {
          r.setDelay(3000);
        })
      ).as("save");
      openManyTracks(2);
      select("Song 001");
      cy.get(".dlp").should("not.exist");
      cy.get('[data-testid="preset-2"]')
        .should("contain.text", "Saving to preset 2 …")
        .invoke("outerHeight")
        .then((savingHeight) => {
          cy.wait("@save").its("request.body.index").should("eq", 4);
          cy.get('[data-testid="preset-2"]').should("not.contain.text", "Saving to preset");
          cy.get('[data-testid="preset-2"] .pr-name').should("have.text", "Song 001");
          // Artist on line 2: the row keeps its height.
          cy.get('[data-testid="preset-2"] .pr-state .pr-artist').should(
            "have.text",
            "Mock Artist"
          );
          cy.get('[data-testid="preset-2"]').invoke("outerHeight").should("eq", savingHeight);
        });
    });

    it("keeps the old preset and shows the error when a save fails", () => {
      saveAlbumOneToSlot3();
      cy.intercept("POST", SAVE_URL, {
        statusCode: 502,
        body: { status: 502, detail: "Media server request failed", code: "dlna_upstream_error" },
      }).as("save");
      cy.get('[data-testid="preset-change-3"]').click();
      select("Album Two");
      cy.wait("@save");
      cy.get('[data-testid="error-message"]').should(
        "contain.text",
        "The media server reported an error. Try again later."
      );
      cy.get('[data-testid="preset-3"] .pr-name').should("have.text", "Album One");
      cy.get('[data-testid="preset-3"]').should("not.contain.text", "Saving to preset");
    });

    it("sends index, artwork and confirm after the first-child check", () => {
      const ART = "http://localhost:4173/e2e-album-one.jpg";
      cy.intercept({ url: "**/api/dlna/servers/*/browse*", query: { object_id: "albums" } }, (r) =>
        r.continue((response) => {
          response.body.items[0].album_art_url = ART;
        })
      );
      cy.intercept("GET", "**/e2e-album-one.jpg", { statusCode: 404 });
      cy.intercept("POST", SAVE_URL).as("save");
      openDialog(4);
      openServer();
      openFolder("Albums");
      select("Album One");
      cy.wait("@save")
        .its("request.body")
        .should("include", { object_id: "album-1", index: 0, artwork_url: ART, confirm: true });
    });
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
      cy.clock();
      cy.get('input[aria-label="Filter this folder"]').type("single");
      cy.get('button[aria-label^="Save “Single Track” to preset"]').should("exist");
      cy.get('button[aria-label="Open folder Albums"]').should("not.exist");
      tick(1000); // longer than the search debounce
      cy.get("@search.all").should("have.length", 0);
    });

    it("searches only from two characters, once after typing stops", () => {
      cy.intercept("GET", SEARCH_URL).as("search");
      searchLibrary(5);
      cy.clock();
      cy.get(SEARCH).type("s");
      cy.contains("Enter at least 2 characters.").should("be.visible");
      tick(1000); // longer than the search debounce
      cy.get("@search.all").should("have.length", 0);
      cy.get(SEARCH).type("ong 00");
      tick(1000);
      cy.wait("@search").its("request.query.q").should("eq", "song 00");
      tick(1000);
      cy.get("@search.all").should("have.length", 1);
    });

    it("lists more than one browse page of hits with their artist", () => {
      searchLibrary(5);
      cy.get(SEARCH).type("song");
      // 120 distinct hits: more than a page of 50, all within the 200 asked per field.
      cy.get('button[aria-label^="Save “Song "]', { timeout: 15000 }).should("have.length", 120);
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
          request.continue((response) => {
            response.setDelay(1500);
          });
        }
      }).as("search");
      searchLibrary(5);
      cy.get(SEARCH).type("zzzz");
      cy.get('[role="alert"]', { timeout: 15000 })
        .should("contain.text", "The search failed.")
        .contains("button", "Retry")
        .click();
      cy.contains("output", "Searching").should("be.visible");
      cy.contains("output", "No results.", { timeout: 15000 }).should("be.visible");
      cy.get("@search.all").should("have.length", 2);
    });

    // Search probe (B2a): these go through the real backend and its mock servers, no stubbed search.
    it("searches the library of a server whose search probe passed", () => {
      searchLibrary(5);
      cy.get(SEARCH).type("single");
      cy.get('button[aria-label^="Save “Single Track” to preset"]', { timeout: 15000 }).should(
        "exist"
      );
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
      cy.get(".ls-note").should("contain.text", "Library search is switched off");
      cy.contains("button", "Whole library").should("have.attr", "aria-disabled", "true");
      cy.get('input[aria-label="Filter this folder"]').type("single");
      cy.get('button[aria-label^="Save “Single Track” to preset"]').should("exist");
      cy.get("@search.all").should("have.length", 0);
      // The open folder still loads page by page: Song 120 is on its third page.
      cy.get('input[aria-label="Filter this folder"]').clear();
      openFolder("Many Tracks");
      cy.get('input[aria-label="Filter this folder"]').type("song 120");
      cy.get('button[aria-label^="Save “Song 120” to preset"]', { timeout: 15000 }).should("exist");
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
      cy.get('button[aria-label^="Save “Single Track” to preset"]', { timeout: 15000 }).should(
        "exist"
      );
      cy.get(".ls-note").should("contain.text", "Library search is switched off");
      cy.contains("button", "Whole library").should("have.attr", "aria-disabled", "true");
      cy.get('input[aria-label="Filter this folder"]').should("exist");
    });

    it("searches the titles of a server whose probe passed only the title", () => {
      openDialog(5);
      openServer("Mock Title Search Server");
      cy.contains("button", "Whole library").click();
      cy.get(SEARCH).type("single");
      cy.get('button[aria-label^="Save “Single Track” to preset"]', { timeout: 15000 }).should(
        "exist"
      );
      cy.contains("Not every field answered in time.").should("not.exist");
      cy.get(".ls-note").should("not.exist");
    });

    it("falls back to the folder filter for the session after a search timeout", () => {
      cy.intercept("GET", SEARCH_URL, {
        statusCode: 504,
        body: { status: 504, detail: "Media server timed out", code: "dlna_server_timeout" },
      }).as("search");
      searchLibrary(6);
      cy.get(SEARCH).type("single");
      cy.wait("@search");
      cy.get(".ls-note").should("contain.text", "The last search did not answer.");
      cy.contains("button", "Whole library").should("have.attr", "aria-disabled", "true");
      cy.get('button[aria-label^="Save “Single Track” to preset"]').should("exist");
      cy.get('button[aria-label="Open folder Albums"]').should("not.exist");

      // The backend stores the verdict itself (unit-tested there); this stubbed search never reached it.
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
      } else {
        focusAndActivate('button[aria-label="Open Mock Media Server"]');
      }
    });
    focusAndActivate('button[aria-label="Open folder Albums"]');
    focusAndActivate('button[aria-label^="Save “Album Two” to preset"]');
    cy.get('[data-testid="preset-play-4"]', { timeout: 15000 }).should("exist");
  });
});
