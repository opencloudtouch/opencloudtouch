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
      cy.get('.rs-src input[type="radio"]').should("have.length", 4);
      cy.contains(".rs-src label", "DLNA").click();
      cy.get(".dsl-row", { timeout: 15000 }).should("exist");
    });
    // The mock server's setup lives in the backend process: set it up once when needed
    cy.get("body").then(($body) => {
      const setUp = 'button[aria-label="Mock Media Server einrichten"]';
      // a server that got ready opens by itself
      if ($body.find(setUp).length) cy.get(setUp).click();
      else cy.get('button[aria-label="Mock Media Server öffnen"]', { timeout: 15000 }).click();
    });
    cy.get("dialog.dlg").within(() => {
      cy.get('button[aria-label="Ordner Albums öffnen"]').click();
      cy.get('button[aria-label="Ordner Album One öffnen"]').click();
    });
  };

  it("plays a stream URL on the speaker and leaves every preset empty", () => {
    cy.intercept("POST", `**/api/devices/${DEVICE}/play`).as("play");
    openBrowse();

    cy.get("dialog.dlg").within(() => {
      cy.contains(".rs-src label", "Stream").click();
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
    cy.get('dialog.dlg [role="status"]').should("contain.text", "puffert");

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
      cy.contains(".rs-src label", "Stream").click();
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
      cy.contains(".rs-src label", "Stream").click();
      cy.get('[data-test="manual-stream-url"]').type(STREAM);
      cy.contains("button", /^Abspielen$/).click();
    });
    cy.wait("@play");
    cy.get('dialog.dlg [role="alert"]').should("contain.text", "Wiedergabe nicht möglich");
    cy.get("dialog.dlg")
      .contains("button", /^Abspielen$/)
      .should("be.enabled");

    // F-01: the content of the retry button stays inside its frame, also on narrow phones
    for (const width of [320, 360, 402, 600, 768]) {
      cy.viewport(width, 800);
      cy.get('dialog.dlg [role="alert"] button').should(($b) => {
        const box = $b[0]!.getBoundingClientRect();
        const range = $b[0]!.ownerDocument.createRange();
        range.selectNodeContents($b[0]!);
        const text = range.getBoundingClientRect();
        expect(text.left, `${width}px: left`).to.be.at.least(box.left);
        expect(text.right, `${width}px: right`).to.be.at.most(box.right);
        expect(Math.min(box.width, box.height), `${width}px: target`).to.be.at.least(44);
      });
    }
  });

  describe("A speaker that is not set up for OCT", () => {
    const FAILED = "Der Lautsprecher konnte das nicht abspielen.";
    const NOT_SET_UP =
      "Dieser Lautsprecher ist noch nicht für OpenCloudTouch eingerichtet. Richte ihn zuerst mit dem Einrichtungsassistenten ein.";

    const startStream = () => {
      openBrowse();
      cy.get("dialog.dlg").within(() => {
        cy.contains(".rs-src label", "Stream").click();
        cy.get('[data-test="manual-stream-url"]').type(STREAM);
        cy.contains("button", /^Abspielen$/).click();
      });
      cy.wait("@play");
    };

    /** Retry alone does not help here: the box also leads to the setup of this speaker. */
    const expectWayToSetup = () => {
      cy.get('dialog.dlg [role="alert"]').contains("button", "Erneut versuchen");
      cy.contains("dialog.dlg a", "Einrichtung starten")
        .should("be.visible")
        .and("have.attr", "href")
        .and("match", new RegExp(`^/setup-wizard\\?.*deviceId=${DEVICE}`));
    };

    it("says so when the speaker refuses the stream at once", () => {
      cy.intercept("POST", `**/api/devices/${DEVICE}/play`, {
        statusCode: 502,
        body: { status: 502, detail: "stubbed", code: "speaker_not_set_up" },
      }).as("play");
      startStream();
      cy.get('dialog.dlg [role="alert"]')
        .should("contain.text", "Wiedergabe nicht möglich")
        .and("contain.text", NOT_SET_UP);
      expectWayToSetup();
    });

    it("says so when the speaker reports a source error after the start", () => {
      cy.intercept("POST", `**/api/devices/${DEVICE}/play`).as("play");
      startStream();
      cy.get('dialog.dlg [role="status"]').should("contain.text", "gestartet");
      cy.then(() => push("source_error", { code: 0, not_set_up: true }));
      cy.get('dialog.dlg [role="alert"]')
        .should("contain.text", FAILED)
        .and("contain.text", NOT_SET_UP);
      expectWayToSetup();
    });

    it("keeps the plain failure text for a speaker that is set up", () => {
      cy.intercept("POST", `**/api/devices/${DEVICE}/play`).as("play");
      startStream();
      cy.get('dialog.dlg [role="status"]').should("contain.text", "gestartet");
      cy.then(() => push("source_error", { code: 0 }));
      cy.get('dialog.dlg [role="alert"]')
        .should("contain.text", FAILED)
        .and("not.contain.text", NOT_SET_UP);
      cy.contains("dialog.dlg a", "Einrichtung starten").should("not.exist");
    });
  });

  it("plays a RadioBrowser station from its row; the name opens the detail view, which plays too", () => {
    cy.intercept("POST", `**/api/devices/${DEVICE}/play`).as("play");
    openBrowse();
    cy.get("dialog.dlg").within(() => {
      cy.contains(".rs-src label", "Radio-Browser").click();
      cy.get('input[type="search"]').type("BBC");
      cy.get('button[aria-label="BBC Radio 1 abspielen"]', { timeout: 10000 }).click();
    });
    cy.wait("@play").then(({ request, response }) => {
      expect(request.body).to.deep.include({ kind: "radio", name: "BBC Radio 1" });
      expect(request.body.stream_url).to.match(/^https?:\/\//);
      expect(response?.statusCode).to.eq(202);
    });
    cy.get('dialog.dlg [role="status"]').should("contain.text", "gestartet");
    // Only a PLAY after the new item's BUFFERING counts
    cy.then(() => {
      for (const state of ["BUFFERING_STATE", "PLAY_STATE"]) {
        push("now_playing", {
          source: "LOCAL_INTERNET_RADIO",
          state,
          station_name: "BBC Radio 1",
        });
      }
    });
    cy.get('dialog.dlg [role="status"]')
      .should("contain.text", "Spielt auf")
      .and("contain.text", "BBC Radio 1");
    // A slow answer keeps the next start running long enough to see the lock
    cy.intercept("POST", `**/api/devices/${DEVICE}/play`, (req) =>
      req.on("response", (res) => {
        res.setDelay(2000);
      })
    ).as("play");

    cy.get("dialog.dlg").within(() => {
      cy.contains(".rs-open", "BBC Radio 1").click();
      // The detail view's buttons start with an icon: their text is " Abspielen".
      cy.contains(".sd-acts button", /^\s*Abspielen$/).click();
    });
    // The detail view's play button stays locked while the start runs
    cy.get("dialog.dlg")
      .contains(".sd-acts button", /^\s*Abspielen$/)
      .should("have.attr", "aria-disabled", "true")
      .and("have.attr", "aria-busy", "true");
    cy.wait("@play").its("request.body.name").should("eq", "BBC Radio 1");
    cy.request(`${apiUrl}/presets/${DEVICE}`).its("body").should("have.length", 0);
  });

  it("keeps starting while the speaker still plays an old station of the same name", () => {
    cy.intercept("POST", `**/api/devices/${DEVICE}/play`).as("play");
    cy.then(() =>
      push("now_playing", {
        source: "LOCAL_INTERNET_RADIO",
        state: "PLAY_STATE",
        station_name: "BBC Radio 1",
      })
    );
    openBrowse();
    cy.get("dialog.dlg").within(() => {
      cy.contains(".rs-src label", "Radio-Browser").click();
      cy.get('input[type="search"]').type("BBC");
      cy.get('button[aria-label="BBC Radio 1 abspielen"]', { timeout: 10000 }).click();
    });
    cy.wait("@play");
    cy.get('dialog.dlg [role="status"]').should("contain.text", "gestartet");
    cy.get('dialog.dlg [role="status"]').should("not.contain.text", "Spielt auf");
    cy.then(() =>
      push("now_playing", {
        source: "LOCAL_INTERNET_RADIO",
        state: "BUFFERING_STATE",
        station_name: "BBC Radio 1",
      })
    );
    // The stream reconnects every 500 ms: PLAY follows once the stream has delivered BUFFERING
    cy.wrap(queue).should("be.empty");
    cy.then(() =>
      push("now_playing", {
        source: "LOCAL_INTERNET_RADIO",
        state: "PLAY_STATE",
        station_name: "BBC Radio 1",
      })
    );
    cy.get('dialog.dlg [role="status"]').should("contain.text", "Spielt auf");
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
      cy.then(() => {
        for (const state of ["BUFFERING_STATE", "PLAY_STATE"]) {
          push("now_playing", { ...playing, state, location: response?.body.location });
        }
      });
    });
    cy.get('dialog.dlg [role="status"]')
      .should("contain.text", "Spielt auf")
      .and("contain.text", "Album One Track 2");
    cy.get('button[aria-label="Album One Track 2 abspielen"]')
      .closest("li")
      .should("have.attr", "data-play", "now")
      .and("contain.text", "Läuft");

    cy.get('button[aria-label="Ordner abspielen: Album One"]')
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

    // The speaker reports its decoder error first, then INVALID_SOURCE (T26)
    cy.then(() => push("source_error", { code: 1652 }));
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

  describe("Save as preset from the play mode", () => {
    const sheet = 'dialog[aria-labelledby="pn-sheet-t"]';
    const slot = (n: number) => cy.get(`${sheet} .pn-slot`).eq(n - 1);

    beforeEach(() => {
      // An occupied slot: the picker warns that it is replaced
      cy.request("POST", `${apiUrl}/presets/set`, {
        device_id: DEVICE,
        preset_number: 1,
        station_uuid: "e2e-preset",
        station_name: "E2E Preset",
        station_url: "http://stream.example/preset.mp3",
        source_tab: "radiobrowser",
      });
      cy.reload();
    });

    it("saves a RadioBrowser row in the chosen slot; Esc closes only the slot picker", () => {
      cy.intercept("POST", `**/api/devices/${DEVICE}/play`).as("play");
      openBrowse();
      cy.get("dialog.dlg").within(() => {
        cy.contains(".rs-src label", "Radio-Browser").click();
        cy.get('input[type="search"]').type("BBC");
      });
      cy.get('button[aria-label="„BBC Radio 1“ als Preset speichern"]', { timeout: 10000 }).click();

      cy.get(sheet).should("be.visible").and("contain.text", "Preset wählen");
      cy.get(`${sheet} .pn-slot`).should("have.length", 6);
      slot(1).should("contain.text", "E2E Preset").and("contain.text", "Wird überschrieben");
      slot(2).should("contain.text", "Leer");
      // The focus stays in the picker; Esc closes the picker, not the dialog. Chrome ignores
      // synthetic keys on a native <dialog>, so fire its cancel event.
      cy.focused().closest(sheet).should("exist");
      cy.get(sheet).then(($d) => $d[0]!.dispatchEvent(new Event("cancel", { cancelable: true })));
      cy.get(sheet).should("not.exist");
      cy.contains("h2", /^Auf .+ abspielen$/).should("be.visible");

      cy.get('button[aria-label="„BBC Radio 1“ als Preset speichern"]').click();
      slot(2).click();
      cy.get('[data-testid="preset-2"]', { timeout: 15000 }).should("contain.text", "BBC Radio 1");
      cy.request(`${apiUrl}/presets/${DEVICE}`)
        .its("body")
        .should((presets: { preset_number: number; station_name: string }[]) => {
          expect(presets.find((p) => p.preset_number === 2)?.station_name).to.eq("BBC Radio 1");
        });
      cy.get("@play.all").should("have.length", 0);
    });

    it("saves a stream URL with its name and a DLNA track over an occupied slot", () => {
      // The example stream is not reachable, which the real save checks: stub its answer
      cy.intercept("POST", "**/api/presets/set", { statusCode: 200, body: {} }).as("set");
      openBrowse();
      cy.get("dialog.dlg").within(() => {
        cy.contains(".rs-src label", "Stream").click();
        cy.get('[data-test="manual-stream-url"]').type(STREAM);
        cy.contains("button", /^\s*Speichern\s*$/).should("be.disabled");
        cy.get('[data-test="manual-station-name"]').type("E2E Stream");
        cy.contains("button", /^\s*Speichern\s*$/).click();
      });
      slot(3).click();
      cy.wait("@set").its("request.body").should("deep.include", {
        device_id: DEVICE,
        preset_number: 3,
        station_name: "E2E Stream",
        station_url: STREAM,
        source_tab: "stream",
      });
      cy.get('[data-testid="preset-3"]').should("contain.text", "E2E Stream");

      cy.intercept("POST", "**/api/presets/dlna").as("save");
      openAlbumOne();
      cy.get('button[aria-label="„Album One Track 2“ als Preset speichern"]').click();
      slot(1).click();
      cy.wait("@save").its("request.body").should("deep.include", {
        preset_number: 1,
        object_id: "a1-t2",
        parent_id: "album-1",
      });
      cy.get('[data-testid="preset-1"]', { timeout: 15000 }).should("contain.text", "Album One");
    });
  });
});
