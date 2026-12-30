/**
 * Layout of the device card that jsdom cannot show (UI audit, package W1): nothing collides or runs
 * out of its box on a small phone, in every language and with enlarged text. Mocked API.
 *
 * Run: npm run test:pw
 */
import { expect, test, type Page } from "@playwright/test";

const LOCALES = ["de", "en", "es", "fr", "it", "ja", "nl", "pl", "pt-BR", "sv"];
const devices = ["Lautsprecher im Schlafzimmer oben", "Küche", "Bad"].map((name, i) => ({
  id: i,
  device_id: `AABBCC00000${i}`,
  name,
  model: "SoundTouch 20",
  ip: `192.0.2.1${i}`,
  mac_address: `AABBCC00000${i}`,
  firmware_version: "27.0.6",
  setup_status: "failed",
}));
const [DEVICE] = devices;
const STATION = "Ein Sender mit einem langen Namen";

async function open(page: Page, lang: string, nowPlaying: Record<string, unknown> = {}) {
  await page.route(/\/(api|health)(\/|$)/, (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (body: unknown) => route.fulfill({ json: body });
    if (path === "/api/devices") return json({ count: devices.length, devices });
    if (path.endsWith("/now-playing"))
      return json({
        source: "INTERNET_RADIO",
        state: "PLAY_STATE",
        station_name: STATION,
        ...nowPlaying,
      });
    if (path.endsWith("/volume")) return json({ actual: 40, target: 40, muted: false });
    if (path === "/api/zones") return json([]);
    if (path.endsWith("/sync"))
      return route.fulfill({ status: 502, json: { code: "device_unreachable", detail: "x" } });
    if (/(sleep|wake)-timer$/.test(path))
      return json({ server_time: new Date().toISOString(), ends_at: null, wakes_at: null });
    if (path.endsWith("/recents"))
      return json([
        {
          id: 1,
          name: STATION,
          source: "STORED_MUSIC",
          playable: true,
          played_at: "2026-12-20T10:00:00Z",
        },
      ]);
    if (path.startsWith("/api/presets/"))
      return json([{ preset_number: 1, station_name: STATION, station_uuid: "u", source: "x" }]);
    if (path.startsWith("/api/events/"))
      return route.fulfill({ contentType: "text/event-stream", body: "retry: 60000\n\n" });
    return route.fulfill({ status: 404, json: { detail: "not mocked" } });
  });
  await page.addInitScript((l) => localStorage.setItem("oct-lang", l), lang);
  await page.goto(`/?device=${DEVICE!.device_id}`);
  await expect(page.locator(".rc-row")).toBeVisible();
}

/** Text of the elements whose content is wider than their own box, or than the screen. */
const tooWide = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((elements) =>
    elements
      .filter((el) => {
        const box = el.getBoundingClientRect();
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        let out = box.right > innerWidth;
        while (walker.nextNode()) {
          if (walker.currentNode.parentElement?.closest(".visually-hidden")) continue;
          range.selectNodeContents(walker.currentNode);
          const text = range.getBoundingClientRect();
          out ||= text.left < box.left - 1 || text.right > box.right + 1;
          out ||= text.bottom > box.bottom + 4;
        }
        return out;
      })
      .map((el) => el.textContent)
  );

/** Text zoom of 200 %: every size token doubled. */
const doubleText = (page: Page) =>
  page.evaluate(() => {
    const root = document.documentElement;
    const names = [...document.styleSheets]
      .flatMap((sheet) => [...sheet.cssRules])
      .flatMap((r) => (r instanceof CSSStyleRule && r.selectorText === ":root" ? [...r.style] : []))
      .filter((name) => name.startsWith("--fs-"));
    for (const name of names)
      root.style.setProperty(
        name,
        `${parseFloat(getComputedStyle(root).getPropertyValue(name)) * 2}px`
      );
    return names.length;
  });

test.describe("320 px", () => {
  test.use({ viewport: { width: 320, height: 740 } });

  for (const lang of LOCALES)
    test(`timers, rows and keys show their whole text (${lang})`, async ({ page }) => {
      await open(page, lang);
      await page.getByTestId("tm-wake").click();
      const boxes =
        ".tm-pill, .tm-chip, .tm-value, .tm-panel .btn, .rc-row .pr-state, .pr--empty .pr-main, .dv-keys-note";
      expect(await tooWide(page, boxes)).toEqual([]);
      expect(
        await page.locator(".app-main").evaluate((main) => main.scrollWidth - main.clientWidth)
      ).toBe(0);
    });

  test("with text of 200 % nothing leaves its box, also in the menu and the sync result", async ({
    page,
  }) => {
    await open(page, "de");
    await page.locator(".rp-sync").click();
    await page.getByTestId("confirm-dialog-confirm").click();
    await expect(page.getByTestId("sync-result")).toBeVisible();
    expect(await doubleText(page)).toBeGreaterThan(10);
    await page.getByTestId("tm-sleep").click();
    expect(
      await tooWide(
        page,
        ".tm-pill, .tm-chip, .tm-value, .tm-panel .btn, .wz-status, .dv-sync-retry, .rc-row .pr-state, .rp-info li"
      )
    ).toEqual([]);
    await page.locator('[data-test="gear-button"]').click();
    expect(await tooWide(page, ".gm-status, .gm-item")).toEqual([]);
  });
});

test("shuffle and repeat have a touch area of 44 x 44 px (UA-170)", async ({ page }) => {
  await open(page, "de", {
    source: "STORED_MUSIC",
    shuffle_setting: "SHUFFLE_OFF",
    repeat_setting: "REPEAT_OFF",
  });
  for (const key of ["dv-SHUFFLE", "dv-REPEAT"]) {
    const hit = await page.locator(`[data-test="${key}"]`).evaluate((el) => {
      el.scrollIntoView({ block: "center" });
      const { left, top, width, height } = el.getBoundingClientRect();
      const [x, y] = [left + width / 2, top + height / 2];
      return [-21.5, 21.5].flatMap((dx) =>
        [-21.5, 21.5].map((dy) => el.contains(document.elementFromPoint(x + dx, y + dy)))
      );
    });
    expect(hit, key).toEqual([true, true, true, true]);
  }
});

test("a toast appears below the stuck switcher bar (UA-154)", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await open(page, "de");
  await page.locator(".app-main").evaluate((main) => (main.scrollTop = 300));
  await expect(page.locator(".ds-bar[data-stuck]")).toBeVisible();
  await page.locator('[data-test="dv-PLAY_PAUSE"]').evaluate((key: HTMLElement) => key.click());
  const toast = page.locator(".toast");
  await expect(toast).toBeVisible();
  await expect
    .poll(async () => {
      const bar = (await page.locator(".ds-bar").boundingBox())!;
      return (await toast.boundingBox())!.y - (bar.y + bar.height);
    })
    .toBeGreaterThanOrEqual(0);
  await page.locator(".app-main").evaluate((main) => (main.scrollTop = 0));
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.style.getPropertyValue("--toast-offset"))
    )
    .toBe("");
});

test("the hints keep within 75 characters per line on a desktop (UA-052)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, "de");
  const ratio = await page
    .locator(".rp-info-list li")
    .first()
    .evaluate((li) => {
      const probe = li.appendChild(document.createElement("i"));
      probe.style.cssText = "display:inline-block;width:75ch";
      const width = probe.getBoundingClientRect().width;
      probe.remove();
      return li.getBoundingClientRect().width / width;
    });
  expect(ratio).toBeLessThanOrEqual(1);
});

test("the chosen timer chip stands out in forced colours (UA-112)", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await open(page, "de");
  await page.getByTestId("tm-sleep").click();
  const background = (id: string) =>
    page.getByTestId(id).evaluate((el) => getComputedStyle(el).backgroundColor);
  await expect.poll(() => background("tm-sleep-30")).not.toBe(await background("tm-sleep-60"));
});

test("a long title scrolls once, 60 px/s out and 120 px/s back, and shows its end (UA-016)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await open(page, "de", {
    track: "Ein Titel mit einem langen Namen, der nicht in die Zeile passt",
  });
  const text = page.locator(".np-track > span");
  await expect(text).toHaveClass(/ marquee/);
  const run = await text.evaluate((el) => {
    const right = () =>
      el.getBoundingClientRect().right - el.parentElement!.getBoundingClientRect().right;
    const animations = el.getAnimations();
    const at = (ms: number) => {
      animations.forEach((a) => {
        a.pause();
        a.currentTime = ms;
      });
      return Math.round(right());
    };
    const total = Math.max(...animations.map((a) => Number(a.effect!.getComputedTiming().endTime)));
    const far = at(0);
    const out = (far / 60) * 1000;
    const seen = {
      rest: at(900),
      half: at(1000 + out / 2),
      end: at(1000 + out + 500),
      back: at(total - 1),
    };
    animations.forEach((a) => a.play());
    return { far, out, total, ...seen };
  });
  expect(run.far).toBeGreaterThan(20);
  expect(run.rest).toBe(run.far);
  expect(Math.abs(run.half - run.far / 2)).toBeLessThanOrEqual(2);
  expect(Math.abs(run.end)).toBeLessThanOrEqual(1); // the last letter is in sight and rests there
  expect(Math.abs(run.back - run.far)).toBeLessThanOrEqual(1);
  expect(run.total).toBeGreaterThan(2000 + run.out * 1.4);
  expect(run.total).toBeLessThan(2000 + run.out * 1.6);

  await expect(text).not.toHaveClass(/ marquee/, { timeout: 15_000 });
  await text.hover();
  await expect(text).toHaveClass(/ marquee/); // pointing at it runs it again
});
