import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom";
import DeviceDiagnosis from "../../src/components/DeviceDiagnosis";
import type { DeviceDiagnosticReport } from "../../src/api/diagnostics";

vi.mock("../../src/api/diagnostics", () => ({
  getDeviceDiagnosis: vi.fn(),
  deviceDiagnosisExportUrl: (id: string) => `/api/diagnostics/devices/${id}/export`,
}));

import { getDeviceDiagnosis } from "../../src/api/diagnostics";

const mocked = vi.mocked(getDeviceDiagnosis);

function finding(
  code: string,
  status: "ok" | "warning" | "problem" | "unknown",
  title = `backend title ${code}`
): DeviceDiagnosticReport["findings"][number] {
  return {
    id: code.split(".")[0],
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
    expect(items.map((li) => li.dataset.status)).toEqual([
      "problem",
      "warning",
      "unknown",
      "ok",
    ]);
    // Translated by code; next step shown for findings that need attention
    expect(within(items[0]).getByText("The speaker still uses the Bose cloud")).toBeVisible();
    expect(within(items[0]).getByText(/Run the setup wizard/)).toBeVisible();
    // Unknown code: the backend text is the fallback
    expect(within(items[2]).getByText("A check this UI does not know yet")).toBeVisible();
    expect(within(items[3]).queryByText(/Next step/)).toBeNull();
    // Status is not conveyed by colour alone
    expect(within(items[0]).getByText("Problem")).toBeVisible();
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
});
