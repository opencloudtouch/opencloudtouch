/**
 * Route announcer (SHELL-02/03/04): document title, focus and scroll on route changes.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { MemoryRouter, Routes, Route, Link, useNavigate } from "react-router";
import { i18next } from "../../src/i18n";
import {
  formatDocumentTitle,
  routeTitleKey,
  useRouteAnnouncer,
} from "../../src/hooks/useRouteAnnouncer";

// tests/setup.ts stubs useLocation/useNavigate; the announcer needs the real router
vi.mock("react-router", async () => await vi.importActual("react-router"));

function BackButton() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => void navigate(-1)}>
      back
    </button>
  );
}

let finishLoading: () => void = () => {};
function SlowPage() {
  const [loading, setLoading] = useState(true);
  finishLoading = () => setLoading(false);
  return loading ? <h1 key="loading">Slow page loading</h1> : <h1 key="done">Slow page</h1>;
}

function Shell() {
  const mainRef = useRef<HTMLElement>(null);
  useRouteAnnouncer(mainRef);
  return (
    <>
      <nav>
        <Link to="/">devices</Link>
        <Link to="/settings">settings</Link>
        <Link to="/settings?device=abc">settings-device</Link>
        <Link to="/no-such-page">broken</Link>
        <Link to="/diagnostics">diagnostics</Link>
        <Link to="/slow">slow</Link>
        <BackButton />
      </nav>
      <main ref={mainRef} id="main-content" tabIndex={-1} data-testid="main">
        <Routes>
          <Route path="/" element={<h1>Devices page</h1>} />
          <Route path="/settings" element={<h1>Settings page</h1>} />
          <Route path="/diagnostics" element={<p>no heading yet</p>} />
          <Route path="/slow" element={<SlowPage />} />
          <Route path="*" element={<h1>Not found page</h1>} />
        </Routes>
      </main>
    </>
  );
}

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Shell />
    </MemoryRouter>
  );

afterEach(async () => {
  await act(async () => {
    await i18next.changeLanguage("en");
  });
});

describe("routeTitleKey", () => {
  it("maps known routes, ignores a trailing slash and falls back to the 404 title", () => {
    expect(routeTitleKey("/")).toBe("nav.devices");
    expect(routeTitleKey("/settings/")).toBe("settings.title");
    expect(routeTitleKey("/recovery/backups")).toBe("backups.title");
    expect(routeTitleKey("/nope")).toBe("errors.pageNotFound");
  });

  it("formats the title as page – app name", () => {
    expect(formatDocumentTitle("Settings")).toBe("Settings – OpenCloudTouch");
    expect(formatDocumentTitle("")).toBe("OpenCloudTouch");
  });
});

describe("useRouteAnnouncer", () => {
  it("sets a translated title per route and updates it on language change", async () => {
    renderAt("/settings");
    expect(document.title).toBe("Settings – OpenCloudTouch");

    await act(async () => {
      await i18next.changeLanguage("de");
    });
    expect(document.title).toBe("Einstellungen – OpenCloudTouch");
  });

  it("gives the 404 route its own title", async () => {
    const user = userEvent.setup();
    renderAt("/");
    expect(document.title).toBe("Devices – OpenCloudTouch");
    await user.click(screen.getByRole("link", { name: "broken" }));
    expect(document.title).toBe("Page not found – OpenCloudTouch");
  });

  it("does not move focus on first load", () => {
    renderAt("/settings");
    expect(document.activeElement).toBe(document.body);
  });

  it("focuses the new page's h1 after a route change", async () => {
    const user = userEvent.setup();
    renderAt("/");
    const link = screen.getByRole("link", { name: "settings" });
    await user.click(link);

    const heading = screen.getByRole("heading", { level: 1, name: "Settings page" });
    expect(heading).toHaveAttribute("tabindex", "-1");
    expect(document.activeElement).toBe(heading);
  });

  it("focuses <main> when the new page has no h1", async () => {
    const user = userEvent.setup();
    renderAt("/");
    await user.click(screen.getByRole("link", { name: "diagnostics" }));
    expect(document.activeElement).toBe(screen.getByTestId("main"));
  });

  it("leaves focus alone when only the query string changes", async () => {
    const user = userEvent.setup();
    renderAt("/settings");
    const link = screen.getByRole("link", { name: "settings-device" });
    await user.click(link);
    expect(document.activeElement).toBe(link);
  });

  it("resets the scroll position of <main> on a route change", async () => {
    const user = userEvent.setup();
    renderAt("/");
    const main = screen.getByTestId("main");
    main.scrollTop = 500;
    await user.click(screen.getByRole("link", { name: "settings" }));
    expect(main.scrollTop).toBe(0);
  });

  it("restores the scroll position of the entry on back", async () => {
    const user = userEvent.setup();
    renderAt("/");
    const main = screen.getByTestId("main");
    main.scrollTop = 300;
    main.dispatchEvent(new Event("scroll"));
    await user.click(screen.getByRole("link", { name: "settings" }));
    expect(main.scrollTop).toBe(0);

    await user.click(screen.getByRole("button", { name: "back" }));
    expect(screen.getByRole("heading", { level: 1, name: "Devices page" })).toBeInTheDocument();
    expect(main.scrollTop).toBe(300);
  });

  it("moves focus to the replacement h1 when the page swaps its heading after loading", async () => {
    const user = userEvent.setup();
    renderAt("/");
    await user.click(screen.getByRole("link", { name: "slow" }));
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Slow page loading" }));

    act(() => finishLoading());
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Slow page" }))
    );
  });
});
