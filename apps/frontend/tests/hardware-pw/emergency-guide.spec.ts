/**
 * Real OCT: the emergency guide says first that OCT runs nothing, shows the two variants as two
 * cards and puts the risks in a warning notice (re-test guide T77).
 *
 * Local only (playwright.hardware.config.ts, npm run test:hw:pw). Opt-in: skips without
 * CYPRESS_OCT_URL. Read only: the page is static and contacts no speaker.
 */
import { expect, test } from "@playwright/test";

const oct = (process.env.CYPRESS_OCT_URL ?? "").replace(/\/$/, "");

test.use({ locale: "de-DE" });
// Real-speaker test: skipped, not failed, without its hardware environment.
test.skip(!oct, "needs CYPRESS_OCT_URL");

test("the guide is a static page with a notice first, two variants and a risk notice", async ({
  page,
}) => {
  const speakerRequests: string[] = [];
  page.on("request", (request) => {
    if (/\/api\/devices\//.test(request.url())) speakerRequests.push(request.url());
  });
  await page.goto(`${oct}/recovery/emergency`);

  await expect(page.getByTestId("em-not-oct")).toContainText("OCT führt diesen Vorgang nicht aus");
  const variants = page.getByTestId("em-variant");
  await expect(variants).toHaveCount(2);
  await expect(variants.nth(0)).toContainText("Daten behalten: Lautstärke minus + Preset 4");
  await expect(variants.nth(1)).toContainText("Alles löschen: Lautstärke minus + Preset 1");
  await expect(page.getByRole("list", { name: "Schritte" }).getByRole("listitem")).toHaveCount(5);
  await expect(page.getByTestId("em-risk")).toContainText("Nicht vom Strom trennen");

  await page.getByRole("link", { name: "Diagnose öffnen" }).click();
  await expect(page).toHaveURL(/\/diagnostics$/);
  expect(speakerRequests).toEqual([]);
});
