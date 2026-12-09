/**
 * Real hardware: every preset kind (radio HLS, radio MP3, DLNA folder, DLNA track, unsupported
 * format) is started from its preset row; the speaker's now-playing (read through OCT) and the UI
 * agree on source, item and play state within a time limit. The first playable DLNA kind is
 * also paused and resumed through the card's transport key (a live radio stream cannot pause:
 * the speaker reports STOP_STATE); the run ends in standby. Reports the start latency per
 * preset (click -> row "playing") to the log and to a JSON file.
 *
 * Local only (cypress.hardware.config.ts, npm run test:hw); skips without CYPRESS_OCT_URL,
 * CYPRESS_HW_DEVICE_ID and CYPRESS_HW_PRESET_KINDS, a comma list of kind:slot, kind one of
 * hls, mp3, dlna-folder, dlna-track, unsupported, e.g. "hls:6,mp3:2,dlna-folder:1,unsupported:4".
 * The presets must already be set up; kinds missing from the list are skipped. The speaker has
 * to be idle. Sets the volume to 1 (again after every start, a woken speaker restores its
 * power-on volume), plays the presets and switches to standby at the end.
 */
export {};

const octUrl = String(Cypress.expose("octUrl") ?? "").replace(/\/$/, "");
const deviceId = String(Cypress.expose("deviceId") ?? "");
const KINDS = ["hls", "mp3", "dlna-folder", "dlna-track", "unsupported"] as const;
type Kind = (typeof KINDS)[number];
const slots = new Map<string, number>(
  String(Cypress.expose("presetKinds") ?? "")
    .split(",")
    .map((p) => p.trim().split(":"))
    .filter(([k, s]) => k && Number(s) >= 1 && Number(s) <= 6)
    .map(([k = "", s]): [string, number] => [k, Number(s)])
);
const configured = !!octUrl && !!deviceId && slots.size > 0;

const api = (path: string) => `${octUrl}/api/devices/${encodeURIComponent(deviceId)}${path}`;
const card = '[data-test="device-card"]';
const EXPECTED_SOURCE: Record<Kind, string> = {
  hls: "LOCAL_INTERNET_RADIO",
  mp3: "LOCAL_INTERNET_RADIO",
  "dlna-folder": "STORED_MUSIC",
  "dlna-track": "STORED_MUSIC",
  unsupported: "",
};

interface NowPlaying {
  source?: string;
  state?: string;
  preset_number?: number | null;
}
const report: { kind: string; slot: number; outcome: string; latencyMs: number }[] = [];
let pauseTested = false;

/** Polls now-playing once a second until `ok` holds, then runs `then` with the body. */
function waitNowPlaying(
  ok: (np: NowPlaying) => boolean,
  label: string,
  triesLeft: number,
  then: (np: NowPlaying) => void = () => {}
) {
  cy.request(api("/now-playing")).then(({ body }) => {
    if (ok(body)) return then(body);
    expect(triesLeft, `${label}: speaker reports ${body?.source} ${body?.state}`).to.be.greaterThan(
      0
    );
    cy.wait(1000);
    waitNowPlaying(ok, label, triesLeft - 1, then);
  });
}

const setVolumeOne = () => cy.request("PUT", api("/volume"), { level: 1 });

(configured ? describe : describe.skip)("Preset kinds on real hardware", () => {
  before(() => {
    cy.request(api("/now-playing")).then(({ body }) => {
      if (["PLAY_STATE", "BUFFERING_STATE"].includes(body?.state)) {
        throw new Error(`Speaker plays ${body.source}: not starting over someone's playback.`);
      }
    });
    setVolumeOne();
    cy.wait(1000);
    cy.request(api("/volume")).then(({ body }) => {
      if (body?.actual !== 1) {
        throw new Error(`Speaker volume reads ${body?.actual}, not 1: aborting before playback.`);
      }
    });
  });

  after(() => {
    // Standby through the card's power button, as a user would. No volume write here: it could
    // wake the speaker again. Cypress blanks the page before every test, also a skipped kind at
    // the end, so open the card again first; the power button may already show "off".
    cy.visit(`/?device=${encodeURIComponent(deviceId)}`);
    cy.get(card, { timeout: 20000 }).then(($card) => {
      const on = $card.find(".rp-power--on");
      if (on.length) cy.wrap(on).click();
    });
    cy.get(`${card} .rp-power--off`, { timeout: 20000 }).should("exist");
    waitNowPlaying((np) => np.source === "STANDBY", "standby", 20);
    cy.then(() =>
      cy.writeFile(
        `../../.out/state-sync-gap-report/preset-kinds-${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
        report
      )
    );
  });

  for (const kind of KINDS) {
    const slot = slots.get(kind);
    if (!slot) {
      // A kind without a slot in CYPRESS_HW_PRESET_KINDS is reported pending instead of passing.
      it.skip(`starts ${kind} (not in CYPRESS_HW_PRESET_KINDS)`);
      continue;
    }
    const row = `[data-testid="preset-${slot}"]`;

    it(`starts ${kind} from preset ${slot}`, () => {
      cy.visit(`/?device=${encodeURIComponent(deviceId)}`);
      cy.get(row, { timeout: 20000 }).should("exist").and("not.have.class", "pr--playing");

      let clickedAt = 0;
      cy.get(`[data-testid="preset-play-${slot}"]`)
        .scrollIntoView()
        .click()
        .then(() => {
          clickedAt = Date.now();
        });
      setVolumeOne(); // a woken speaker restores its power-on volume

      if (kind === "unsupported") {
        cy.get(`${row}.pr--failed, [data-testid="source-error"]`, { timeout: 60000 })
          .should("exist")
          .then(() => {
            const latencyMs = Date.now() - clickedAt;
            cy.log(`${kind}: failure shown after ${latencyMs} ms`);
            report.push({ kind, slot, outcome: "failed", latencyMs });
          });
        cy.request(api("/now-playing")).then(({ body }) => {
          expect(body?.state, "speaker state after unsupported format").not.to.eq("PLAY_STATE");
        });
        return;
      }

      cy.get(`${row}.pr--playing`, { timeout: 60000 })
        .should("exist")
        .then(() => {
          const latencyMs = Date.now() - clickedAt;
          cy.log(`${kind}: playing after ${latencyMs} ms`);
          report.push({ kind, slot, outcome: "playing", latencyMs });
        });
      waitNowPlaying(
        (np) => np.state === "PLAY_STATE",
        kind,
        60,
        (np) => {
          expect(np.source, "now-playing source").to.eq(EXPECTED_SOURCE[kind]);
          if (np.preset_number != null) expect(np.preset_number).to.eq(slot);
        }
      );
      cy.get(card)
        .find(".np-station, .np-track")
        .should(($e) => expect($e.text().trim(), "now-playing text in the card").not.to.be.empty);

      // A live radio stream cannot pause (the speaker reports STOP_STATE): pause a DLNA kind.
      if (pauseTested || !kind.startsWith("dlna")) return;
      pauseTested = true;
      cy.get(`${card} [data-test="dv-PLAY_PAUSE"]`).should("be.enabled").click();
      waitNowPlaying((np) => np.state === "PAUSE_STATE", "pause", 5);
      cy.get(`${row}.pr--paused`, { timeout: 5000 }).should("exist");
      cy.get(`${card} [data-test="dv-PLAY_PAUSE"]`).click();
      waitNowPlaying((np) => np.state === "PLAY_STATE", "resume", 5);
      cy.get(`${row}.pr--playing`, { timeout: 5000 }).should("exist");
    });
  }
});
