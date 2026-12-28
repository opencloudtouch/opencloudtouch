/**
 * Layout of the play dialog that jsdom cannot show (UI audit, package W2, and finding F-01 of
 * docs/testing/RELEASE_3.0.0_FINDINGS.md). Mocked API, no server needed.
 *
 * Run: npm run test:pw
 */
import { expect, test, type Locator, type Page } from "@playwright/test";

const LOCALES = ["en", "de", "fr", "it", "es", "nl", "pt-BR", "ja", "pl", "sv"];
const DEVICE = {
  id: 1,
  device_id: "AABBCC000000",
  name: "Wohnzimmer",
  model: "SoundTouch 20",
  ip: "192.0.2.10",
  mac_address: "AABBCC000000",
  firmware_version: "27.0.6",
  setup_status: "configured",
};

const problem = (status: number, code: string) => ({
  status,
  contentType: "application/problem+json",
  body: JSON.stringify({ type: "x", title: "x", status, detail: "x", code }),
});

type Answers = Record<string, { json?: unknown; status?: number; body?: string }>;

/** Opens the devices page with a mocked API; `answers` by the end of the path. */
async function open(page: Page, locale: string, answers: Answers = {}) {
  await page.route(/\/(api|health)(\/|$)/, (route) => {
    const path = new URL(route.request().url()).pathname;
    const own = Object.entries(answers).find(([end]) => path.endsWith(end));
    if (own) return route.fulfill(own[1]);
    if (path === "/api/devices") return route.fulfill({ json: { count: 1, devices: [DEVICE] } });
    if (path.endsWith("/now-playing"))
      return route.fulfill({ json: { source: "STANDBY", state: "STOP_STATE" } });
    if (path.endsWith("/volume"))
      return route.fulfill({ json: { actual: 20, target: 20, muted: false } });
    if (path === "/api/zones" || path.startsWith("/api/presets/"))
      return route.fulfill({ json: [] });
    if (path.startsWith("/api/events/"))
      return route.fulfill({ contentType: "text/event-stream", body: "retry: 60000\n\n" });
    return route.fulfill({ status: 404, json: { detail: "not mocked" } });
  });
  await page.addInitScript((lang) => localStorage.setItem("oct-lang", lang), locale);
  await page.goto(`/?device=${DEVICE.device_id}`);
}
const openPlayDialog = (page: Page) => page.locator(".dv-sec-acts .btn").first().click();

/** How far text and icons of a control leave its frame, and its size. */
const measure = (button: Locator) =>
  button.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(el);
    const parts = [
      ...range.getClientRects(),
      ...[...el.children].map((c) => c.getBoundingClientRect()),
    ];
    const over = parts.map((r) => Math.max(box.left - r.left, r.right - box.right));
    return { over: Math.max(...over), width: box.width, height: box.height, right: box.right };
  });

test.describe("F-01: the retry button of a failed start", () => {
  for (const locale of LOCALES)
    test(`keeps its content inside its frame (${locale})`, async ({ page }) => {
      await open(page, locale, { "/play": problem(502, "speaker_not_set_up") });
      await openPlayDialog(page);
      await page.locator('[data-test="manual-stream-mode"]').press("Space");
      await page.locator('[data-test="manual-stream-url"]').fill("http://radio.example/live");
      await page.locator(".rs-manual .btn-primary").click();
      const retry = page.locator(".rs-dock [role=alert] .btn");
      for (const width of [320, 360, 402, 600, 768]) {
        await page.setViewportSize({ width, height: 800 });
        const { over, ...box } = await measure(retry);
        expect(over, `${width}px: content past the frame`).toBeLessThanOrEqual(0);
        expect(Math.min(box.width, box.height), `${width}px: target`).toBeGreaterThanOrEqual(44);
        expect(box.right, `${width}px: inside the screen`).toBeLessThanOrEqual(width);
      }
    });
});

const SERVER = { server_id: "n", name: "Nas", state: "ready", discovered: true, host: null };
const BROWSE_PAGE = {
  server_id: "n",
  object_id: "0",
  items: Array.from({ length: 40 }, (_, i) => ({
    id: `t${i}`,
    parent_id: "0",
    title: `Track ${i}`,
    is_container: false,
  })),
  starting_index: 0,
  number_returned: 40,
  total_matches: 40,
  next_index: 40,
  has_more: false,
};
const DLNA: Answers = {
  "/api/dlna/native": {
    json: {
      servers: [SERVER, { ...SERVER, server_id: "h", name: "TV" }],
      migration_failed: false,
      migration_reason: null,
    },
  },
  "/api/dlna/search-settings": {
    json: [{ server_id: "h", name: "TV", hidden: true, state: "ok", enabled: true }],
  },
  "/browse": { json: BROWSE_PAGE },
};
const STATIONS: Answers = {
  "/api/radio/search": {
    json: {
      stations: Array.from({ length: 10 }, (_, i) => ({
        uuid: `s${i}`,
        name: `Radio ${i}`,
        country: "Germany",
      })),
      has_more: false,
    },
  },
};
const openMediaServers = async (page: Page) => {
  await openPlayDialog(page);
  await page.locator('[data-test="dlna-mode"]').press("Space");
  await expect(page.locator(".dsl-row")).toHaveCount(1);
};

test("the sticky filter never covers the focused row (UA-020)", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await open(page, "en", DLNA);
  await openMediaServers(page);
  await page.getByRole("button", { name: "Open Nas" }).click();
  const filter = page.locator(".dlb-filter");
  await page.locator(".dlb-row button").last().focus();
  await expect(filter).toHaveCSS("position", "sticky");
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press("Shift+Tab");
    const gap = await filter.evaluate(
      (el) =>
        document.activeElement!.getBoundingClientRect().top - el.getBoundingClientRect().bottom
    );
    expect(gap, `stop ${i}`).toBeGreaterThanOrEqual(0);
  }
});

test("a scope of two lines keeps clear of the line under it with large text (UA-147)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await open(page, "de", DLNA);
  await openPlayDialog(page);
  await page.locator('[data-test="dlna-mode"]').press("Space");
  await page.locator(".dsl-row button").first().click();
  const chosen = page.locator('.dlb-filter button[aria-pressed="true"]');
  await expect(chosen).toBeVisible();
  for (const percent of [100, 125, 150, 200]) {
    const room = await chosen.evaluate((button, size) => {
      document.documentElement.style.fontSize = `${size}%`;
      const text = document.createRange();
      text.selectNodeContents(button);
      return button.getBoundingClientRect().bottom - text.getBoundingClientRect().bottom;
    }, percent);
    // the line lies 7 to 9 px above the edge
    expect(room, `font size ${percent} %`).toBeGreaterThan(9);
  }
});

test("nothing of the list shows above the sticky filter (F-02)", async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 740 });
  const folder = { id: "f", parent_id: "0", title: "Mixed", is_container: true };
  await open(page, "en", {
    ...DLNA,
    "/browse": {
      json: { ...BROWSE_PAGE, items: [folder, ...BROWSE_PAGE.items], total_matches: 41 },
    },
    "/first-child-audio": {
      json: { first_child_is_audio: false, first_child_is_container: true },
    },
  });
  await openMediaServers(page);
  await page.getByRole("button", { name: "Open Nas" }).click();
  const scroller = page.locator(".rs-dlna");
  /** From the divider to the search field: its distance, and what is on top in each pixel row. */
  const head = (scrollTop: number) =>
    scroller.evaluate((el, top) => {
      el.scrollTop = top;
      const edge = el.getBoundingClientRect().top + el.clientTop;
      const field = el.querySelector(".dlb-filter input")!.getBoundingClientRect();
      const foreign: number[] = [];
      for (let y = Math.ceil(edge); y < field.top; y++)
        if (!document.elementFromPoint(field.left + 60, y)?.closest(".dlb-filter"))
          foreign.push(y - edge);
      return { distance: field.top - edge, foreign };
    }, scrollTop);
  const check = async (state: string) => {
    await expect(page.locator(".dlb-filter")).toHaveCSS("position", "sticky");
    for (const shift of [0, 0.25, 0.5, 0.75])
      for (const top of [120, 333.5, 700]) {
        await page.locator(".rs-bar").evaluate((el, px) => (el.style.marginTop = `${px}px`), shift);
        const { distance, foreign } = await head(top);
        expect(foreign, `${state}, ${shift}/${top}: rows above the field`).toEqual([]);
        expect(distance, `${state}, ${shift}/${top}: field under the divider`).toBeCloseTo(8, 0);
      }
    return (await head(0)).distance;
  };
  const before = await check("folder");
  // A warning above the list comes and goes. With a :has() rule for the top space WebKit kept the
  // state without the warning, which then stuck to the divider.
  await head(0);
  await page.getByRole("button", { name: /Mixed/ }).nth(1).click();
  const warning = page.locator(".dlp > .wz-status");
  await expect(warning).toBeVisible();
  await head(0);
  const space = await warning.evaluate((el) => {
    const pane = el.closest(".rs-dlna")!;
    return el.getBoundingClientRect().top - pane.getBoundingClientRect().top - pane.clientTop;
  });
  expect(space, "space above the warning").toBeCloseTo(16, 0);
  await page.getByRole("button", { name: "Choose something else" }).click();
  await expect(warning).toHaveCount(0);
  expect(await check("after the warning")).toBe(before);
});

test("hidden labels do not lengthen the scroll area of the dialog", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await open(page, "de", STATIONS);
  await openPlayDialog(page);
  await page.locator(".rs-search").fill("radio");
  await expect(page.locator(".rs-item")).toHaveCount(10);
  const extra = await page
    .locator(".dlg-overlay")
    .evaluate((el) => el.scrollHeight - el.clientHeight);
  expect(extra).toBeLessThanOrEqual(1);
});

test("links in the media server list look like links and are 44 px high (UA-049)", async ({
  page,
}) => {
  await open(page, "en", DLNA);
  await openMediaServers(page);
  const link = page.getByRole("link", { name: "Show in settings" });
  await expect(link).toHaveCSS("text-decoration-line", "underline");
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test("one Escape closes only the confirmation over the dialog (UA-050)", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await open(page, "en", DLNA);
  await openMediaServers(page);
  await page.getByRole("button", { name: "Remove Nas" }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  // the small dialog has its own size, not that of the dialog behind it
  const panel = await page.locator("dialog[role=alertdialog] .dlg-panel").boundingBox();
  expect(panel!.height).toBeLessThan(400);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove Nas" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("forced colours keep the chosen search type and the saved station (UA-010, UA-175)", async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: "active" });
  await open(page, "en", {
    ...STATIONS,
    [`/api/presets/${DEVICE.device_id}`]: {
      json: [
        {
          preset_number: 1,
          device_id: DEVICE.device_id,
          station_uuid: "s2",
          station_name: "Radio 2",
          station_url: "http://radio.example/2",
          source_tab: "radiobrowser",
        },
      ],
    },
  });
  await page.getByTestId("preset-change-1").click();
  const saved = page.locator('.rs-open[aria-current="true"]');
  await expect(saved).toHaveCSS("border-top-width", "2px");
  await expect(page.locator(".rs-open").first()).toHaveCSS("border-top-width", "0px");
  const underline = await page
    .locator('.rs-sub-seg button[aria-pressed="true"]')
    .evaluate((el) => getComputedStyle(el, "::after").backgroundColor);
  const card = await page
    .locator(".dlg-panel")
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(underline).not.toBe(card);
});
