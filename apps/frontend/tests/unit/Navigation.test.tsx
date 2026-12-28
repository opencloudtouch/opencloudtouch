/**
 * Navigation Component Tests
 *
 * User Story: Als User navigiere ich zwischen App-Bereichen
 *
 * Focus: User can navigate to all app sections via navigation bar
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { BrowserRouter, MemoryRouter } from "react-router";
import Navigation from "../../src/components/Navigation";

// tests/setup.ts stubs useSearchParams; this file needs the real one to test the ?device= handling
vi.mock("react-router", async () => await vi.importActual("react-router"));

describe("Navigation Component", () => {
  const renderNavigation = () => {
    return render(
      <BrowserRouter>
        <Navigation />
      </BrowserRouter>
    );
  };

  it("provides navigation links to all app sections", () => {
    renderNavigation();

    // Presets, Zones, Settings, and About are visible in Navigation
    const expectedLinks = [
      { text: "Devices", path: "/" },
      { text: "Zones", path: "/multiroom" },
      { text: "Settings", path: "/settings" },
      { text: "Info", path: "/about" },
    ];

    expectedLinks.forEach(({ text, path }) => {
      const link = screen.getByText(text).closest("a");
      expect(link).toBeInTheDocument();
      expect(link).toHaveAttribute("href", path);
    });
  });
  it("every entry carries its label as tooltip, so the icon-only phone menu still names it", () => {
    renderNavigation();
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(5);
    for (const link of links) {
      const label = link.querySelector(".nav-label")?.textContent;
      expect(label).toBeTruthy();
      expect(link).toHaveAttribute("title", label);
      expect(link).toHaveAccessibleName(label!);
    }
  });

  it.each([
    ["/about", true],
    ["/diagnostics", true],
    ["/licenses", true],
    ["/recovery/emergency", true],
    ["/recovery/backups", true],
    ["/settings", false],
    ["/", false],
  ])("marks the About entry as current on %s: %s", (url, current) => {
    render(
      <MemoryRouter initialEntries={[url]}>
        <Navigation />
      </MemoryRouter>
    );
    const about = screen.getByText("Info").closest("a");
    if (current) {
      expect(about).toHaveAttribute("aria-current", "page");
    } else {
      expect(about).not.toHaveAttribute("aria-current");
    }
  });

  it.each([
    ["/?device=AABB", "/?device=AABB"],
    ["/setup-wizard?deviceId=AABB", "/?device=AABB"], // the wizard uses ?deviceId=
    ["/setup-wizard", "/"],
  ])("keeps the selected device in the Presets link (%s)", (url, expectedHref) => {
    render(
      <MemoryRouter initialEntries={[url]}>
        <Navigation />
      </MemoryRouter>
    );
    expect(screen.getByText("Devices").closest("a")).toHaveAttribute("href", expectedHref);
  });
});

describe("Navigation remembers the last device", () => {
  it("keeps the last visited device on all links when the URL has none", () => {
    window.localStorage.setItem("oct:lastDevice", "AA11");
    render(
      <MemoryRouter initialEntries={["/setup-wizard"]}>
        <Navigation />
      </MemoryRouter>
    );
    expect(screen.getByText("Devices").closest("a")).toHaveAttribute("href", "/?device=AA11");
    expect(screen.getByText("Settings").closest("a")).toHaveAttribute(
      "href",
      "/settings?device=AA11"
    );
    window.localStorage.removeItem("oct:lastDevice");
  });
});
