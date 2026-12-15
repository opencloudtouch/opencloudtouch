/**
 * Navigation Component Tests
 *
 * User Story: Als User navigiere ich zwischen App-Bereichen
 *
 * Focus: User can navigate to all app sections via navigation bar
 */
import { describe, it, expect, vi, afterEach } from "vitest";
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
  it.each([
    ["/about", true],
    ["/diagnostics", true],
    ["/licenses", true],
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

describe("Navigation fits narrow phones (SHELL-13/14)", () => {
  function mockContainerWidths(scrollWidth: number, clientWidth: number) {
    const isContainer = (el: HTMLElement) => el.classList.contains("nav-container");
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (
      this: HTMLElement
    ) {
      return isContainer(this) ? scrollWidth : 0;
    });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
      this: HTMLElement
    ) {
      return isContainer(this) ? clientWidth : 0;
    });
  }

  afterEach(() => vi.restoreAllMocks());

  it("keeps the visible labels when they fit", () => {
    mockContainerWidths(300, 311);
    render(
      <MemoryRouter>
        <Navigation />
      </MemoryRouter>
    );
    expect(screen.getByRole("navigation")).not.toHaveClass("nav--icons");
  });

  it("switches to icons with the label as accessible name and tooltip when the labels overflow", () => {
    mockContainerWidths(320, 292);
    render(
      <MemoryRouter>
        <Navigation />
      </MemoryRouter>
    );
    expect(screen.getByRole("navigation")).toHaveClass("nav--icons");
    for (const name of ["Devices", "Zones", "Alarms", "Settings", "Info"]) {
      expect(screen.getByRole("link", { name })).toBeInTheDocument();
    }
  });
});
