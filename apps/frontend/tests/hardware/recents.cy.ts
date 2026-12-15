/**
 * Real hardware: after playing preset A, then B, then A again, the speaker and OCT list A once
 * and on top, B below it, no item twice (GAP-16/17, re-test guide T11).
 *
 * Local only (cypress.hardware.config.ts, npm run test:hw); skips without CYPRESS_OCT_URL and
 * CYPRESS_HW_DEVICE_ID. Needs two filled radio presets and the speaker paired with this test
 * OCT (its margeURL names the test OCT; otherwise its recents go to another server and the
 * spec stops). Changes on the speaker: volume 1, plays two presets, standby at the end.
 */
import { pollUntil } from "./poll";

const octUrl = String(Cypress.expose("octUrl") ?? "").replace(/\/$/, "");
const deviceId = String(Cypress.expose("deviceId") ?? "");
const device = `${octUrl}/api/devices/${encodeURIComponent(deviceId)}`;
const card = '[data-test="device-card"]';

// attribute on the speaker (location="..."), element in OCT's Marge answer (<location>...)
const locations = (xml: string) =>
  [...xml.matchAll(/(?:\blocation="|<location>)([^"<]*)/g)].map((m) => m[1]);

/** The speaker's own /now_playing (OCT's now-playing reports a location for DLNA only). */
function waitForLocation(ip: string, location: string) {
  pollUntil(
    () => cy.request(`http://${ip}:8090/now_playing`).then(({ body }) => String(body)),
    (xml) => xml.includes("PLAY_STATE") && locations(xml).includes(location),
    location,
    30,
    1000
  );
}

/** Volume 1 right after a start: the firmware raises the volume when it wakes. */
function play(ip: string, slot: number, location: string) {
  cy.get(`[data-testid="preset-play-${slot}"]`).click();
  cy.request("PUT", `${device}/volume`, { level: 1 });
  waitForLocation(ip, location);
  cy.request("PUT", `${device}/volume`, { level: 1 });
}

(octUrl && deviceId ? describe : describe.skip)("Recents on real hardware", () => {
  let ip = "";
  let account = "";
  let slots: { slot: number; location: string }[] = [];

  before(() => {
    cy.request(device).then(({ body }) => {
      ip = body.ip;
      cy.request(`http://${ip}:8090/info`).then(({ body: info }) => {
        const marge = /<margeURL>([^<]*)/.exec(String(info))?.[1] ?? "";
        account = /<margeAccountUUID>([^<]*)/.exec(String(info))?.[1] ?? "";
        if (!marge.includes(new URL(octUrl).host)) {
          throw new Error(`Speaker reports to ${marge}, not this OCT: pair it first (T06).`);
        }
      });
      cy.request(`http://${ip}:8090/presets`).then(({ body: xml }) => {
        slots = [...String(xml).matchAll(/<preset id="(\d)"[\s\S]*?location="([^"]*)"/g)]
          .map((m) => ({ slot: Number(m[1]), location: m[2] ?? "" }))
          .slice(0, 2);
        expect(slots, "filled presets on the speaker").to.have.lengthOf(2);
      });
    });
    cy.request(`${device}/now-playing`).then(({ body }) => {
      if (body?.state === "PLAY_STATE") throw new Error("Speaker plays: not interrupting it.");
    });
    cy.request("PUT", `${device}/volume`, { level: 1 });
  });

  after(() => {
    // cy.get would fail on a card already in standby: look without retrying
    cy.get(card).then(($card) => {
      const $on = $card.find(".rp-power--on");
      if ($on.length) cy.wrap($on).click();
    });
    cy.get(`${card} .rp-power--off`, { timeout: 20000 }).should("exist");
  });

  it("lists the last item once and on top", () => {
    cy.visit(`/?device=${encodeURIComponent(deviceId)}`);
    cy.get('[data-testid="preset-list"]', { timeout: 20000 }).should("exist");
    const [a, b] = slots;
    if (!a || !b) throw new Error("needs two radio presets on the speaker");
    play(ip, a.slot, a.location);
    play(ip, b.slot, b.location);
    play(ip, a.slot, a.location);

    // OCT side: the Marge path the speaker itself reads its recents back from
    const octRecents = `${octUrl}/streaming/account/${account}/device/${deviceId}/recents`;
    // the speaker posts its recent to OCT a moment after the start
    pollUntil(
      () => cy.request(octRecents).then(({ body }) => locations(String(body))),
      (list) => list[0] === a.location && list[1] === b.location,
      "the recents at OCT",
      15,
      1000
    );
    for (const url of [`http://${ip}:8090/recents`, octRecents]) {
      cy.request(url).then(({ body }) => {
        const list = locations(String(body));
        expect(list[0], `${url}: newest`).to.eq(a.location);
        expect(list[1], `${url}: second`).to.eq(b.location);
        expect(new Set(list).size, `${url}: no item twice`).to.eq(list.length);
        expect(list.length, `${url}: at most 50`).to.be.at.most(50);
      });
    }
  });
});
