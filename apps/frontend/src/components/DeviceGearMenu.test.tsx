import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { i18next } from "../i18n";
import DeviceGearMenu from "./DeviceGearMenu";

// tests/setup.ts stubs the router hooks; the menu links need the real router
vi.mock("react-router", async () => await vi.importActual("react-router"));

const t = (key: string, options?: Record<string, unknown>) => i18next.t(key, options);

function Where() {
  const location = useLocation();
  return <p data-testid="where">{`${location.pathname}${location.search}`}</p>;
}

function renderGear(setupStatus?: string) {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <button type="button">outside</button>
      <DeviceGearMenu deviceId="AABB" deviceName="Küche" setupStatus={setupStatus} />
      <Routes>
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>
  );
}

const gear = () => document.querySelector<HTMLElement>('[data-test="gear-button"]')!;

describe("DeviceGearMenu", () => {
  it("shows the plain gear for a set-up speaker", () => {
    renderGear("configured");
    expect(gear()).toHaveAccessibleName(t("deviceMenu.gear"));
    expect(gear().querySelector(".gm-badge")).toBeNull();
  });

  it.each(["unconfigured", "outdated", "failed", "pending", "unknown", "offline"])(
    "shows a badge and names the state %s",
    (status) => {
      renderGear(status);
      const badge = gear().querySelector(".gm-badge");
      expect(badge).not.toBeNull();
      // A small glyph (10 px) with a fixed inset inside the badge, never the 20 px status icon
      const glyph = badge!.querySelector("svg")!;
      expect(glyph).toHaveAttribute("width", "10");
      expect(glyph).toHaveAttribute("height", "10");
      expect(gear()).toHaveAccessibleName(
        t("deviceMenu.gearWithStatus", { status: t(`deviceMenu.status.${status}.title`) })
      );
    }
  );

  it("treats an unknown value as unknown", () => {
    renderGear("bogus");
    expect(gear()).toHaveAttribute("data-status", "unknown");
  });

  it("opens a menu whose items lead to their own pages", () => {
    renderGear("configured");
    expect(gear()).toHaveAttribute("aria-haspopup", "menu");
    expect(gear()).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(gear());
    expect(gear()).toHaveAttribute("aria-expanded", "true");
    const items = screen.getAllByRole("menuitem");
    expect(items.map((item) => item.getAttribute("href"))).toEqual([
      "/setup-wizard?deviceId=AABB&mode=setup",
      "/devices/AABB/settings",
      "/setup-wizard?deviceId=AABB&mode=restore",
      "/diagnostics?deviceId=AABB",
      "/devices/AABB/restart",
    ]);
    expect(items[0]).toHaveTextContent(t("deviceMenu.setupAgain"));
    expect(items[0]).toHaveFocus();
    expect(screen.getByText(t("deviceMenu.status.configured.title"))).toBeInTheDocument();
    fireEvent.click(items[1] as HTMLElement);
    expect(screen.getByTestId("where")).toHaveTextContent("/devices/AABB/settings");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("says 'Start setup' while the speaker is not set up", () => {
    renderGear("unconfigured");
    fireEvent.click(gear());
    expect(screen.getAllByRole("menuitem")[0]).toHaveTextContent(t("deviceMenu.setup"));
  });

  it("moves with the arrow keys and closes on Escape with the focus back on the gear", () => {
    renderGear("configured");
    fireEvent.keyDown(gear(), { key: "ArrowDown" });
    const items = screen.getAllByRole("menuitem");
    const menu = screen.getByRole("menu");
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(items[1]).toHaveFocus();
    fireEvent.keyDown(menu, { key: "ArrowUp" });
    fireEvent.keyDown(menu, { key: "ArrowUp" });
    expect(items[4]).toHaveFocus();
    fireEvent.keyDown(menu, { key: "Home" });
    expect(items[0]).toHaveFocus();
    fireEvent.keyDown(menu, { key: "End" });
    expect(items[4]).toHaveFocus();
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(gear()).toHaveFocus();
  });

  it("closes on an outside click and on Tab", () => {
    renderGear("configured");
    fireEvent.click(gear());
    fireEvent.pointerDown(screen.getByText("outside"));
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(gear());
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Tab" });
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("a second click on the gear closes the menu", () => {
    renderGear("configured");
    fireEvent.click(gear());
    fireEvent.pointerDown(gear());
    fireEvent.click(gear());
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
