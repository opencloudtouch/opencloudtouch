/**
 * Tests for the 404 NotFound page
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import NotFound from "../../src/pages/NotFound";

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/does-not-exist"]}>
      <NotFound />
    </MemoryRouter>
  );
}

describe("NotFound page", () => {
  it("renders the 404 code as the detail line and the title as the only heading", () => {
    renderPage();
    expect(screen.getByText("404")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Page not found" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading")).toHaveLength(1);
  });

  it("is the main region of the page", () => {
    renderPage();
    expect(screen.getByRole("main")).toHaveAttribute("id", "main-content");
  });

  it("offers a real link to the home route (middle click and copy link work)", () => {
    renderPage();
    const link = screen.getByRole("link", { name: "Back to home" });
    expect(link).toHaveAttribute("href", "/");
    expect(link).toHaveClass("btn", "btn-primary");
  });
});
