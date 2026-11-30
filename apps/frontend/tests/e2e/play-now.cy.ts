/**
 * E2E: "Durchsuchen" on the device card opens the dialog in play mode; a stream URL plays at once
 * on that speaker without writing a preset, and the dock reports starting, playing and failure.
 *
 * Runs against the mock backend (OCT_MOCK_MODE=true): POST /play really reaches the mock client,
 * which accepts the content-item select. The 502 answer is stubbed. The mock answers now-playing from
 * a cache no speaker event updates, so now-playing and the device event stream are stubbed: pushed
 * events are served on the next reconnect of the EventSource (every 500 ms).
 */
const DEVICE = "112233445566";
const STREAM = "http://stream.example/live.mp3";
const card = '[data-test="device-card"]';

describe("Play now from the browse entry", () => {
  let apiUrl: string;
  let queue: string[];
  let nowPlaying: Record<string, unknown>;

  /** The speaker's report: what GET now-playing answers and a stream event. */
  const push = (type: string, data: Record<string, unknown>) => {
    if (type === "now_playing") nowPlaying = { ...data };
    queue.push(`event: ${type}
data: ${JSON.stringify({ device_id: DEVICE, ...data })}

`);
  };

  before(() => {
    apiUrl = (Cypress.expose("apiUrl") as string) ?? "http://localhost:7778/api";
  });

  beforeEach(() => {
    cy.viewport(390, 844);
    queue = [];
    nowPlaying = { source: "STANDBY", state: "STOP_STATE" };
    cy.intercept("GET", "**/api/devices/*/now-playing", (req) =>
      req.reply({ statusCode: 200, body: nowPlaying })
    );
    cy.intercept("GET", "**/api/events/device-stream*", (req) =>
      req.reply({
        headers: { "Content-Type": "text/event-stream" },
        body: `retry: 500

${queue.splice(0).join("")}`,
      })
    ).as("stream");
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
    cy.get("dialog.dlg").within(() => {
      cy.contains("h2", /^Auf .+ abspielen$/).should("be.visible");
      cy.contains("Ändert keine Presets.").should("be.visible");
      cy.contains("Abspielen ändert keine Presets.").should("be.visible");
    });
  };

  /** Opens the DLNA source in play mode and the mock server's folder "Album One". */
  const openAlbumOne = () => {
    openBrowse();
    cy.get("dialog.dlg").within(() => {
      cy.get(".rs-src button").should("have.length", 4);
      cy.contains(".rs-src button", "DLNA").click();
      cy.get(".dsl-row", { timeout: 15000 }).should("exist");
    });
    // The mock server's setup lives in the backend process: set it up once when needed
    cy.get("body").then(($body) => {
      const setUp = 'button[aria-label="Mock Media Server einrichten"]';
      if ($body.find(setUp).length) cy.get(setUp).click();
    });
    cy.get("dialog.dlg").within(() => {
      cy.get('button[aria-label="Mock Media Server öffnen"]', { timeout: 15000 }).click();
      cy.get('button[aria-label="Ordner Albums öffnen"]').click();
      cy.get('button[aria-label="Ordner Album One öffnen"]').click();
    });
  };

  it("plays a stream URL on the speaker and leaves every preset empty", () => {
    cy.intercept("POST", `**/api/devices/${DEVICE}/play`).as("play");
    openBrowse();

    cy.get("dialog.dlg").within(() => {
      cy.contains(".rs-src button", "Stream-URL").click();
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
    // Accepted is not audible: starting holds while the speaker buffers
    cy.then(() =>
      push("now_playing", {
        source: "LOCAL_INTERNET_RADIO",
        state: "BUFFERING_STATE",
        station_name: "stream.example",
      })
    );
    cy.wait(["@stream", "@stream"]);
    cy.get('dialog.dlg [role="status"]').should("contain.text", "gestartet");

    cy.then(() =>
      push("now_playing", {
        source: "LOCAL_INTERNET_RADIO",
        state: "PLAY_STATE",
        station_name: "stream.example",
      })
    );
    cy.get('dialog.dlg [role="status"]')
      .should("contain.text", "Spielt auf")
      .and("contain.text", "stream.example");

    cy.request(`${apiUrl}/presets/${DEVICE}`).its("body").should("have.length", 0);
  });

  it("shows the alert when the speaker reports a source error instead of playing", () => {
    cy.intercept("POST", `**/api/devices/${DEVICE}/play`).as("play");
    openBrowse();
    cy.get("dialog.dlg").within(() => {
      cy.contains(".rs-src button", "Stream-URL").click();
      cy.get('[data-test="manual-stream-url"]').type(STREAM);
      cy.contains("button", /^Abspielen$/).click();
    });
    cy.wait("@play");
    cy.get('dialog.dlg [role="status"]').should("contain.text", "gestartet");

    cy.then(() => push("source_error", { code: 0 }));
    cy.get('dialog.dlg [role="alert"]').should("contain.text", "Wiedergabe nicht möglich");
  });

  it("shows an alert when the speaker refuses the stream", () => {
    cy.intercept("POST", `**/api/devices/${DEVICE}/play`, {
      statusCode: 502,
      body: { status: 502, detail: "stubbed", code: "play_failed" },
    }).as("play");
    openBrowse();

    cy.get("dialog.dlg").within(() => {
      cy.contains(".rs-src button", "Stream-URL").click();
      cy.get('[data-test="manual-stream-url"]').type(STREAM);
      cy.contains("button", /^Abspielen$/).click();
    });
    cy.wait("@play");
    cy.get('dialog.dlg [role="alert"]').should("contain.text", "Wiedergabe nicht möglich");
    cy.get("dialog.dlg")
      .contains("button", /^Abspielen$/)
      .should("be.enabled");
  });

  it("plays a RadioBrowser station from its row; the name opens the detail view, which plays too", () => {
    cy.intercept("POST", `**/api/devices/${DEVICE}/play`).as("play");
    openBrowse();
    cy.get("dialog.dlg").within(() => {
      cy.contains(".rs-src button", "RadioBrowser").click();
      cy.get('input[type="search"]').type("BBC");
      cy.get('button[aria-label="BBC Radio 1 abspielen"]', { timeout: 10000 }).click();
    });
    cy.wait("@play").then(({ request, response }) => {
      expect(request.body).to.deep.include({ kind: "radio", name: "BBC Radio 1" });
      expect(request.body.stream_url).to.match(/^https?:\/\//);
      expect(response?.statusCode).to.eq(202);
    });
    cy.get('dialog.dlg [role="status"]').should("contain.text", "gestartet");
    cy.then(() =>
      push("now_playing", {
        source: "LOCAL_INTERNET_RADIO",
        state: "PLAY_STATE",
        station_name: "BBC Radio 1",
      })
    );
    cy.get('dialog.dlg [role="status"]')
      .should("contain.text", "Spielt auf")
      .and("contain.text", "BBC Radio 1");
    // A slow answer keeps the next start running long enough to see the lock
    cy.intercept("POST", `**/api/devices/${DEVICE}/play`, (req) =>
      req.on("response", (res) => res.setDelay(2000))
    ).as("play");

    cy.get("dialog.dlg").within(() => {
      cy.contains(".rs-open", "BBC Radio 1").click();
      cy.contains("button", /^Abspielen$/).click();
    });
    // The detail view's play button stays locked while the start runs
    cy.get("dialog.dlg")
      .contains("button", /^Abspielen$/)
      .should("have.attr", "aria-disabled", "true")
      .and("have.attr", "aria-busy", "true");
    cy.wait("@play").its("request.body.name").should("eq", "BBC Radio 1");
    cy.request(`${apiUrl}/presets/${DEVICE}`).its("body").should("have.length", 0);
  });

  it("plays a DLNA track and a whole folder without a preset and marks the row the speaker plays", () => {
    const SERVER_ID = "4d696e69-0000-0000-0000-00000000c0de";
    cy.intercept("POST", `**/api/devices/${DEVICE}/play`).as("play");
    openAlbumOne();
    cy.get("dialog.dlg").within(() => {
      cy.get('button[aria-label="Album One Track 2 abspielen"]').click();
      // Every play button is locked while the start runs
      cy.get('button[aria-label="Album One Track 1 abspielen"]').should("be.disabled");
    });

    cy.wait("@play").then(({ request, response }) => {
      expect(request.body).to.deep.equal({
        kind: "dlna",
        server_id: SERVER_ID,
        object_id: "a1-t2",
        is_container: false,
        name: "Album One Track 2",
      });
      expect(response?.statusCode).to.eq(202);
      const playing = {
        source: "STORED_MUSIC",
        state: "PLAY_STATE",
        dlna: true,
        station_name: "Album One",
        track: "Album One Track 2",
      };
      // Another DLNA item does not count; the requested location does
      push("now_playing", { ...playing, location: "a1-t1 TRACK" });
      cy.wait(["@stream", "@stream"]);
      cy.get('dialog.dlg [role="status"]').should("contain.text", "gestartet");
      cy.then(() => push("now_playing", { ...playing, location: response?.body.location }));
    });
    cy.get('dialog.dlg [role="status"]')
      .should("contain.text", "Spielt auf")
      .and("contain.text", "Album One Track 2");
    cy.get('button[aria-label="Album One Track 2 abspielen"]')
      .closest("li")
      .should("have.attr", "data-play", "now")
      .and("contain.text", "Läuft");

    cy.get('button[aria-label="Ganzen Ordner Album One abspielen"]')
      .should("contain.text", "Ordner abspielen")
      .click();
    cy.wait("@play").its("request.body").should("deep.include", {
      object_id: "album-1",
      is_container: true,
      name: "Album One",
    });
    cy.request(`${apiUrl}/presets/${DEVICE}`).its("body").should("have.length", 0);
  });

  it("marks a DLNA track the speaker cannot play, names the format limit and retries it", () => {
    const track = 'button[aria-label="Album One Track 2 abspielen"]';
    cy.intercept("POST", `**/api/devices/${DEVICE}/play`).as("play");
    openAlbumOne();
    cy.get(track).focus().click();
    cy.wait("@play");
    // The pressed button keeps the focus while the start runs
    cy.focused().should("have.attr", "aria-busy", "true");

    cy.then(() => push("source_error", { code: 0 }));
    cy.get('dialog.dlg [role="alert"]')
      .should("contain.text", "Wiedergabe nicht möglich")
      .and("contain.text", "16 Bit/48 kHz");
    cy.get(track)
      .closest("li")
      .should("have.attr", "data-play", "failed")
      .and("contain.text", "Fehlgeschlagen");
    cy.focused().should("have.attr", "aria-label", "Album One Track 2 abspielen");

    cy.get('dialog.dlg [role="alert"]').contains("button", "Erneut versuchen").click();
    cy.wait("@play").its("request.body.object_id").should("eq", "a1-t2");
    cy.focused()
      .should("have.attr", "aria-label", "Album One Track 2 abspielen")
      .and("have.attr", "aria-busy", "true");
    cy.request(`${apiUrl}/presets/${DEVICE}`).its("body").should("have.length", 0);
  });
});
