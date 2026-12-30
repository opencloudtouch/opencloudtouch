/** Regression tests of the UI audit for settings, welcome, About and the recovery pages (package W5). */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { UI_LOCALES } from "../../src/i18n";
import { isNewerVersion } from "../../src/pages/aboutUtils";
import Settings from "../../src/pages/Settings";
import { isValidIp } from "../../src/utils/ipAddress";
import { QueryWrapper } from "../utils/reactQueryTestUtils";

type Answer = () => Promise<unknown>;
const ok = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: async () => body });
const refused = (status: number) =>
  Promise.resolve({ ok: false, status, json: async () => ({}), text: async () => "{}" });

describe("Settings", () => {
  let level: Answer;
  let setLevel: (wanted: string) => Promise<unknown>;
  let probe: Answer;
  let download: Answer;
  let written: string[];

  beforeEach(() => {
    written = [];
    level = () => ok({ level: "INFO" });
    setLevel = (wanted) => ok({ level: wanted });
    probe = () => ok({ device_id: "X", ip: "10.0.0.7", name: "Kitchen", model: "ST10" });
    download = () => new Promise(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      if (url === "/api/logs/level") {
        if (init?.method !== "PUT") return level();
        const wanted = JSON.parse(String(init.body)).level as string;
        written.push(wanted);
        return setLevel(wanted);
      }
      if (url === "/api/devices/probe") return probe();
      if (url === "/api/logs/backend") return download();
      return ok([]);
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const show = () =>
    render(
      <QueryWrapper>
        <MemoryRouter>
          <Settings />
        </MemoryRouter>
      </QueryWrapper>
    );
  const levelSelect = () => screen.findByRole<HTMLSelectElement>("combobox", { name: "Log level" });
  const logging = () => screen.getByRole("region", { name: "Logging" });
  const addIp = async (ip: string) => {
    const input = screen.getByRole("textbox", { name: "Device IP address" });
    fireEvent.change(input, { target: { value: ip } });
    const button = screen.getByRole("button", { name: "+ Add" });
    button.focus();
    fireEvent.click(button);
    return input;
  };

  it("writes only the last of three quick choices and keeps the focus (UA-068, UA-009)", async () => {
    show();
    const select = await levelSelect();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    select.focus();
    for (const value of ["DEBUG", "CRITICAL", "DEBUG"])
      fireEvent.change(select, { target: { value } });
    expect(select).toHaveValue("DEBUG");
    expect(written).toEqual([]);
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(written).toEqual(["DEBUG"]);
    expect(select).toHaveFocus();
    expect(select).toBeEnabled();
    expect(within(logging()).getByText("Saved")).toBeInTheDocument();
    // stays, unlike a toast (UA-125)
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(within(logging()).getByText("Saved")).toBeInTheDocument();
  });

  it("writes at once when the field is left", async () => {
    show();
    const select = await levelSelect();
    fireEvent.change(select, { target: { value: "DEBUG" } });
    fireEvent.blur(select);
    await waitFor(() => expect(written).toEqual(["DEBUG"]));
  });

  it("goes back to the stored level when saving fails, with Retry (UA-124)", async () => {
    setLevel = () => refused(500);
    show();
    const select = await levelSelect();
    fireEvent.change(select, { target: { value: "DEBUG" } });
    fireEvent.blur(select);
    expect(await within(logging()).findByRole("alert")).toHaveTextContent(
      "Could not change log level"
    );
    expect(select).toHaveValue("INFO");
    setLevel = (wanted) => ok({ level: wanted });
    fireEvent.click(within(logging()).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(select).toHaveValue("DEBUG"));
    expect(select).toHaveFocus();
    await waitFor(() => expect(within(logging()).queryByRole("alert")).toBeNull());
  });

  it("shows no level while it is unknown, and an unlisted one as it is (UA-124)", async () => {
    level = () => refused(500);
    show();
    expect(screen.getByText("Loading log level …")).toBeInTheDocument();
    expect(await within(logging()).findByRole("alert")).toHaveTextContent(
      "The log level could not be loaded. It is unchanged."
    );
    expect(screen.queryByRole("combobox")).toBeNull();
    level = () => ok({ level: "WARNING" });
    fireEvent.click(within(logging()).getByRole("button", { name: "Retry" }));
    expect(await levelSelect()).toHaveValue("WARNING");
    expect(document.activeElement).not.toBe(document.body);
  });

  it("blames the address only when nobody answers there (UA-130)", async () => {
    probe = () => Promise.reject(new TypeError("Failed to fetch"));
    show();
    const input = await addIp("10.0.0.7");
    const alert = await screen.findByRole("alert");
    expect(alert).not.toHaveTextContent("No device found");
    fireEvent.change(input, { target: { value: "10.0.0.8" } });
    expect(screen.queryByRole("alert")).toBeNull();
    probe = () => refused(404);
    await addIp("10.0.0.8");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No device found at 10.0.0.8. Check the address"
    );
  });

  it("confirms the added speaker at the field, without losing the focus (UA-125, UA-009)", async () => {
    show();
    const input = await addIp("10.0.0.7");
    const button = screen.getByRole("button", { name: "Searching..." });
    expect(button).toHaveFocus();
    expect(input).toHaveAttribute("readonly");
    const added = await screen.findByText("Kitchen (10.0.0.7) added");
    expect(added.closest("form")).toBe(input.closest("form"));
    expect(document.querySelector(".toast")).toBeNull();
    expect(button).toHaveFocus();
  });

  it("downloads once however often it is pressed (UA-009)", async () => {
    const post = vi.fn(() => new Promise(() => {}));
    download = post;
    show();
    const button = screen.getByRole("button", { name: "Download logs" });
    button.focus();
    fireEvent.click(button);
    fireEvent.click(button);
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("has one primary button, titles inside the cards and one row per setting (UA-117, UA-193, UA-132)", async () => {
    show();
    await levelSelect();
    expect(document.querySelectorAll(".btn-primary")).toHaveLength(1);
    for (const title of screen.getAllByRole("heading", { level: 2 }))
      expect(title.closest(".ui-card")).not.toBeNull();
    for (const label of ["Automatic search", "Log level", "Log file"]) {
      const row = screen.getByText(label).closest(".ui-setting");
      expect(row?.querySelector(".ui-setting-hint")).not.toBeNull();
      expect(row?.querySelector(".ui-setting-control :is(button, select)")).not.toBeNull();
    }
  });
});

describe("helpers", () => {
  it.each(["10.0.0.1", "192.168.1.255", "0.0.0.0"])("accepts %s", (ip) =>
    expect(isValidIp(ip)).toBe(true)
  );
  it.each(["19", "999.1.1.1", "1.2.3", "1.2.3.4.5", "01.2.3.4", "1.2.3.a", ""])(
    "refuses '%s' (UA-121)",
    (ip) => expect(isValidIp(ip)).toBe(false)
  );
  it.each([
    ["3.0.1", "3.0.0", true],
    ["3.10.0", "3.9.0", true],
    ["3.0.0", "3.1.0", false],
    ["3.1.0", "3.1.0", false],
    ["3.1", "3.1.0", false],
    ["3.1.0", "3.1.0-rc.1", true],
    ["3.1.0-rc.1", "3.1.0", false],
    ["3.1.0-rc.10", "3.1.0-rc.9", true],
  ])("release %s after %s: %s (UA-116)", (latest, current, newer) =>
    expect(isNewerVersion(latest, current)).toBe(newer)
  );
});

const read = (path: string) => readFileSync(resolve("src", path), "utf8");

describe("styles", () => {
  it("About has no endless or decorative animation (UA-016, UA-095)", () => {
    expect(read("pages/About.css")).not.toMatch(/animation|@keyframes/);
  });

  it("the log level opens the same round list as every select (UA-128)", () => {
    expect(read("pages/Settings.css")).not.toMatch(/appearance/);
  });
});

describe("texts", () => {
  type Tree = { [key: string]: string | Tree };
  const text = (locale: string, key: string) => {
    let node: string | Tree | undefined = JSON.parse(read(`i18n/locales/${locale}.json`)) as Tree;
    for (const part of key.split(".")) node = typeof node === "object" ? node[part] : undefined;
    return typeof node === "string" ? node : "";
  };

  it.each(UI_LOCALES)("%s: the step names the button it means (UA-129)", (locale) => {
    expect(text(locale, "discovery.step2Desc")).toContain("{{button}}");
  });

  it.each(["en", "de"])("%s: labels have at most three words (UA-183)", (locale) => {
    for (const key of ["searchNow", "addByIp", "unreachable.recheck"])
      expect(text(locale, `discovery.${key}`).split(" ").length).toBeLessThanOrEqual(3);
  });

  it.each(["en", "de"])("%s: consequence lines are one short sentence (UA-184)", (locale) => {
    for (const key of [
      "deviceDiscovery.autoDescription",
      "deviceDiscovery.manualDescription",
      "logging.levelHint",
      "logging.downloadDescription",
      "dlnaServers.usedIn",
      "dlnaServers.searchHint.on",
      "dlnaServers.searchHint.off",
      "dlnaServers.searchHint.unsupported",
      "dlnaServers.visibleHint.on",
      "dlnaServers.visibleHint.off",
    ]) {
      const hint = text(locale, `settings.${key}`);
      expect(hint.split(" ").length, hint).toBeLessThanOrEqual(12);
      expect(hint.match(/[.!?](\s|$)/g), hint).toHaveLength(1);
    }
  });
});
