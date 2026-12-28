/**
 * Route changes set the page title, the scroll position and the focus (UA-005).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, Link, Outlet, RouterProvider } from "react-router";
import PageTitle from "../../src/components/PageTitle";
import RouteFocus from "../../src/components/RouteFocus";
import { useTranslation } from "react-i18next";
import { i18next } from "../../src/i18n";

vi.mock("react-router", async () => await vi.importActual("react-router"));

function Page({ titleKey }: Readonly<{ titleKey: string }>) {
  const { t } = useTranslation();
  return (
    <>
      <PageTitle title={t(titleKey)} />
      <h1>{t(titleKey)}</h1>
      <Link to="/about">to about</Link>
    </>
  );
}

function setup(initial: string) {
  const router = createMemoryRouter(
    [
      {
        path: "/",
        element: (
          <>
            <main id="main-content" tabIndex={-1}>
              <Outlet />
            </main>
            <RouteFocus />
          </>
        ),
        children: [
          { path: "settings", element: <Page titleKey="settings.title" /> },
          { path: "about", element: <Page titleKey="nav.about" /> },
          { path: "diagnostics", element: <Page titleKey="diagnostics.title" /> },
          { path: "setup-wizard", element: <Page titleKey="settings.title" /> },
          { path: "bare", element: <p>no heading</p> },
        ],
      },
    ],
    { initialEntries: [initial] }
  );
  render(<RouterProvider router={router} />);
  return { router, main: document.getElementById("main-content")! };
}

afterEach(async () => {
  await act(async () => void (await i18next.changeLanguage("en")));
});

describe("PageTitle", () => {
  it("names the page and follows a language switch", async () => {
    setup("/settings");
    expect(document.title).toBe("Settings · OpenCloudTouch");
    await act(async () => void (await i18next.changeLanguage("de")));
    expect(document.title).toBe("Einstellungen · OpenCloudTouch");
  });
});

describe("RouteFocus", () => {
  it("does nothing on the first load", () => {
    setup("/settings");
    expect(document.body).toHaveFocus();
  });

  it("sets the title, scrolls to the top and focuses the heading of the new page", async () => {
    const { router, main } = setup("/settings");
    main.scrollTop = 300;
    await act(() => router.navigate("/about"));
    await waitFor(() => expect(document.title).toBe("Info · OpenCloudTouch"));
    expect(main.scrollTop).toBe(0);
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });

  it("focuses the page area when there is no heading", async () => {
    const { router, main } = setup("/settings");
    await act(() => router.navigate("/bare"));
    expect(main).toHaveFocus();
  });

  it.each([
    ["only the query changes", "/settings", "/settings?device=AA11"],
    ["the target has an anchor", "/settings", "/about#support"],
    ["a speaker section is opened", "/settings", "/diagnostics?deviceId=AA11"],
    ["the wizard opens, it focuses its step title", "/settings", "/setup-wizard?deviceId=AA11"],
  ])("leaves focus and scroll alone when %s", async (_case, from, to) => {
    const { router, main } = setup(from);
    main.scrollTop = 300;
    const link = screen.getByRole("link");
    link.focus();
    await act(() => router.navigate(to));
    expect(main.scrollTop).toBe(300);
    expect(screen.getByRole("heading", { level: 1 })).not.toHaveFocus();
    expect(main).not.toHaveFocus();
  });

  it("does not count the redirect of the very first address as a page change", async () => {
    const { router } = setup("/settings");
    await act(() => router.navigate("/about", { replace: true }));
    expect(document.body).toHaveFocus();
  });
});
