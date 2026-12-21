import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { i18next } from "../i18n";
import BackToDevice from "./BackToDevice";

// tests/setup.ts stubs the router hooks; the link needs the real router
vi.mock("react-router", async () => await vi.importActual("react-router"));

const t = (key: string, options?: Record<string, unknown>) => i18next.t(key, options);

describe("BackToDevice", () => {
  it("links to the device list with the speaker selected and names it", () => {
    render(
      <MemoryRouter>
        <BackToDevice deviceId="AA BB" name="Küche" />
      </MemoryRouter>
    );
    const link = screen.getByRole("link", { name: t("deviceMenu.back", { name: "Küche" }) });
    expect(link).toHaveAttribute("href", "/?device=AA%20BB");
    expect(link).toHaveClass("pg-back");
  });

  it("falls back to a generic label while the name is unknown", () => {
    render(
      <MemoryRouter>
        <BackToDevice deviceId="AABB" />
      </MemoryRouter>
    );
    expect(screen.getByRole("link", { name: t("deviceMenu.backUnnamed") })).toHaveAttribute(
      "href",
      "/?device=AABB"
    );
  });
});
