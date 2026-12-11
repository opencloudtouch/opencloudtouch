import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom";
import DeviceDiagnosis from "../../src/components/DeviceDiagnosis";
import type { DeviceDiagnosticReport } from "../../src/api/diagnostics";

vi.mock("../../src/api/diagnostics", () => ({
  getDeviceDiagnosis: vi.fn(),
  setDeviceLanguage: vi.fn(),
  deviceDiagnosisExportUrl: (id: string) => `/api/diagnostics/devices/${id}/export`,
}));

import { getDeviceDiagnosis, setDeviceLanguage } from "../../src/api/diagnostics";

const mocked = vi.mocked(getDeviceDiagnosis);
const mockedSetLanguage = vi.mocked(setDeviceLanguage);

function finding(
  code: string,
  status: "ok" | "warning" | "problem" | "unknown",
  title = `backend title ${code}`
): DeviceDiagnosticReport["findings"][number] {
  return {
    id: code.split(".")[0] ?? code,
    code,
    title,
    status,
    confidence: "verified",
    evidence: {},
    scope: "this speaker",
    impact: "backend impact",
    next_step: "backend next step",
  };
}

const REPORT: DeviceDiagnosticReport = {
  device_id: "AABBCC",
  collected_at: "2026-12-03T03:00:00Z",
  findings: [
    finding("reachable.ok", "ok"),
    finding("live.interrupted", "warning"),
    finding("marge.bose_cloud", "problem"),
    finding("future.code", "unknown", "A check this UI does not know yet"),
  ],
};

describe("DeviceDiagnosis", () => {
  it("loads only when asked and lists the findings by severity", async () => {
    mocked.mockResolvedValue(REPORT);
    render(<DeviceDiagnosis deviceId="AABBCC" />);
    expect(mocked).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Check device" }));

    const items = await screen.findAllByRole("listitem");
    expect(items.map((li) => li.dataset.status)).toEqual(["problem", "warning", "unknown", "ok"]);
    // Translated by code; next step shown for findings that need attention
    expect(within(items[0]!).getByText("The speaker still uses the Bose cloud")).toBeVisible();
    expect(within(items[0]!).getByText(/Run the setup wizard/)).toBeVisible();
    // Unknown code: the backend text is the fallback
    expect(within(items[2]!).getByText("A check this UI does not know yet")).toBeVisible();
    expect(within(items[3]!).queryByText(/Next step/)).toBeNull();
    // Status is not conveyed by colour alone
    expect(within(items[0]!).getByText("Problem")).toBeVisible();
  });

  it("offers the redacted export after a check", async () => {
    mocked.mockResolvedValue(REPORT);
    render(<DeviceDiagnosis deviceId="AABBCC" />);
    await userEvent.click(screen.getByRole("button", { name: "Check device" }));

    const link = await screen.findByRole("link", { name: "Export report" });
    expect(link).toHaveAttribute("href", "/api/diagnostics/devices/AABBCC/export");
    expect(link).toHaveAttribute("download");
  });

  it("shows an error state when the check fails", async () => {
    mocked.mockRejectedValue(new Error("boom"));
    const user = userEvent.setup();
    render(<DeviceDiagnosis deviceId="AABBCC" />);
    await user.click(screen.getByRole("button", { name: "Check device" }));

    await waitFor(() => expect(screen.getByRole("alert")).toBeVisible());
  });

  describe("language not set (Milestone 14, task 72)", () => {
    beforeEach(() => vi.resetAllMocks());

    const NOT_SET: DeviceDiagnosticReport = {
      ...REPORT,
      findings: [finding("language.not_set", "problem"), finding("reachable.ok", "ok")],
    };
    const SET: DeviceDiagnosticReport = { ...REPORT, findings: [finding("language.ok", "ok")] };

    async function openCheck() {
      render(<DeviceDiagnosis deviceId="AABBCC" />);
      await userEvent.click(screen.getByRole("button", { name: "Check device" }));
      return screen.findByRole("button", { name: "Set language" });
    }

    it("offers the action only on that finding", async () => {
      mocked.mockResolvedValue(SET);
      render(<DeviceDiagnosis deviceId="AABBCC" />);
      await userEvent.click(screen.getByRole("button", { name: "Check device" }));
      await screen.findAllByRole("listitem");
      expect(screen.queryByRole("button", { name: "Set language" })).toBeNull();
    });

    it("sets the page language after a confirmation and checks again", async () => {
      mocked.mockResolvedValueOnce(NOT_SET).mockResolvedValueOnce(SET);
      mockedSetLanguage.mockResolvedValue({ language: 3, changed: true, error: null });

      await userEvent.click(await openCheck());
      expect(mockedSetLanguage).not.toHaveBeenCalled();
      const dialog = await screen.findByRole("alertdialog");
      await userEvent.click(within(dialog).getByRole("button", { name: "Set language" }));

      expect(mockedSetLanguage).toHaveBeenCalledWith("AABBCC", "en");
      expect(await screen.findByText(/Language set/)).toBeVisible();
      await waitFor(() => expect(mocked).toHaveBeenCalledTimes(2));
      expect(await screen.findByText("The speaker's language is set")).toBeVisible();
    });

    it("cancelling writes nothing", async () => {
      mocked.mockResolvedValue(NOT_SET);
      await userEvent.click(await openCheck());
      await userEvent.click(
        within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel" })
      );
      expect(mockedSetLanguage).not.toHaveBeenCalled();
    });

    it.each([
      [
        "an error answer",
        () => mockedSetLanguage.mockResolvedValue({ language: 0, changed: false, error: "x" }),
      ],
      ["a failed request", () => mockedSetLanguage.mockRejectedValue(new Error("offline"))],
    ])("reports %s as an alert", async (_label, arrange) => {
      mocked.mockResolvedValue(NOT_SET);
      arrange();
      await userEvent.click(await openCheck());
      const dialog = await screen.findByRole("alertdialog");
      await userEvent.click(within(dialog).getByRole("button", { name: "Set language" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("could not be set");
    });
  });
});
