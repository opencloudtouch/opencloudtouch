import { expect } from "@playwright/test";
import type { Ctx } from "../types";

export const sees =
  (selector: string, count?: number) =>
  async ({ page }: Ctx) => {
    if (count === undefined) await expect(page.locator(selector).first()).toBeVisible();
    else await expect(page.locator(selector)).toHaveCount(count);
  };
export const all =
  (...checks: ((ctx: Ctx) => Promise<void>)[]) =>
  async (ctx: Ctx) => {
    for (const check of checks) await check(ctx);
  };
export const says =
  (selector: string, key: string, params?: Record<string, string | number>) =>
  async ({ page, t }: Ctx) =>
    expect(
      page
        .locator(selector)
        .filter({ hasText: t(key, params) })
        .first()
    ).toBeVisible();

export const click =
  (selector: string, nth = 0) =>
  async ({ page }: Ctx) =>
    page.locator(selector).nth(nth).click();
export const banner = '[data-testid="connection-banner"]';
/** Navigates inside the loaded app, as a link does. */
export const goTo =
  (path: string) =>
  async ({ page }: Ctx) =>
    page.evaluate((p) => {
      history.pushState({}, "", p);
      dispatchEvent(new PopStateEvent("popstate"));
    }, path);
export const goOffline = async ({ page }: Ctx) => page.context().setOffline(true);
