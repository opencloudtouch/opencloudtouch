import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { i18next as i18n } from "../../src/i18n";
import React from "react";
import { MemoryRouter } from "react-router";
import { QueryWrapper } from "../utils/reactQueryTestUtils";
import { useHealth } from "../../src/hooks/useHealth";
import About, { _resetSupportersCache } from "../../src/pages/About";

// Mock framer-motion
vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, ...props }: Record<string, unknown>) => (
      <div {...props}>{children as React.ReactNode}</div>
    ),
    span: ({ children, ...props }: Record<string, unknown>) => (
      <span {...props}>{children as React.ReactNode}</span>
    ),
  },
}));

// the global setup stubs useSearchParams with an empty query; this file needs a controllable one
const routeQuery = vi.hoisted(() => ({ search: "" }));
vi.mock("react-router", async () => {
  const actual = await vi.importActual<typeof import("react-router")>("react-router");
  return { ...actual, useSearchParams: () => [new URLSearchParams(routeQuery.search), vi.fn()] };
});

// Mock useHealth
vi.mock("../../src/hooks/useHealth");

const CSV_HEADER = "name,type,amount,monthlyAmount,firstSupportDate\n";
const CSV_DATA = CSV_HEADER + "Alice,monthly,100,20,2024-01-01\nBob,one-time,50,0,2024-02-01\n";

function setupHealthMock(
  version = "1.5.0",
  build: "official" | "community" = "official",
  uptime?: number | null
) {
  vi.mocked(useHealth).mockReturnValue({
    data: { version, build, ...(uptime === undefined ? {} : { uptime }) },
    isLoading: false,
  } as ReturnType<typeof useHealth>);
}

function mockFetchWith(csvResponse: { ok: boolean; text?: () => Promise<string> }) {
  vi.spyOn(globalThis, "fetch").mockImplementation((input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input.toString();
    // Match /supporters.csv with or without query params (cache-busting timestamp)
    if (url.startsWith("/supporters.csv")) {
      return Promise.resolve(csvResponse as Response);
    }
    return Promise.resolve({ ok: false } as Response);
  });
}

describe("About page", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    _resetSupportersCache();
    routeQuery.search = "";
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders OpenCloudTouch title", () => {
    setupHealthMock();
    mockFetchWith({ ok: false });

    render(
      <MemoryRouter>
        <QueryWrapper>
          <About />
        </QueryWrapper>
      </MemoryRouter>
    );

    expect(screen.getByText("OpenCloudTouch")).toBeTruthy();
  });

  it("renders version badge when health data available", () => {
    setupHealthMock("1.5.0");
    mockFetchWith({ ok: false });

    render(
      <MemoryRouter>
        <QueryWrapper>
          <About />
        </QueryWrapper>
      </MemoryRouter>
    );

    expect(screen.getByText("v1.5.0")).toBeTruthy();
  });

  it("renders supporters from CSV", async () => {
    setupHealthMock();
    mockFetchWith({ ok: true, text: () => Promise.resolve(CSV_DATA) });

    render(
      <MemoryRouter>
        <QueryWrapper>
          <About />
        </QueryWrapper>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("Alice")).toBeTruthy();
      expect(screen.getByText("Bob")).toBeTruthy();
    });
  });

  describe("sample supporters list (SET-19)", () => {
    it("labels the committed sample list as example data and keeps the names", async () => {
      setupHealthMock();
      const sample =
        "\uFEFFname,type,amount,monthlyAmount,firstSupportDate,sample\nMira Klangfeld,one-time,30,0,2026-05-26\n";
      mockFetchWith({ ok: true, text: () => Promise.resolve(sample) });
      render(
        <MemoryRouter>
          <QueryWrapper>
            <About />
          </QueryWrapper>
        </MemoryRouter>
      );
      expect(await screen.findByText("Mira Klangfeld")).toBeTruthy();
      expect(screen.getByText(i18n.t("about.sampleBadge"))).toBeTruthy();
      expect(screen.getByText(i18n.t("about.sampleNote"))).toBeTruthy();
    });

    it("shows no example-data label for a real supporters list", async () => {
      setupHealthMock();
      mockFetchWith({ ok: true, text: () => Promise.resolve(CSV_DATA) });
      render(
        <MemoryRouter>
          <QueryWrapper>
            <About />
          </QueryWrapper>
        </MemoryRouter>
      );
      expect(await screen.findByText("Alice")).toBeTruthy();
      expect(screen.queryByText(i18n.t("about.sampleBadge"))).toBeNull();
    });
  });

  it("shows the supporters of the last visit at once, without the placeholder", async () => {
    setupHealthMock();
    mockFetchWith({ ok: true, text: () => Promise.resolve(CSV_DATA) });
    const ui = (
      <MemoryRouter>
        <QueryWrapper>
          <About />
        </QueryWrapper>
      </MemoryRouter>
    );

    const first = render(ui);
    await waitFor(() => expect(screen.getByText("Alice")).toBeTruthy());
    first.unmount();

    const { container } = render(ui);
    expect(screen.getByText("Alice")).toBeTruthy();
    expect(container.querySelector(".ab-supporters-ph")).toBeNull();
  });

  it("handles empty supporters CSV", async () => {
    setupHealthMock();
    mockFetchWith({ ok: true, text: () => Promise.resolve(CSV_HEADER) });

    const { container } = render(
      <MemoryRouter>
        <QueryWrapper>
          <About />
        </QueryWrapper>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(container.querySelectorAll(".ab-name")).toHaveLength(0);
    });
  });

  it("handles fetch error gracefully", async () => {
    setupHealthMock();
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockImplementation((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      // Match /supporters.csv with or without query params (cache-busting timestamp)
      if (url.startsWith("/supporters.csv")) {
        return Promise.reject(new Error("Network error"));
      }
      return Promise.resolve({ ok: false } as Response);
    });

    render(
      <MemoryRouter>
        <QueryWrapper>
          <About />
        </QueryWrapper>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(consoleSpy).toHaveBeenCalledWith("Failed to load supporters:", expect.any(Error));
    });
  });

  it("skips the GitHub update check for community (self-built) builds", async () => {
    vi.useFakeTimers();
    setupHealthMock("1.5.5", "community");
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation((input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.startsWith("/supporters.csv")) {
          return Promise.resolve({ ok: false } as Response);
        }
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({}),
        } as Response);
      });

    render(
      <MemoryRouter>
        <QueryWrapper>
          <About />
        </QueryWrapper>
      </MemoryRouter>
    );

    await vi.advanceTimersByTimeAsync(3100);

    const githubCalls = fetchSpy.mock.calls.filter(([input]) => {
      const url = typeof input === "string" ? input : (input as URL | Request).toString();
      return new URL(url, "http://localhost").hostname === "api.github.com";
    });
    expect(githubCalls).toHaveLength(0);
  });

  it("renders GitHub and support links", () => {
    setupHealthMock();
    mockFetchWith({ ok: false });

    render(
      <MemoryRouter>
        <QueryWrapper>
          <About />
        </QueryWrapper>
      </MemoryRouter>
    );

    const links = screen.getAllByRole("link");
    const hrefs = links.map((l) => l.getAttribute("href"));
    expect(hrefs.some((h) => h?.includes("github.com/opencloudtouch"))).toBe(true);
    expect(
      hrefs.some((h) => h && new URL(h, "http://localhost").hostname === "buymeacoffee.com")
    ).toBe(true);
  });

  it("links to the Licenses page and the diagnostics page (internal links)", () => {
    setupHealthMock();
    mockFetchWith({ ok: false });

    render(
      <MemoryRouter>
        <QueryWrapper>
          <About />
        </QueryWrapper>
      </MemoryRouter>
    );

    const hrefs = screen.getAllByRole("link").map((l) => l.getAttribute("href"));
    expect(hrefs).toContain("/licenses");
    expect(hrefs).toContain("/diagnostics");
  });

  it("carries the current device to the Licenses link", () => {
    routeQuery.search = "?device=abc123";
    setupHealthMock();
    mockFetchWith({ ok: false });

    render(
      <MemoryRouter>
        <QueryWrapper>
          <About />
        </QueryWrapper>
      </MemoryRouter>
    );

    const hrefs = screen.getAllByRole("link").map((l) => l.getAttribute("href"));
    expect(hrefs).toContain("/licenses?device=abc123");
  });

  it("shows the running-since line when the uptime is 0", () => {
    setupHealthMock("1.5.0", "official", 0);
    mockFetchWith({ ok: false });

    render(
      <MemoryRouter>
        <QueryWrapper>
          <About />
        </QueryWrapper>
      </MemoryRouter>
    );

    expect(document.querySelector(".ab-build-time")).toBeInTheDocument();
  });

  it("hides the running-since line when the uptime is missing", () => {
    setupHealthMock("1.5.0", "official");
    mockFetchWith({ ok: false });

    render(
      <MemoryRouter>
        <QueryWrapper>
          <About />
        </QueryWrapper>
      </MemoryRouter>
    );

    expect(document.querySelector(".ab-build-time")).not.toBeInTheDocument();
  });

  it("strips BOM from CSV", async () => {
    setupHealthMock();
    const bomCsv = "\uFEFF" + CSV_DATA;
    mockFetchWith({ ok: true, text: () => Promise.resolve(bomCsv) });

    render(
      <MemoryRouter>
        <QueryWrapper>
          <About />
        </QueryWrapper>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("Alice")).toBeTruthy();
    });
  });

  it("shows monthly supporters with correct class", async () => {
    setupHealthMock();
    mockFetchWith({ ok: true, text: () => Promise.resolve(CSV_DATA) });

    const { container } = render(
      <MemoryRouter>
        <QueryWrapper>
          <About />
        </QueryWrapper>
      </MemoryRouter>
    );

    await waitFor(() => {
      const monthlyNames = container.querySelectorAll(".ab-name--monthly");
      expect(monthlyNames.length).toBeGreaterThan(0);
    });
  });

  it("sorts supporters by amount DESC, monthlyAmount DESC, date ASC", async () => {
    setupHealthMock();
    const realCsv = [
      "name,type,amount,monthlyAmount,firstSupportDate",
      "Mira Klangfeld,one-time,30,0,2026-05-26",
      "Freddie Mercury,one-time,23.3,0,2026-05-28",
      "John Lennon,one-time,23.2,0,2026-05-20",
      "Paul McCartney,one-time,21.47,0,2026-06-01",
      "Mick Jagger,one-time,20,0,2026-05-11",
      "David Bowie,one-time,20,0,2026-05-16",
      "Jimi Hendrix,one-time,20,0,2026-05-16",
      "Kurt Cobain,one-time,20,0,2026-05-17",
      "Michael Jackson,one-time,20,0,2026-05-22",
      "Madonna,one-time,20,0,2026-05-23",
      "Prince,one-time,15,0,2026-06-04",
      "Elton John,one-time,11.6,0,2026-05-23",
      "Lady Gaga,one-time,11.6,0,2026-05-24",
      "Beyoncé,one-time,10,0,2026-05-10",
      "Ozzy Osbourne,one-time,10,0,2026-05-15",
      "James Hetfield,one-time,10,0,2026-05-16",
      "Dave Grohl,one-time,10,0,2026-05-17",
      "Jared Leto,one-time,10,0,2026-05-17",
      "Eminem,monthly,5,5,2026-05-20",
      "Tupac,one-time,10,0,2026-05-27",
      "Jay-Z,one-time,10,0,2026-05-31",
      "Aretha Franklin,one-time,10,0,2026-06-03",
      "Stevie Wonder,one-time,10,0,2026-06-04",
      "Whitney Houston,one-time,8.5,0,2026-05-10",
      "Marvin Gaye,one-time,8,0,2026-06-02",
      "Johnny Cash,one-time,5,0,2026-05-09",
      "Dolly Parton,one-time,5,0,2026-05-11",
      "Bob Dylan,one-time,5,0,2026-05-16",
      "Rihanna,one-time,5,0,2026-05-18",
      "Ed Sheeran,one-time,5,0,2026-05-31",
      "Bruno Mars,monthly,1,1,2026-06-02",
    ].join("\n");

    mockFetchWith({ ok: true, text: () => Promise.resolve(realCsv) });

    const { container } = render(
      <MemoryRouter>
        <QueryWrapper>
          <About />
        </QueryWrapper>
      </MemoryRouter>
    );

    const expectedOrder = [
      "Mira Klangfeld",
      "Freddie Mercury",
      "John Lennon",
      "Paul McCartney",
      "Mick Jagger",
      "David Bowie",
      "Jimi Hendrix",
      "Kurt Cobain",
      "Michael Jackson",
      "Madonna",
      "Prince",
      "Elton John",
      "Lady Gaga",
      "Beyoncé",
      "Ozzy Osbourne",
      "James Hetfield",
      "Dave Grohl",
      "Jared Leto",
      "Tupac",
      "Jay-Z",
      "Aretha Franklin",
      "Stevie Wonder",
      "Whitney Houston",
      "Marvin Gaye",
      "Eminem",
      "Johnny Cash",
      "Dolly Parton",
      "Bob Dylan",
      "Rihanna",
      "Ed Sheeran",
      "Bruno Mars",
    ];

    await waitFor(() => {
      const names = container.querySelectorAll(".ab-name");
      expect(names).toHaveLength(expectedOrder.length);
      const actualOrder = Array.from(names).map((el) => el.firstChild?.textContent); // without the hidden "monthly supporter" text;
      expect(actualOrder).toEqual(expectedOrder);
    });
  });
  describe("update check (SET-17)", () => {
    type GithubAnswer = (init?: RequestInit) => Promise<Response>;
    function mockGithub(...answers: GithubAnswer[]) {
      const queue = [...answers];
      return vi
        .spyOn(globalThis, "fetch")
        .mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
          const url = typeof input === "string" ? input : input.toString();
          if (url.startsWith("/supporters.csv")) return Promise.resolve({ ok: false } as Response);
          const next = queue.length > 1 ? queue.shift()! : queue[0]!;
          return next(init);
        });
    }
    const release =
      (tag: string): GithubAnswer =>
      () =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ tag_name: `v${tag}`, html_url: "https://example.test/r" }),
        } as Response);
    const failed: GithubAnswer = () => Promise.resolve({ ok: false, status: 403 } as Response);
    const hanging: GithubAnswer = (init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(new DOMException("The operation was aborted.", "AbortError"))
        );
      });

    const renderAbout = () =>
      render(
        <MemoryRouter>
          <QueryWrapper>
            <About />
          </QueryWrapper>
        </MemoryRouter>
      );
    const failText = () => i18n.t("about.updateCheckFailed");

    beforeEach(() => {
      vi.useFakeTimers();
      vi.spyOn(console, "error").mockImplementation(() => {});
      setupHealthMock("1.5.0", "official");
    });

    it("says that it could not check, not that the version is current, when GitHub refuses", async () => {
      mockGithub(failed);
      renderAbout();
      await vi.advanceTimersByTimeAsync(3100);
      expect(screen.getByText(failText())).toBeInTheDocument();
      expect(screen.queryByText("You're up to date.")).toBeNull();
      expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    });

    it("reports a network error the same way", async () => {
      mockGithub(() => Promise.reject(new TypeError("Failed to fetch")));
      renderAbout();
      await vi.advanceTimersByTimeAsync(3100);
      expect(screen.getByText(failText())).toBeInTheDocument();
      expect(screen.queryByText("You're up to date.")).toBeNull();
    });

    it("gives up after 8 seconds instead of checking forever", async () => {
      const fetchSpy = mockGithub(hanging);
      renderAbout();
      await vi.advanceTimersByTimeAsync(3100);
      expect(screen.getByText("Checking for updates...")).toBeInTheDocument();
      const githubCall = fetchSpy.mock.calls.find(([u]) => String(u).includes("api.github.com"));
      expect(githubCall?.[1]?.signal).toBeInstanceOf(AbortSignal);
      await vi.advanceTimersByTimeAsync(8000);
      await vi.advanceTimersByTimeAsync(10); // let the aborted request settle
      expect(screen.getByText(failText())).toBeInTheDocument();
      expect(screen.queryByText("Checking for updates...")).toBeNull();
    });

    it("checks again on retry and keeps the focus on the update status", async () => {
      mockGithub(failed, release("1.6.0"));
      renderAbout();
      await vi.advanceTimersByTimeAsync(3100);
      const retry = screen.getByRole("button", { name: "Retry" });
      retry.focus();
      fireEvent.click(retry);
      await vi.advanceTimersByTimeAsync(10);
      const visible = screen.getByText("Update available: 1.6.0", { selector: "p" });
      expect(document.activeElement).not.toBe(document.body);
      expect(document.activeElement).toContainElement(visible);
    });

    it("is no live region on page load: the automatic check is not announced (SET-40)", async () => {
      mockGithub(release("1.6.0"));
      const { container } = renderAbout();
      await vi.advanceTimersByTimeAsync(3100);
      expect(screen.getByText("Update available: 1.6.0")).toBeInTheDocument();
      expect(container.querySelector(".ab-update")).not.toHaveAttribute("aria-live");
      expect(
        container.querySelector(".ab-update [aria-live], .ab-update [role='status']")
      ).toBeNull();
      expect(screen.getByTestId("update-announcement")).toHaveTextContent("");
    });

    it("announces the result of a check the user started (SET-40)", async () => {
      mockGithub(failed, release("1.6.0"));
      renderAbout();
      await vi.advanceTimersByTimeAsync(3100);
      const status = screen.getByTestId("update-announcement");
      expect(status.tagName).toBe("OUTPUT");
      expect(status).toHaveTextContent("");
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
      await vi.advanceTimersByTimeAsync(10);
      await vi.advanceTimersByTimeAsync(10); // the announcement is set in an effect after the result
      expect(status).toHaveTextContent("Update available: 1.6.0");
    });

    it("says up to date only after a successful check", async () => {
      mockGithub(release("1.5.0"));
      renderAbout();
      await vi.advanceTimersByTimeAsync(3100);
      expect(screen.getByText("You're up to date.")).toBeInTheDocument();
      expect(screen.queryByText(failText())).toBeNull();
    });
  });
});
