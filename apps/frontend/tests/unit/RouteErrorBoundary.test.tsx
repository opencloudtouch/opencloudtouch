/**
 * Route-level error boundary (SHELL-05): a crashing page keeps the shell, Retry remounts the page,
 * a route change resets the boundary.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route, Link } from "react-router";
import { RouteErrorBoundary } from "../../src/components/RouteErrorBoundary";

// tests/setup.ts stubs useLocation; the boundary keys on the real pathname
vi.mock("react-router", async () => await vi.importActual("react-router"));

let throwCount = 0;
let mounts = 0;
function Flaky() {
  if (throwCount > 0) {
    throwCount -= 1;
    throw new Error("Boom");
  }
  mounts += 1;
  return <h1>Flaky page</h1>;
}

function renderShell(path = "/flaky") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <header>
        <nav aria-label="Main">
          <Link to="/other">other</Link>
          <Link to="/flaky">flaky</Link>
        </nav>
      </header>
      <main id="main-content" tabIndex={-1}>
        <RouteErrorBoundary>
          <Routes>
            <Route path="/flaky" element={<Flaky />} />
            <Route path="/other" element={<h1>Other page</h1>} />
          </Routes>
        </RouteErrorBoundary>
      </main>
    </MemoryRouter>
  );
}

describe("RouteErrorBoundary", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    throwCount = 0;
    mounts = 0;
  });

  it("shows the error card inside <main> and keeps header and navigation", () => {
    throwCount = Infinity;
    renderShell();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Something went wrong" })).toBeVisible();
    expect(screen.getByRole("navigation", { name: "Main" })).toBeInTheDocument();
    expect(screen.getByRole("main")).toContainElement(screen.getByRole("alert"));
    expect(document.title).toBe("Something went wrong – OpenCloudTouch");
    // no full page reload offered here: the shell is intact
    expect(screen.queryByRole("button", { name: /reload page/i })).not.toBeInTheDocument();
  });

  it("Retry remounts the page and moves focus to its heading", async () => {
    const user = userEvent.setup();
    throwCount = Infinity;
    renderShell();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    throwCount = 0;

    await user.click(screen.getByRole("button", { name: "Retry" }));

    const heading = screen.getByRole("heading", { level: 1, name: "Flaky page" });
    expect(mounts).toBeGreaterThan(0);
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it("resets when the user navigates to another route", async () => {
    const user = userEvent.setup();
    throwCount = Infinity;
    renderShell();
    expect(screen.getByRole("alert")).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "other" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Other page" })).toBeInTheDocument();
  });
});
