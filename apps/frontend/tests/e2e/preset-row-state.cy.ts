/**
 * E2E: the state line of a preset row follows the speaker's live reports.
 *
 * The device event stream is stubbed: pushed events are served on the next reconnect of the EventSource
 * (every 500 ms), and GET now-playing answers the last pushed state, like the backend does. The hold and
 * timeout rules of useSettledPresetState run on cy.clock, so no test waits for real seconds.
 */
import { DEVICES, mockApi, visitDe } from "./support/wizardMocks";

const DEVICE = DEVICES[0]!;

const PRESETS = [1, 2].map((n) => ({
  id: n,
  device_id: DEVICE.device_id,
  preset_number: n,
  station_uuid: `u${n}`,
  station_name: n === 1 ? "SWR3" : "NDR 2",
  station_url: `http://s${n}.example/stream`,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
}));

const LOGO_BROKEN = "http://logos.example/broken.png";
const LOGO_NEW = "http://logos.example/new.svg";

/**
 * Mocks the card; returns `push` for stream events. `stream.down` answers the stream with 500, which makes the
 * browser give up (EventSource CLOSED) like after a server restart.
 */
function mockCard(initial: Record<string, unknown>, presets: object[] = PRESETS) {
  let nowPlaying = { ...initial };
  const queue: string[] = [];
  const stream = { down: false, failures: 0, requests: 0 };
  mockApi();
  cy.intercept("GET", "/api/zones", { statusCode: 200, body: [] });
  cy.intercept("GET", "/api/devices/*/now-playing", (req) =>
    req.reply({ statusCode: 200, body: nowPlaying })
  );
  cy.intercept("GET", "/api/devices/*/volume", {
    statusCode: 200,
    body: { actual: 40, target: 40, muted: false },
  });
  cy.intercept("GET", `/api/presets/${DEVICE.device_id}`, { statusCode: 200, body: presets });
  cy.intercept("POST", "/api/devices/*/key*", { statusCode: 200, body: {} }).as("key");
  cy.intercept("GET", "**/api/events/device-stream*", (req) => {
    stream.requests += 1;
    if (stream.down) {
      stream.failures += 1;
      req.reply({ statusCode: 500, body: "" });
      return;
    }
    req.reply({
      headers: { "Content-Type": "text/event-stream" },
      body: `retry: 500\n\n${queue.splice(0).join("")}`,
    });
  }).as("stream");
  const push = (type: string, data: Record<string, unknown>) => {
    if (type === "now_playing") nowPlaying = { ...data };
    queue.push(
      `event: ${type}\ndata: ${JSON.stringify({ device_id: DEVICE.device_id, ...data })}\n\n`
    );
  };
  /** Changes what GET now-playing answers, without a stream event (the speaker reports no change). */
  const answer = (data: Record<string, unknown>) => {
    nowPlaying = { ...data };
  };
  return { push, stream, answer };
}

const row = (n: number) => cy.get(`[data-testid="preset-${n}"]`);

/** Waits for two MessageChannel tasks: React commits renders and runs effects (timers) in such tasks. */
function flushReact() {
  for (let i = 0; i < 2; i++) {
    cy.window().then(
      (win) =>
        new Cypress.Promise<void>((resolve) => {
          const channel = new win.MessageChannel();
          channel.port1.onmessage = () => resolve();
          channel.port2.postMessage(0);
        })
    );
  }
}

/**
 * Advances the frozen clock once React has started its timers, then lets React commit what they changed:
 * a "still the same" check right after cy.tick would otherwise pass on the old DOM.
 */
function tick(ms: number) {
  flushReact();
  cy.tick(ms);
  flushReact();
}

function expectRow(n: number, state: "starting" | "playing" | "paused" | "idle") {
  const text = { starting: "Startet…", playing: "Läuft", paused: "Pausiert", idle: null }[state];
  for (const other of ["starting", "playing", "paused"] as const) {
    row(n).should(other === state ? "have.class" : "not.have.class", `pr--${other}`);
  }
  if (text) row(n).find(".pr-state").should("contain.text", text);
  else row(n).find(".pr-state").should("have.text", "");
}

describe("Preset row state", () => {
  beforeEach(() => {
    cy.viewport(390, 844);
  });

  it("never offers empty slots before the first presets answer", () => {
    // All six slots are set: any empty slot can only come from the time before the answer.
    const six = [1, 2, 3, 4, 5, 6].map((n) => ({ ...PRESETS[0], id: n, preset_number: n }));
    mockCard({ source: "STANDBY", state: "STOP_STATE" });
    cy.intercept("GET", `/api/presets/${DEVICE.device_id}`, {
      statusCode: 200,
      body: six,
      delay: 1500,
    }).as("presets");
    cy.visit(`/?device=${DEVICE.device_id}`, {
      onBeforeLoad(win) {
        win.localStorage.setItem("oct-lang", "de");
        // Records every empty slot the page ever renders, however briefly.
        const seen: string[] = [];
        Object.assign(win, { seenEmptySlots: seen });
        new win.MutationObserver(() => {
          win.document
            .querySelectorAll('[data-testid^="preset-empty-"]')
            .forEach((el) => seen.push(el.getAttribute("data-testid") ?? ""));
        }).observe(win.document, { childList: true, subtree: true });
      },
    });
    cy.get('[data-testid="loading-indicator"]').should("exist");
    cy.wait("@presets");
    cy.get('[data-testid="preset-6"]').should("contain.text", "SWR3");
    cy.get('[data-testid="loading-indicator"]').should("not.exist");
    cy.window().its("seenEmptySlots").should("have.length", 0);
  });

  it('holds "Startet…" until the speaker plays the pressed preset number, whatever the name', () => {
    const playing2 = { source: "INTERNET_RADIO", preset_number: 2, station_name: "NDR 2 HD" };
    const { push } = mockCard({
      source: "INTERNET_RADIO",
      state: "PLAY_STATE",
      station_name: "SWR3",
      preset_number: 1,
    });
    visitDe(`/?device=${DEVICE.device_id}`);
    expectRow(1, "playing");

    cy.get('[data-testid="preset-play-2"]').scrollIntoView().click();
    cy.wait("@key").its("request.url").should("include", "key=PRESET_2");
    expectRow(2, "starting");

    // The old preset still plays: its PLAY does not end the start of preset 2
    cy.then(() =>
      push("now_playing", {
        source: "INTERNET_RADIO",
        state: "PLAY_STATE",
        station_name: "SWR3",
        preset_number: 1,
        track: "Alt",
      })
    );
    cy.get(".np-track").should("contain.text", "Alt");
    expectRow(2, "starting");

    cy.then(() => push("now_playing", { ...playing2, state: "BUFFERING_STATE" }));
    cy.get(".np-station").should("have.text", "NDR 2 HD");
    expectRow(2, "starting");
    expectRow(1, "idle");

    cy.then(() => push("now_playing", { ...playing2, state: "PLAY_STATE", track: "Neu" }));
    cy.get(".np-track").should("contain.text", "Neu");
    expectRow(2, "playing");
  });

  it('shows "Pausiert" only after a stop of 3 s, but at once after a pause by the user', () => {
    const base = { source: "INTERNET_RADIO", station_name: "NDR 2", preset_number: 2 };
    const { push } = mockCard({ ...base, state: "PLAY_STATE", track: "t0" });
    visitDe(`/?device=${DEVICE.device_id}`);
    expectRow(2, "playing");
    cy.clock();

    const report = (state: string, track: string) => {
      cy.then(() => push("now_playing", { ...base, state, track }));
      cy.get(".np-track").should("contain.text", track);
    };

    // A restart (repeat, next track) passes STOP and BUFFERING within 3 s
    report("STOP_STATE", "t1");
    tick(1000);
    expectRow(2, "playing");
    report("BUFFERING_STATE", "t2");
    expectRow(2, "playing");
    report("PLAY_STATE", "t3");
    tick(5000);
    expectRow(2, "playing");

    report("STOP_STATE", "t4");
    tick(2900);
    expectRow(2, "playing");
    tick(100);
    expectRow(2, "paused");

    report("PLAY_STATE", "t5");
    expectRow(2, "playing");
    cy.get('[data-testid="preset-play-2"]').click();
    cy.wait("@key").its("request.url").should("include", "key=PLAY_PAUSE");
    report("PAUSE_STATE", "t6");
    expectRow(2, "paused");
  });

  it('ends "Startet…" after 20 s without PLAY', () => {
    mockCard({ source: "AUX", state: "PLAY_STATE" });
    visitDe(`/?device=${DEVICE.device_id}`);
    expectRow(2, "idle");
    cy.clock();

    cy.get('[data-testid="preset-play-2"]').scrollIntoView().click();
    cy.wait("@key");
    expectRow(2, "starting");
    tick(19900);
    expectRow(2, "starting");
    tick(100);
    expectRow(2, "idle");
    cy.get('[data-testid="preset-play-2"]').should("not.have.attr", "aria-busy");
  });

  it("does not keep a replaced preset marked as playing: a click starts the new station", () => {
    const swr3 = { source: "LOCAL_INTERNET_RADIO", state: "PLAY_STATE", station_name: "SWR3" };
    const { answer } = mockCard({ ...swr3, preset_number: 1 });
    cy.intercept("POST", "/api/presets/set", (req) => {
      // SWR3 still plays, but no slot holds it any more: the backend now matches no slot
      answer({ ...swr3, preset_number: null });
      req.reply({
        statusCode: 201,
        body: { ...PRESETS[0], station_name: "Neu", station_url: "https://neu.example/live.mp3" },
      });
    }).as("save");
    visitDe(`/?device=${DEVICE.device_id}`);
    expectRow(1, "playing");

    cy.get('[data-testid="preset-change-1"]').click({ force: true });
    cy.get("dialog.dlg", { timeout: 10000 }).should("be.visible");
    cy.get('[data-test="manual-stream-mode"]').click();
    cy.get('[data-test="manual-stream-url"]').clear().type("https://neu.example/live.mp3");
    cy.get('[data-test="manual-station-name"]').clear().type("Neu");
    cy.get(".rs-submit").click();
    cy.wait("@save");
    cy.get("dialog.dlg").should("not.exist");

    row(1).should("contain.text", "Neu");
    expectRow(1, "idle");
    cy.get('[data-testid="preset-play-1"]').scrollIntoView().click();
    cy.wait("@key").its("request.url").should("include", "key=PRESET_1");
  });

  it("unmarks a replaced playing preset at once, before now playing answers again", () => {
    const swr3 = { source: "LOCAL_INTERNET_RADIO", state: "PLAY_STATE", station_name: "SWR3" };
    mockCard({ ...swr3, preset_number: 1 });
    cy.intercept("POST", "/api/presets/set", {
      statusCode: 201,
      body: { ...PRESETS[0], station_name: "Neu", station_url: "https://neu.example/live.mp3" },
    }).as("save");
    visitDe(`/?device=${DEVICE.device_id}`);
    expectRow(1, "playing");
    // From now on now playing answers late: only the page itself can unmark the replaced row
    cy.intercept("GET", "/api/devices/*/now-playing", {
      statusCode: 200,
      body: { ...swr3, preset_number: null },
      delay: 15000,
    });

    cy.get('[data-testid="preset-change-1"]').click({ force: true });
    cy.get("dialog.dlg", { timeout: 10000 }).should("be.visible");
    cy.get('[data-test="manual-stream-mode"]').click();
    cy.get('[data-test="manual-stream-url"]').clear().type("https://neu.example/live.mp3");
    cy.get('[data-test="manual-station-name"]').clear().type("Neu");
    cy.get(".rs-submit").click();
    cy.wait("@save");

    row(1).should("contain.text", "Neu");
    expectRow(1, "idle");
    cy.get('[data-testid="preset-play-1"]').scrollIntoView().click();
    cy.wait("@key").its("request.url").should("include", "key=PRESET_1");
  });

  it("keeps the open dialog's tab and input when a presets event arrives", () => {
    const { push } = mockCard({ source: "STANDBY" });
    cy.intercept("GET", `/api/presets/${DEVICE.device_id}`, { body: PRESETS }).as("presets");
    visitDe(`/?device=${DEVICE.device_id}`);
    // Open after the page's own preset load, so only the pushed event can reset the dialog
    cy.wait("@presets");
    cy.get('[data-testid="preset-change-1"]', { timeout: 10000 }).click({ force: true });
    cy.get("dialog.dlg", { timeout: 10000 }).should("be.visible");
    cy.get('[data-test="manual-stream-mode"]').click();
    cy.get('[data-test="manual-stream-url"]').clear().type("https://typed.example/live.mp3");

    cy.then(() =>
      push("presets", { presets: [{ ...PRESETS[0], station_name: "SWR3 Neu" }, PRESETS[1]] })
    );
    // The pushed list reached the page: the row behind the dialog shows the new name
    row(1).should("contain.text", "SWR3 Neu");

    cy.get('[data-test="manual-stream-mode"]').should("have.attr", "aria-pressed", "true");
    cy.get('[data-test="manual-stream-url"]').should(
      "have.value",
      "https://typed.example/live.mp3"
    );
  });

  it("shows a new logo from a presets event without reload, also after a broken one", () => {
    cy.intercept("GET", LOGO_BROKEN, { statusCode: 404, body: "" });
    cy.intercept("GET", LOGO_NEW, {
      headers: { "Content-Type": "image/svg+xml" },
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="red"/></svg>',
    });
    const withBroken = [{ ...PRESETS[0]!, station_favicon: LOGO_BROKEN }, PRESETS[1]!];
    const { push } = mockCard(
      { source: "INTERNET_RADIO", state: "PLAY_STATE", station_name: "NDR 2", preset_number: 2 },
      withBroken
    );
    visitDe(`/?device=${DEVICE.device_id}`);
    row(1).find(".pb-avatar").should("be.visible");
    row(1).find("img").should("not.exist");
    cy.window().then((win) => {
      (win as unknown as { noReload: boolean }).noReload = true;
      push("presets", { presets: [{ ...PRESETS[0], station_favicon: LOGO_NEW }, PRESETS[1]] });
    });

    row(1)
      .find("img.pb-favicon", { timeout: 10000 })
      .should("have.attr", "src", LOGO_NEW)
      .and(($img) => expect(($img[0] as HTMLImageElement).naturalWidth).to.be.greaterThan(0));
    row(1).find(".pb-avatar").should("not.exist");
    cy.window().its("noReload").should("equal", true);
  });

  it("reopens the event stream after the browser gave up (server restart)", () => {
    const { push, stream } = mockCard({
      source: "INTERNET_RADIO",
      state: "PLAY_STATE",
      station_name: "SWR3",
      preset_number: 1,
    });
    stream.down = true;
    visitDe(`/?device=${DEVICE.device_id}`);
    cy.wait("@stream").its("response.statusCode").should("equal", 500);
    expectRow(1, "playing");

    cy.then(() => {
      stream.down = false;
      push("now_playing", {
        source: "INTERNET_RADIO",
        state: "PLAY_STATE",
        station_name: "NDR 2",
        preset_number: 2,
      });
    });
    // The app opens a new EventSource 3 s after the close; the browser alone would not
    cy.get(".np-station", { timeout: 10000 }).should("have.text", "NDR 2");
    expectRow(2, "playing");
    expectRow(1, "idle");
  });

  it("reopens a closed event stream at once when the tab becomes visible", () => {
    const { push, stream } = mockCard({
      source: "INTERNET_RADIO",
      state: "PLAY_STATE",
      station_name: "SWR3",
      preset_number: 1,
    });
    visitDe(`/?device=${DEVICE.device_id}`);
    expectRow(1, "playing");
    // Frozen timers: the 3 s reconnect never fires, only the visibility change can reopen the stream
    cy.clock();
    cy.then(() => {
      stream.down = true;
    });
    cy.wrap(stream, { timeout: 10000 }).its("failures").should("equal", 1);
    let requestsAtClose = 0;
    cy.then(() => {
      requestsAtClose = stream.requests;
      stream.down = false;
      push("now_playing", {
        source: "INTERNET_RADIO",
        state: "PLAY_STATE",
        station_name: "NDR 2",
        preset_number: 2,
      });
    });
    // The browser gave up: without the visibility change nothing reopens the stream
    cy.wait(1500);
    cy.then(() => expect(stream.requests).to.equal(requestsAtClose));
    cy.get(".np-station").should("have.text", "SWR3");

    cy.document().then((doc) => {
      expect(doc.visibilityState).to.equal("visible");
      doc.dispatchEvent(new doc.defaultView!.Event("visibilitychange"));
    });
    cy.get(".np-station", { timeout: 10000 }).should("have.text", "NDR 2");
    expectRow(2, "playing");
  });
});
