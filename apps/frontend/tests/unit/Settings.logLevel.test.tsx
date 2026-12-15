/**
 * SET-14: the log level (three options) is a radio group with label, consequence and control.
 * SET-11: the logging section shows its own loading and error state; the rest of the page does not wait.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import Settings from "../../src/pages/Settings";
import { QueryWrapper } from "../utils/reactQueryTestUtils";
import { ToastProvider } from "../../src/contexts/ToastContext";

type LevelResponse = "ok" | "fail" | "hold";
let levelResponse: LevelResponse;
const fetchMock = vi.fn();

const renderSettings = () =>
  render(
    <QueryWrapper>
      <ToastProvider>
        <Settings />
      </ToastProvider>
    </QueryWrapper>
  );

const group = () => screen.getByRole("group", { name: "Log Level" });

describe("Settings log level", () => {
  beforeEach(() => {
    levelResponse = "ok";
    fetchMock.mockImplementation((url: string, options?: RequestInit) => {
      if (url.startsWith("/api/dlna/search-settings"))
        return Promise.resolve({ ok: true, json: async () => [] });
      if (url === "/api/logs/level" && options?.method === "PUT") {
        const { level } = JSON.parse(options.body as string) as { level: string };
        return Promise.resolve({ ok: true, json: async () => ({ level }) });
      }
      if (url === "/api/logs/level") {
        if (levelResponse === "hold") return new Promise(() => {});
        if (levelResponse === "fail") return Promise.resolve({ ok: false, status: 500 });
        return Promise.resolve({ ok: true, json: async () => ({ level: "INFO" }) });
      }
      return new Promise(() => {});
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("offers the three levels as a named radio group, not as a select", async () => {
    renderSettings();
    const radios = await within(group()).findAllByRole("radio");
    expect(radios.map((r) => r.getAttribute("value"))).toEqual(["CRITICAL", "INFO", "DEBUG"]);
    expect(screen.getByRole("radio", { name: "Info" })).toBeChecked();
    expect(screen.queryByRole("combobox", { name: /log level/i })).not.toBeInTheDocument();
  });

  it("describes the consequence between label and options", async () => {
    renderSettings();
    await within(group()).findAllByRole("radio");
    const hintId = group().getAttribute("aria-describedby");
    expect(hintId).toBeTruthy();
    const hint = document.getElementById(hintId!);
    expect(hint).toHaveTextContent(/settings\.logging\.levelHint|Debug/);
    // order: legend, consequence, options
    const legend = group().querySelector("legend")!;
    const firstRadio = within(group()).getAllByRole("radio")[0]!;
    expect(legend.compareDocumentPosition(hint!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      hint!.compareDocumentPosition(firstRadio) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("saves the chosen level and checks it", async () => {
    renderSettings();
    fireEvent.click(await screen.findByRole("radio", { name: "Debug" }));
    await waitFor(() => expect(screen.getByRole("radio", { name: "Debug" })).toBeChecked());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/logs/level",
      expect.objectContaining({ method: "PUT", body: JSON.stringify({ level: "DEBUG" }) })
    );
  });

  it("shows loading inside the logging section while the rest of the page is usable", () => {
    levelResponse = "hold";
    renderSettings();
    expect(within(group()).queryAllByRole("radio")).toHaveLength(0);
    expect(
      within(group()).getByText(/settings\.logging\.levelLoading|Loading log level/)
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Scan Now" })).toBeInTheDocument();
    expect(screen.getByPlaceholderText("192.168.1.10")).toBeInTheDocument();
  });

  it("shows a load error with retry inside the logging section only", async () => {
    levelResponse = "fail";
    renderSettings();
    const alert = await within(group()).findByRole("alert");
    expect(alert).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Scan Now" })).toBeInTheDocument();

    levelResponse = "ok";
    fireEvent.click(within(group()).getByRole("button", { name: /retry/i }));
    expect(await screen.findByRole("radio", { name: "Info" })).toBeChecked();
    expect(within(group()).queryByRole("alert")).not.toBeInTheDocument();
  });
});
