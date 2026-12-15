import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import MediaServerSearchSettings from "../../src/components/MediaServerSearchSettings";
import type { DlnaSearchSetting } from "../../src/api/dlna";
import { registerDlnaI18n } from "./helpers/dlnaI18n";
import { i18next as i18n } from "../../src/i18n";

registerDlnaI18n();

const setting = (
  state: DlnaSearchSetting["state"],
  extra: Partial<DlnaSearchSetting> = {}
): DlnaSearchSetting => ({
  server_id: `uuid-${state}`,
  name: `Server ${state}`,
  host: "10.0.0.5",
  state,
  enabled: ["ok", "userOnFailed", "untested"].includes(state),
  user_choice: null,
  probed_at: "2026-11-29T10:00:00Z",
  error_code: null,
  failed_at: "2026-11-29T10:00:00Z",
  timeout_seconds: 3,
  hidden: false,
  ...extra,
});

const SEARCH = /^Library search for/;
const SHOWN = /in the source dialog$/;

const json = (body: unknown, ok = true) =>
  Promise.resolve({ ok, status: ok ? 200 : 500, json: async () => body });

let routes: (url: string, init?: RequestInit) => Promise<unknown>;
const calls: [string, RequestInit | undefined][] = [];

function renderSection() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MediaServerSearchSettings />
    </QueryClientProvider>
  );
}

describe("MediaServerSearchSettings", () => {
  beforeEach(() => {
    calls.length = 0;
    window.location.hash = "";
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      calls.push([url, init]);
      return routes(url, init);
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const row = (state: string) => document.getElementById(`st-dlna-uuid-${state}`) as HTMLElement;

  it.each([
    ["ok", "true", "ms-tone--ok", "Library search is on", "Test passed on"],
    [
      "autoSlow",
      "false",
      "ms-tone--warn",
      "Switched off automatically",
      "No answer within 3 seconds",
    ],
    ["autoError", "false", "ms-tone--warn", "Switched off automatically", "reported an error"],
    ["runtime", "false", "ms-tone--warn", "Switched off automatically", "did not answer"],
    ["userOff", "false", "ms-tone--muted", "Switched off by you", "only filters the open folder"],
    [
      "userOnFailed",
      "true",
      "ms-tone--warn",
      "On, although the test failed",
      "can take a long time",
    ],
    ["untested", "true", "ms-tone--info", "Not tested yet", "Search is on"],
    ["unsupported", "false", "ms-tone--muted", "No search available", "does not offer a search"],
  ] as const)("shows the state %s", async (state, checked, tone, title, detail) => {
    routes = () => json([setting(state, { error_code: "dlna_x" })]);
    renderSection();
    await screen.findByRole("heading", { name: `Server ${state}` });
    const r = row(state);
    expect(r).toHaveClass(tone);
    const sw = within(r).getByRole("switch", { name: `Library search for Server ${state}` });
    expect(sw).toHaveAttribute("aria-checked", checked);
    expect(sw).toHaveTextContent(checked === "true" ? "On" : "Off");
    expect(within(r).getByText(title)).toBeInTheDocument();
    expect(r.querySelector(".ms-state-d")?.textContent).toContain(detail);
    if (state === "unsupported") {
      expect(sw).toBeDisabled();
      expect(within(r).queryByRole("button", { name: /Test library search/ })).toBeNull();
    }
  });

  it("has no introduction paragraph: each switch says what it changes", async () => {
    routes = () => json([setting("ok")]);
    renderSection();
    await screen.findByRole("heading", { name: "Server ok" });
    expect(document.querySelector(".ms-intro")).toBeNull();
    const r = row("ok");
    expect(within(r).getByText("Show in source dialog")).toBeInTheDocument();
    expect(within(r).getByText(/searches the whole server/)).toBeInTheDocument();
    expect(within(r).getByText(/Shown when you choose a media server/)).toBeInTheDocument();
  });

  it("explains the off state of the library search next to its switch", async () => {
    routes = () => json([setting("userOff")]);
    renderSection();
    await screen.findByRole("heading", { name: "Server userOff" });
    const r = row("userOff");
    expect(
      within(r).getByText(/only filters the open folder/, { selector: ".ms-hint" })
    ).toBeInTheDocument();
  });

  it("hides a server from the source dialog and shows it again", async () => {
    let current = setting("ok");
    routes = (_url, init) => {
      if (init?.method === "PUT") {
        current = { ...current, hidden: JSON.parse(String(init.body)).hidden };
        return json(current);
      }
      return json([current]);
    };
    renderSection();
    const sw = await screen.findByRole("switch", { name: SHOWN });
    expect(sw).toHaveAttribute("aria-checked", "true");
    await userEvent.click(sw);
    const put = calls.find(([, i]) => i?.method === "PUT");
    expect(put?.[0]).toBe("/api/dlna/servers/uuid-ok/hidden");
    expect(put?.[1]?.body).toBe('{"hidden":true}');
    await waitFor(() =>
      expect(screen.getByRole("switch", { name: SHOWN })).toHaveAttribute("aria-checked", "false")
    );
    expect(screen.getByText(/no longer appears when you choose/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("switch", { name: SHOWN }));
    await waitFor(() =>
      expect(screen.getByRole("switch", { name: SHOWN })).toHaveAttribute("aria-checked", "true")
    );
  });

  it("saves the switch at once and shows the saved row", async () => {
    let current = setting("ok");
    routes = (_url, init) => {
      if (init?.method === "PUT") {
        current = setting("userOff", { server_id: "uuid-ok", user_choice: "off" });
        return json(current);
      }
      return json([current]);
    };
    renderSection();
    await userEvent.click(await screen.findByRole("switch", { name: SEARCH }));
    expect(calls.find(([, i]) => i?.method === "PUT")?.[1]?.body).toBe('{"enabled":false}');
    expect(calls.find(([, i]) => i?.method === "PUT")?.[0]).toBe(
      "/api/dlna/servers/uuid-ok/search"
    );
    await waitFor(() =>
      expect(screen.getByRole("switch", { name: SEARCH })).toHaveAttribute("aria-checked", "false")
    );
    expect(screen.getByText("Switched off by you")).toBeInTheDocument();
  });

  it("returns the switch and reports a failed save next to it, naming the setting", async () => {
    routes = (_url, init) => (init?.method === "PUT" ? json({}, false) : json([setting("ok")]));
    renderSection();
    await userEvent.click(await screen.findByRole("switch", { name: SEARCH }));
    const error = await screen.findByRole("alert");
    expect(error).toHaveTextContent("Library search could not be saved. Try again.");
    expect(error).toHaveClass("ui-field-error");
    expect(error.querySelector("svg")).not.toBeNull();
    const sw = screen.getByRole("switch", { name: SEARCH });
    expect(sw).toHaveAttribute("aria-checked", "true");
    // Under the switch that failed, and described by it; the other switch has no error.
    expect(sw.closest(".ms-setting")).toContainElement(error);
    expect(sw).toHaveAccessibleDescription("Library search could not be saved. Try again.");
    expect(screen.getByRole("switch", { name: SHOWN })).not.toHaveAccessibleDescription();
    // The state output no longer carries the error text.
    expect(document.querySelector(".ms-state")).not.toHaveTextContent(/could not be saved/);
  });

  it("reports a failed visibility save under the visibility switch", async () => {
    routes = (_url, init) => (init?.method === "PUT" ? json({}, false) : json([setting("ok")]));
    renderSection();
    await userEvent.click(await screen.findByRole("switch", { name: SHOWN }));
    const error = await screen.findByRole("alert");
    expect(error).toHaveTextContent("Show in source dialog could not be saved");
    const sw = screen.getByRole("switch", { name: SHOWN });
    expect(sw).toHaveAttribute("aria-checked", "true");
    expect(sw.closest(".ms-setting")).toContainElement(error);
  });

  describe("re-test", () => {
    const steps = (...r: ("passed" | "slow" | "error")[]) =>
      ["dc:title", "upnp:album", "upnp:artist"].slice(0, r.length).map((field, i) => ({
        field,
        result: r[i],
        seconds: 0.42,
      }));
    const retestWith = (answer: Promise<unknown>, base = setting("autoSlow")) => {
      routes = (_url, init) => (init?.method === "POST" ? answer : json([base]));
    };
    const start = async () =>
      userEvent.click(await screen.findByRole("button", { name: /Test library search of/ }));

    it("shows the busy state with three steps while the test runs", async () => {
      retestWith(new Promise(() => {}));
      renderSection();
      await start();
      const btn = screen.getByRole("button", { name: /Testing/ });
      expect(btn).toHaveAttribute("aria-busy", "true");
      expect(btn).toHaveAttribute("aria-disabled", "true");
      // one spinner, in the button; no placeholder dots for steps that have not run
      expect(btn.querySelector(".spinner-small")).not.toBeNull();
      expect(document.querySelectorAll("li[data-s]")).toHaveLength(0);
      expect(document.querySelectorAll(".ms-steps .spinner-small")).toHaveLength(0);
      expect(
        screen.getByText("Three small searches in a row, at most 3 seconds each.")
      ).toBeInTheDocument();
      await userEvent.click(btn);
      expect(calls.filter(([, i]) => i?.method === "POST")).toHaveLength(1);
    });

    it("reports a pass that switched the search on again", async () => {
      const on = setting("ok");
      retestWith(
        json({ steps: steps("passed", "passed", "passed"), outcome: "switched_on", setting: on })
      );
      renderSection();
      await start();
      expect(
        await screen.findByText(/title search answered in 0.4 s. Library search is on again./)
      ).toBeInTheDocument();
      expect(document.querySelectorAll('li[data-s="done"]')).toHaveLength(3);
      expect(document.querySelectorAll(".ms-steps svg")).toHaveLength(3);
    });

    it("names each field's result in text, not only by icon and colour", async () => {
      retestWith(
        json({ steps: steps("passed", "slow"), outcome: "failed", setting: setting("autoSlow") })
      );
      renderSection();
      await start();
      const list = await screen.findByRole("list", { name: "Test steps" });
      const items = within(list).getAllByRole("listitem");
      expect(items).toHaveLength(2);
      expect(items[0]).toHaveTextContent(
        `Title: ${i18n.t("settings.dlnaServers.steps.result.passed")}`
      );
      expect(items[1]).toHaveTextContent(
        `Album: ${i18n.t("settings.dlnaServers.steps.result.slow")}`
      );
    });

    it("names a field that reported an error", async () => {
      retestWith(json({ steps: steps("error"), outcome: "failed", setting: setting("autoError") }));
      renderSection();
      await start();
      const list = await screen.findByRole("list", { name: "Test steps" });
      expect(within(list).getByRole("listitem")).toHaveTextContent(
        `Title: ${i18n.t("settings.dlnaServers.steps.result.error")}`
      );
    });

    it("keeps the user's choice after a pass", async () => {
      retestWith(
        json({
          steps: steps("passed", "passed", "passed"),
          outcome: "kept",
          setting: setting("userOff"),
        })
      );
      renderSection();
      await start();
      expect(await screen.findByText(/Your setting is unchanged\./)).toBeInTheDocument();
    });

    it("reports a slow step as a warning", async () => {
      retestWith(json({ steps: steps("slow"), outcome: "failed", setting: setting("autoSlow") }));
      renderSection();
      await start();
      const line = await screen.findByText("Tested again: no answer within 3 seconds.");
      expect(line).toHaveAttribute("data-tone", "warn");
      expect(document.querySelector('li[data-s="fail"]')).not.toBeNull();
    });

    it("reports a server error with its code", async () => {
      retestWith(
        json({
          steps: steps("error"),
          outcome: "failed",
          setting: setting("autoError", { error_code: "dlna_upstream_error" }),
        })
      );
      renderSection();
      await start();
      expect(
        await screen.findByText("Tested again: the server reported an error (dlna_upstream_error).")
      ).toBeInTheDocument();
    });

    it("reports a failed request", async () => {
      retestWith(json({}, false));
      renderSection();
      await start();
      expect(await screen.findByText("The test failed. Try again.")).toHaveAttribute(
        "data-tone",
        "warn"
      );
    });
  });

  it("focuses the row the URL hash points to", async () => {
    window.location.hash = "#st-dlna-uuid-userOff";
    routes = () => json([setting("ok"), setting("userOff")]);
    Element.prototype.scrollIntoView = vi.fn();
    renderSection();
    await screen.findByRole("heading", { name: "Server userOff" });
    await waitFor(() => expect(row("userOff")).toHaveFocus());
  });

  it("moves focus to the hash row once, not on later list updates", async () => {
    window.location.hash = "#st-dlna-uuid-ok";
    let current = setting("ok");
    routes = (_url, init) => {
      if (init?.method === "PUT") {
        current = { ...current, hidden: JSON.parse(String(init.body)).hidden };
        return json(current);
      }
      return json([current]);
    };
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    renderSection();
    await waitFor(() => expect(row("ok")).toHaveFocus());
    expect(scroll).toHaveBeenCalledTimes(1);
    const sw = screen.getByRole("switch", { name: SHOWN });
    await userEvent.click(sw);
    await waitFor(() =>
      expect(screen.getByRole("switch", { name: SHOWN })).toHaveAttribute("aria-checked", "false")
    );
    expect(screen.getByRole("switch", { name: SHOWN })).toHaveFocus();
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it("shows a loading line instead of an empty list", async () => {
    routes = () => new Promise(() => {});
    renderSection();
    expect(screen.getByText("Loading media servers")).toBeInTheDocument();
    expect(document.querySelector(".ms-list")).toBeNull();
  });

  it("offers a rescan when no server is known", async () => {
    routes = (url) => json(url.includes("discover=true") ? [setting("ok")] : []);
    renderSection();
    await screen.findByText("No media servers known yet");
    await userEvent.click(screen.getByRole("button", { name: "Find media servers" }));
    expect(await screen.findByRole("heading", { name: "Server ok" })).toBeInTheDocument();
    expect(calls.some(([u]) => u.endsWith("discover=true"))).toBe(true);
  });

  it("reports a list that cannot be loaded and retries it", async () => {
    let fail = true;
    routes = () => (fail ? json({}, false) : json([setting("ok")]));
    renderSection();
    expect(await screen.findByRole("alert")).toHaveTextContent("Media servers could not be loaded");
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { name: "Server ok" })).toBeInTheDocument();
  });

  it("keeps the empty state when the rescan fails and says so there", async () => {
    routes = (url) => (url.includes("discover=true") ? json({}, false) : json([]));
    renderSection();
    await userEvent.click(await screen.findByRole("button", { name: "Find media servers" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The search for media servers failed. Try again."
    );
    expect(screen.getByRole("button", { name: "Find media servers" })).toBeInTheDocument();
  });
});
