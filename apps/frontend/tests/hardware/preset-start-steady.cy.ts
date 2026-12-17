/**
 * Real hardware: a preset start shows "starting" and then "playing" only, without idle or paused
 * in between (no flicker while the speaker buffers or restarts the track). "playing" may show only
 * after the speaker reported BUFFERING for the start: a DLNA preset sends an early PLAY before it
 * (measured on an ST10, 2026-12-09), so run it once with a DLNA preset too.
 *
 * Local only (cypress.hardware.config.ts, npm run test:hw); skips without CYPRESS_OCT_URL,
 * CYPRESS_HW_DEVICE_ID and CYPRESS_HW_PRESET. Sets the speaker volume to 1 first and pauses at the end.
 */
const octUrl = String(Cypress.expose("octUrl") ?? "").replace(/\/$/, "");
const deviceId = String(Cypress.expose("deviceId") ?? "");
const preset = Number(Cypress.expose("preset"));
const configured = !!octUrl && !!deviceId && preset >= 1 && preset <= 6;

const SAMPLE_MS = 200;
const OBSERVE_MS = 30000;
const ROW_STATES = ["playing", "paused", "starting", "buffering", "failed", "saving"];

const api = (path: string) => `${octUrl}/api/devices/${encodeURIComponent(deviceId)}${path}`;
const rowState = (row: Element | null) =>
  ROW_STATES.find((s) => row?.classList.contains(`pr--${s}`)) ?? "idle";
const rowSelector = `[data-testid="preset-${preset}"]`;

(configured ? describe : describe.skip)("Preset start on real hardware", () => {
  before(() => {
    cy.request("PUT", api("/volume"), { level: 1 });
    cy.wait(1000);
    cy.request(api("/volume")).then(({ body }) => {
      if (body?.actual !== 1) {
        throw new Error(`Speaker volume reads ${body?.actual}, not 1: aborting before playback.`);
      }
    });
  });

  after(() => {
    cy.request("POST", api("/key?key=PAUSE&state=both"));
  });

  it("shows starting, buffering, then playing, and nothing else", () => {
    cy.visit(`/?device=${encodeURIComponent(deviceId)}`);
    cy.get(rowSelector, { timeout: 20000 }).should("exist");

    // A playing or paused row would toggle instead of start; switching the source for the
    // tester is not this test's call, so it stops and asks for another preset.
    cy.get(rowSelector).then((row) => {
      const state = rowState(row[0] ?? null);
      if (state !== "idle") {
        throw new Error(`Preset row is "${state}": choose a preset that is not the current one`);
      }
    });

    const samples: string[] = [];
    // The speaker's states as OCT relays them, and when the row first showed "playing".
    const states: { at: number; state: string }[] = [];
    let clickedAt = 0;
    let playingAt = 0;
    cy.window().then((win) => {
      const stream = new win.EventSource(`${octUrl}/api/events/device-stream`);
      stream.addEventListener("now_playing", (e) => {
        const data = JSON.parse((e as MessageEvent<string>).data);
        if (data.device_id === deviceId) states.push({ at: Date.now(), state: data.state });
      });
      cy.get(`[data-testid="preset-play-${preset}"]`)
        .scrollIntoView()
        .click()
        .then(() => {
          clickedAt = Date.now();
          const read = () => {
            const state = rowState(win.document.querySelector(rowSelector));
            if (state === "playing" && !playingAt) playingAt = Date.now();
            samples.push(state);
          };
          read();
          const timer = win.setInterval(read, SAMPLE_MS);
          // observed until enough samples are in; the sampler above is the clock
          cy.wrap(samples, { timeout: OBSERVE_MS + 10000 })
            .should("have.length.gte", OBSERVE_MS / SAMPLE_MS)
            .then(() => {
              win.clearInterval(timer);
              stream.close();
            });
        });
    });

    cy.then(() => {
      const seen = samples.filter((s, i) => s !== samples[i - 1]);
      cy.log(`row states: ${seen.join(" -> ")} (${samples.length} samples)`);
      expect(seen.join(" "), "observed row states").to.match(/^(starting )?(buffering )?playing$/);
      const since = states.filter((s) => s.at >= clickedAt);
      cy.log(`speaker: ${since.map((s) => `${s.at - clickedAt} ms ${s.state}`).join(", ")}`);
      cy.log(`row playing after ${playingAt - clickedAt} ms`);
      const buffering = since.find((s) => s.state === "BUFFERING_STATE");
      if (!buffering) throw new Error("The speaker reported no BUFFERING after the click.");
      expect(playingAt, "row shows playing only after the BUFFERING").to.be.gte(buffering.at);
    });
  });
});
