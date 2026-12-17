/**
 * usePageTitle: every route names itself in the document title (WCAG 2.4.2).
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { act } from "react";
import i18n from "i18next";
import { usePageTitle } from "../../../src/hooks/usePageTitle";

describe("usePageTitle", () => {
  beforeEach(async () => {
    document.title = "initial";
    await i18n.changeLanguage("en");
  });
  afterEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("sets '<page> – OpenCloudTouch'", () => {
    renderHook(() => usePageTitle("Alarms"));
    expect(document.title).toBe("Alarms – OpenCloudTouch");
  });

  it("does not HTML-escape the page name", () => {
    renderHook(() => usePageTitle("Kitchen & Bath"));
    expect(document.title).toBe("Kitchen & Bath – OpenCloudTouch");
  });

  it("falls back to the product name without a page name", () => {
    renderHook(() => usePageTitle(undefined));
    expect(document.title).toBe("OpenCloudTouch");
  });

  it("does not repeat the product name", () => {
    renderHook(() => usePageTitle("Welcome to OpenCloudTouch"));
    expect(document.title).toBe("Welcome to OpenCloudTouch");
  });

  it("updates when the page name changes", () => {
    const { rerender } = renderHook(({ page }) => usePageTitle(page), {
      initialProps: { page: "Settings" },
    });
    rerender({ page: "Diagnostics" });
    expect(document.title).toBe("Diagnostics – OpenCloudTouch");
  });

  it("follows the UI language", async () => {
    renderHook(() => usePageTitle("Wecker"));
    await act(async () => {
      await i18n.changeLanguage("de");
    });
    expect(document.title).toBe("Wecker – OpenCloudTouch");
  });
});
