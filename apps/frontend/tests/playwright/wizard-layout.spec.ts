/**
 * Layout and keyboard of the setup and restore wizard that jsdom cannot show: buttons that keep their
 * text, the order of the Tab key, the start of a new step, lists that stay inside the card. Mocked API.
 *
 * Run: npm run test:pw
 */
import { expect, test, type Page } from "@playwright/test";
import { DEVICE, RESTORE_RESULT } from "../e2e/support/wizardMocks";

const SETUP = (step: number) => `/setup-wizard?deviceId=${DEVICE.device_id}&step=${step}`;
const RESTORE = `/setup-wizard?deviceId=${DEVICE.device_id}&mode=restore`;

async function open(page: Page, path: string, { width = 375, height = 740, lang = "de" } = {}) {
  await page.setViewportSize({ width, height });
  await page.addInitScript((l) => localStorage.setItem("oct-lang", l), lang);
  const answers: Record<string, unknown> = {
    "/api/devices": { count: 1, devices: [DEVICE] },
    "/api/setup/wizard/restore-wizard": RESTORE_RESULT,
    "/api/setup/wizard/check-ports": {
      success: true,
      message: "",
      has_ssh: true,
      has_telnet: true,
    },
    "/api/setup/wizard/detect-strategy": {
      proxy_available: false,
      strategy: "bmx_and_hosts",
      message: "",
    },
    "/api/setup/wizard/server-info": {
      server_url: "http://192.168.1.50:7778",
      server_ip: "192.168.1.50",
    },
    "/api/wizard/audit-log": { entries: [] },
  };
  await page.route(/\/(api|health)(\/|$)/, (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname.startsWith("/api/events"))
      return route.fulfill({ contentType: "text/event-stream", body: "retry: 60000\n\n" });
    return pathname in answers
      ? route.fulfill({ json: answers[pathname] })
      : route.fulfill({ status: 404, json: { detail: "not mocked" } });
  });
  await page.goto(path);
  await expect(page.locator(".wizard-step")).toBeVisible();
  // settled, not all: an animation whose element goes away (a spinner) is cancelled and rejects
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)));
}

/** Texts that run out of their button or into its padding. */
const squeezedButtons = (page: Page) =>
  page.locator(".wizard-step .btn, .device-info-header .btn").evaluateAll((buttons) =>
    buttons
      .filter((button) => {
        const range = document.createRange();
        range.selectNodeContents(button);
        const text = range.getBoundingClientRect();
        const box = button.getBoundingClientRect();
        return text.left < box.left + 8 || text.right > box.right - 8;
      })
      .map((button) => button.textContent)
  );

test.describe("the buttons of a step keep their text (UA audit, measured)", () => {
  for (const lang of ["de", "nl", "fr", "pl"])
    for (const width of [320, 601, 768, 1280])
      test(`${lang}, ${width} px`, async ({ page }) => {
        // The time server step has the most buttons: Back, Skip and Next
        await open(page, SETUP(7), { width, lang });
        expect(await squeezedButtons(page)).toEqual([]);
        await open(page, SETUP(4), { width, lang });
        expect(await squeezedButtons(page)).toEqual([]);
      });
});

test("the address and its button can be clicked on every width", async ({ page }) => {
  await open(page, SETUP(5));
  for (const width of [320, 479, 480, 568, 600, 601, 768]) {
    await page.setViewportSize({ width, height: 800 });
    // trial: checks that nothing lies over the middle of the control, without the click
    await page.locator("#oct-url").click({ trial: true, timeout: 2000 });
    await page.locator(".config-modify-btn").click({ trial: true, timeout: 2000 });
  }
});

test("Tab moves through the action bar in the order it is seen", async ({ page }) => {
  for (const width of [320, 1280]) {
    await open(page, SETUP(7), { width });
    const boxes = await page
      .locator(".wizard-step-actions .btn")
      .evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().toJSON()));
    for (let i = 1; i < boxes.length; i++) {
      const [before, after] = [boxes[i - 1], boxes[i]];
      const below = after.top >= before.bottom;
      const right = Math.abs(after.top - before.top) < 2 && after.left >= before.right;
      expect(below || right, `button ${i} at ${width}px`).toBe(true);
    }
  }
});

test("a new step starts at the top with its title in view (UA-091)", async ({ page }) => {
  await open(page, SETUP(4));
  await page.getByRole("button", { name: "Weiter ohne Backup" }).click();
  const title = page.locator(".wizard-step-title");
  await expect(title).toHaveText("Konfigurationsdatei ändern");
  await expect(title).toBeFocused();
  await expect(title).toBeInViewport({ ratio: 1 });
});

test("the wizard has a visible title on the smallest phone (UA-186)", async ({ page }) => {
  await open(page, RESTORE, { width: 320, height: 568 });
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toBeInViewport({ ratio: 1 });
  expect((await title.boundingBox())!.height).toBeGreaterThan(20);
});

test("the link to the emergency guide is underlined and 44 px high (UA-049)", async ({ page }) => {
  await open(page, RESTORE);
  const link = page.locator('a[href="/recovery/emergency"]');
  await expect(link).toHaveCSS("text-decoration-line", "underline");
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test("the restore summary stays inside its card on every width", async ({ page }) => {
  await page.clock.install();
  await open(page, RESTORE);
  await page.getByRole("button", { name: "Wiederherstellen" }).click();
  await page.getByTestId("confirm-dialog-confirm").click();
  await page.getByRole("button", { name: "Weiter" }).click();
  await page.clock.runFor(245_000);
  await page.getByRole("button", { name: "Lautsprecher ist zurück" }).click();
  await expect(page.locator(".restore-completion")).toBeVisible();
  for (const width of [320, 375, 768, 1024, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    const outside = await page.locator(".wizard-step").evaluate((card) => {
      const edge = card.getBoundingClientRect();
      return [...card.querySelectorAll("li, p, h3, h4")]
        .filter((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          const text = range.getBoundingClientRect();
          return text.right > edge.right - 8 || text.left < edge.left + 8;
        })
        .map((el) => el.textContent);
    });
    expect(outside, `${width}px`).toEqual([]);
  }
});

test("the chosen SSH client differs in forced colours (UA-010)", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await open(page, SETUP(3));
  await page.locator(".ssh-manual-test-summary").click();
  const look = (nth: number) =>
    page
      .locator(".power-cycle-ssh-hint .ui-chip")
      .nth(nth)
      .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await look(0)).not.toBe(await look(1));
});
