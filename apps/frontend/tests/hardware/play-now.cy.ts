/**
 * Real hardware: "Durchsuchen" on the device card plays a station, a DLNA track and a whole DLNA
 * folder at once without changing a preset. The dock may say "Spielt auf" only once the speaker
 * itself (its own API on port 8090) reports PLAY_STATE for that item (a DLNA item: the location
 * OCT sent); the speaker's preset list must be the same before and after. Starting the station
 * that already plays again (from the other provider, then from the same row) must run through
 * "Wird gestartet" to "Spielt auf", never to the failure.
 *
 * Local only (cypress.hardware.config.ts, npm run test:hw); skips without CYPRESS_OCT_URL and
 * CYPRESS_HW_DEVICE_ID. Stations: CYPRESS_HW_TUNEIN_STATION and/or CYPRESS_HW_RADIOBROWSER_STATION
 * (search term = result name). DLNA: CYPRESS_HW_DLNA_SERVER, CYPRESS_HW_DLNA_TRACK and/or
 * CYPRESS_HW_DLNA_FOLDER, on a server already registered on the speaker; each folder of the path
 * must be on the first page of its parent (no scrolling, no search on the media server).
 * The restart case needs both station variables set to the same station name.
 * Needs the speaker idle; volume 1 before playback and after every start, standby at the end.
 * Writes no preset ("Als Preset speichern" is not exercised).
 */
export {};

const octUrl = String(Cypress.expose("octUrl") ?? "").replace(/\/$/, "");
const deviceId = String(Cypress.expose("deviceId") ?? "");
const tunein = String(Cypress.expose("tuneinStation") ?? "");
const radiobrowser = String(Cypress.expose("radiobrowserStation") ?? "");
const server = String(Cypress.expose("dlnaServer") ?? "");
const trackPath = String(Cypress.expose("dlnaTrack") ?? "");
const folderPath = String(Cypress.expose("dlnaFolder") ?? "");
const configured = !!octUrl && !!deviceId;

const api = (path: string) => `${octUrl}/api/devices/${encodeURIComponent(deviceId)}${path}`;
const card = '[data-test="device-card"]';
const dock = 'dialog.dlg [role="status"]';
const segments = (path: string) => path.split(">").map((s) => s.trim());
const tag = (xml: string, name: string) =>
  xml.match(new RegExp(`<${name}[^>]*>([^<]*)</${name}>`))?.[1] ?? "";

let speaker = "";
let presetsBefore = "";
let sent: Record<string, unknown> = {};
let stationLocation: string | undefined = "";
const report: Record<string, number> = {};

/** The speaker's own now playing (not OCT's view of it). */
const speakerNowPlaying = () =>
  cy.request(`${speaker}/now_playing`).then(({ body }) => {
    const xml = String(body);
    return {
      source: xml.match(/<nowPlaying[^>]*source="([^"]*)"/)?.[1] ?? "",
      state: tag(xml, "playStatus"),
      station: tag(xml, "stationName"),
      item: tag(xml, "itemName"),
      track: tag(xml, "track"),
      album: tag(xml, "album"),
      location: xml.match(/<ContentItem[^>]*location="([^"]*)"/)?.[1] ?? "",
    };
  });

const openBrowse = () => {
  cy.visit(`/?device=${encodeURIComponent(deviceId)}`, {
    onBeforeLoad: (win) => win.localStorage.setItem("oct-lang", "de"),
  });
  cy.get(card, { timeout: 20000 }).contains("button", "Durchsuchen").click();
  cy.get("dialog.dlg").contains("h2", /^Auf .+ abspielen$/, { timeout: 10000 });
};

/** Clicks the play button, waits for "Spielt auf", then checks the speaker plays it already. */
const playAndExpect = (
  label: string,
  expectOnSpeaker: (np: Record<string, string>) => void,
  key: string
) => {
  let clickedAt = 0;
  cy.intercept("POST", "**/api/devices/*/play").as("play");
  cy.get(`dialog.dlg button[aria-label="${label}"]`, { timeout: 30000 })
    .first()
    .then(($b) => {
      clickedAt = Date.now();
      cy.wrap($b).click();
    });
  // Accepted is not playing yet: the dock starts in "Wird gestartet".
  cy.get(dock).should("contain.text", "gestartet");
  cy.wait("@play", { timeout: 30000 }).then(({ request, response }) => {
    expect(response?.statusCode, `play: ${JSON.stringify(response?.body)}`).to.eq(202);
    sent = request.body;
  });
  // A speaker woken from standby may restore its power-on volume: hold it at 1.
  cy.request("PUT", api("/volume"), { level: 1 });
  cy.get(dock, { timeout: 60000 }).should("contain.text", "Spielt auf");
  cy.get('dialog.dlg [role="alert"]').should("not.exist");
  cy.then(() => {
    report[key] = Date.now() - clickedAt;
  });
  speakerNowPlaying().then((np) => {
    expect(np.state, `speaker ${JSON.stringify(np)}`).to.eq("PLAY_STATE");
    expectOnSpeaker(np);
  });
};

const playStation = (provider: "TuneIn" | "Radio-Browser", name: string, open = true) => {
  if (open) openBrowse();
  cy.get("dialog.dlg").within(() => {
    cy.contains(".rs-src label", provider).click();
    cy.get('input[type="search"]').clear().type(name);
  });
  playAndExpect(
    `${name} abspielen`,
    (np) => {
      expect(np.station || np.item, "station name on the speaker").to.eq(name);
      // Both providers play as LOCAL_INTERNET_RADIO: the stream location tells them apart.
      if (!open) expect(np.location, "the other provider's stream").not.to.eq(stationLocation);
      stationLocation = np.location;
    },
    open ? provider : `${provider}Restart`
  );
  cy.get(dock).should("contain.text", name);
};

/** Opens the server and every folder of `folders` in the play mode's DLNA source. */
const openDlna = (folders: string[]) => {
  openBrowse();
  cy.get("dialog.dlg").within(() => {
    cy.contains(".rs-src label", "DLNA").click();
    const open = `button[aria-label="${server} öffnen"]`;
    cy.get(open, { timeout: 30000 }).should("exist");
    // The network search re-renders the rows: open the server once it has ended.
    cy.get(".dsl-loading", { timeout: 30000 }).should("not.exist");
    cy.get(open).click();
    folders.forEach((title) =>
      cy.get(`button[aria-label="Ordner ${title} öffnen"]`, { timeout: 30000 }).click()
    );
  });
};

/** The case's body when its CYPRESS_HW_* value is set; without one, Mocha reports the case pending. */
const when = (ready: unknown, body: () => void) => (ready ? body : undefined);

(configured ? describe : describe.skip)("Play now from the browse entry on real hardware", () => {
  before(() => {
    cy.request(`${octUrl}/api/devices`).then(({ body }) => {
      const ip = body.devices.find((d: { device_id: string }) => d.device_id === deviceId)?.ip;
      if (!ip) throw new Error(`OCT does not list device ${deviceId}.`);
      speaker = `http://${ip}:8090`;
    });
    speakerNowPlaying().then((np) => {
      if (["PLAY_STATE", "BUFFERING_STATE"].includes(np.state)) {
        throw new Error(`Speaker plays ${np.source}: not starting over someone's playback.`);
      }
    });
    // Only write the volume when needed: a volume write can wake a speaker in standby.
    cy.request(api("/volume")).then(({ body }) => {
      if (body?.actual !== 1) cy.request("PUT", api("/volume"), { level: 1 });
    });
    cy.request(api("/volume")).its("body.actual").should("eq", 1);
    cy.then(() => cy.request(`${speaker}/presets`)).then(({ body }) => {
      presetsBefore = String(body);
    });
  });

  after(() => {
    // Standby through the card's power button, as a user would. A fresh page: a failed
    // within() can leave Cypress scoped to the closed dialog.
    cy.visit(`/?device=${encodeURIComponent(deviceId)}`);
    cy.get(`${card} .rp-power--on, ${card} .rp-power--off`, { timeout: 20000 }).should("exist");
    // cy.get would fail on a card already in standby: look without retrying
    cy.get(card).then(($card) => {
      const $on = $card.find(".rp-power--on");
      if ($on.length) cy.wrap($on).click();
    });
    cy.get(`${card} .rp-power--off`, { timeout: 20000 }).should("exist");
    cy.then(() => cy.request(`${speaker}/volume`))
      .its("body")
      .should("contain", "<actualvolume>1</actualvolume>");
    cy.then(() => cy.request(`${speaker}/presets`))
      .its("body")
      .should((body) => expect(String(body), "speaker presets unchanged").to.eq(presetsBefore));
    cy.then(() =>
      cy.writeFile(
        `../../.out/hw-play-now/play-now-${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
        report
      )
    );
  });

  it(
    "plays a TuneIn station from its row",
    when(tunein, () => {
      playStation("TuneIn", tunein);
    })
  );

  it(
    "plays a RadioBrowser station from its row",
    when(radiobrowser, () => {
      playStation("Radio-Browser", radiobrowser);
    })
  );

  it(
    "starts the station that already plays again, from the other provider and the same row",
    when(tunein && tunein === radiobrowser, () => {
      playStation("TuneIn", tunein);
      playStation("Radio-Browser", radiobrowser, false);
      // Same row again: the speaker plays exactly this item already.
      playAndExpect(
        `${radiobrowser} abspielen`,
        (np) => expect(np.location, "same stream").to.eq(stationLocation),
        "sameRowRestart"
      );
    })
  );

  it(
    "plays a DLNA track from its row",
    when(server && trackPath, () => {
      const parts = segments(trackPath);
      const title = parts.at(-1) ?? "";
      openDlna(parts.slice(0, -1));
      playAndExpect(
        `${title} abspielen`,
        (np) => {
          expect(np.source).to.eq("STORED_MUSIC");
          expect(np.track?.trim(), "track on the speaker").to.eq(title);
          expect(np.location, "location on the speaker").to.eq(`${sent.object_id} TRACK`);
        },
        "dlnaTrack"
      );
      cy.get(`dialog.dlg button[aria-label="${title} abspielen"]`)
        .closest("li")
        .should("have.attr", "data-play", "now");
    })
  );

  it(
    "plays a whole DLNA folder",
    when(server && folderPath, () => {
      const parts = segments(folderPath);
      const title = parts.at(-1) ?? "";
      openDlna(parts);
      playAndExpect(
        `Ganzen Ordner ${title} abspielen`,
        (np) => {
          expect(np.source).to.eq("STORED_MUSIC");
          expect(np.album, "album on the speaker").to.eq(title);
          expect(np.location, "location on the speaker").to.eq(sent.object_id);
        },
        "dlnaFolder"
      );
    })
  );
});
