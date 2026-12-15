/**
 * Licenses Page Tests
 *
 * User Story: Als User möchte ich Open-Source Lizenzinformationen einsehen
 *
 * Focus: Page renders all required license sections (legal compliance)
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { BrowserRouter } from "react-router";
import Licenses, { FRONTEND_LICENSES, displayVersion } from "../../src/pages/Licenses";
import pkg from "../../package.json";

// tests/setup.ts mocks useSearchParams with empty params; this suite needs to set them
const search = vi.hoisted(() => ({ value: "" }));
vi.mock("react-router", async () => {
  const actual = await vi.importActual<typeof import("react-router")>("react-router");
  return { ...actual, useSearchParams: () => [new URLSearchParams(search.value), vi.fn()] };
});

describe("Licenses Page", () => {
  it("displays all required license information for legal compliance", () => {
    render(
      <BrowserRouter>
        <Licenses />
      </BrowserRouter>
    );

    // Page title
    expect(screen.getByText(/Open-Source Licenses/i)).toBeInTheDocument();

    // Frontend dependencies must be listed
    expect(screen.getByText("React", { exact: true })).toBeInTheDocument();
    expect(screen.getByText(/Framer Motion/i)).toBeInTheDocument();

    // Backend dependencies must be listed
    expect(screen.getByText(/FastAPI/i)).toBeInTheDocument();

    // Legal compliance sections
    expect(screen.getByText(/License Compliance/i)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /About/i })).toBeInTheDocument();
    // the back link to the About page
    expect(screen.getByRole("link", { name: "Info" })).toHaveAttribute("href", "/about");
  });

  it("keeps the selected device in the back link to About", () => {
    search.value = "device=AABB";
    render(
      <BrowserRouter>
        <Licenses />
      </BrowserRouter>
    );
    expect(screen.getByRole("link", { name: "Info" })).toHaveAttribute(
      "href",
      "/about?device=AABB"
    );
    search.value = "";
  });

  // SET-20: the frontend list is derived from package.json and cannot drift from it
  describe("frontend dependencies come from package.json", () => {
    const renderPage = () =>
      render(
        <BrowserRouter>
          <Licenses />
        </BrowserRouter>
      );
    const frontendList = () => {
      const group = screen.getByRole("region", { name: "Frontend" });
      return within(group).getAllByRole("listitem");
    };

    it("has licence metadata for every runtime dependency", () => {
      expect(Object.keys(FRONTEND_LICENSES).sort()).toEqual(Object.keys(pkg.dependencies).sort());
    });

    it("lists every runtime dependency once, with the version declared in package.json", () => {
      renderPage();
      const items = frontendList();
      const deps = Object.entries(pkg.dependencies);
      expect(items).toHaveLength(deps.length);
      for (const [name, range] of deps) {
        const meta = FRONTEND_LICENSES[name]!;
        const item = items.find((li) =>
          within(li).queryByRole("link", { name: new RegExp(`^${meta.name} website`) })
        );
        expect(item, name).toBeDefined();
        expect(item).toHaveTextContent(displayVersion(range));
        expect(item).toHaveTextContent(meta.license);
      }
    });

    it("lists the shipped libraries that were missing before", () => {
      renderPage();
      for (const name of [
        "TanStack Query",
        "i18next",
        "react-i18next",
        "flag-icons",
        "html2canvas",
      ]) {
        expect(
          screen.getByRole("link", { name: new RegExp(`^${name} website`) })
        ).toBeInTheDocument();
      }
    });

    it("never shows the placeholder version 'latest' or a stale React 18 version", () => {
      const { container } = renderPage();
      expect(container).not.toHaveTextContent(/latest/i);
      expect(container).not.toHaveTextContent("18.2.0");
    });

    it("shows a range as its lowest version", () => {
      expect(displayVersion("^19.2.4")).toBe("\u2265 19.2.4");
      expect(displayVersion("~1.4.1")).toBe("\u2265 1.4.1");
      expect(displayVersion("8.5.3")).toBe("8.5.3");
    });
  });
});
