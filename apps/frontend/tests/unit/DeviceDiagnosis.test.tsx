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

const Check = () => (
  <>
    <h3 id="name">Kitchen</h3>
    <DeviceDiagnosis deviceId="AABBCC" nameId="name" />
  </>
);

describe("DeviceDiagnosis", () => {
  it("loads only when asked and lists the findings by severity", async () => {
    mocked.mockResolvedValue(REPORT);
    render(<Check />);
    expect(mocked).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Check device Kitchen" }));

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

  it("names the rating with a word and the topic, and keeps fine findings to one line", async () => {
    mocked.mockResolvedValue(REPORT);
    render(<Check />);
    await userEvent.click(screen.getByRole("button", { name: "Check device Kitchen" }));
    const items = await screen.findAllByRole("listitem");
    // problem: topic above the title, tag with the word, effect and next step as labelled lines
    expect(within(items[0]!).getByText("Service address")).toBeVisible();
    expect(within(items[0]!).getByText("Problem")).toBeVisible();
    const effect = within(items[0]!).getByText(/Presets, recents and the account are not served/);
    expect(effect).toHaveTextContent(/^Effect · /);
    expect(effect.querySelector("b")).toHaveTextContent("Effect");
    expect(within(items[0]!).getByText(/Run the setup wizard/)).toHaveTextContent(/^Next step · /);
    // notice and fine use the new words
    expect(within(items[1]!).getByText("Notice")).toBeVisible();
    expect(within(items[3]!).getByText("Fine")).toBeVisible();
    // fine: the topic is the bold name, the title the one fact, no effect or next step
    expect(within(items[3]!).getByText("Reachability").tagName).toBe("STRONG");
    expect(within(items[3]!).getByText("The speaker answers")).toBeVisible();
    expect(within(items[3]!).queryByText(/Effect/)).toBeNull();
    // every finding carries a decorative icon
    for (const item of items) expect(item.querySelector(".dg-finding-icon svg")).not.toBeNull();
  });

  it("says openly that the check is read only and that the report is redacted", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-03T03:02:00Z") });
    try {
      mocked.mockResolvedValue(REPORT);
      render(<Check />);
      expect(screen.getByTestId("diagnosis-read-only")).toHaveTextContent(
        "The check only reads and changes nothing on the speaker. It repairs nothing by itself."
      );
      await userEvent.click(screen.getByRole("button", { name: "Check device Kitchen" }));
      const time = await screen.findByTestId("diagnosis-checked");
      expect(time).toHaveTextContent(
        "Checked 2 minutes ago · The report contains no IP addresses, serial numbers or account IDs."
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("is a row action, so it leaves the primary button to the page (UA-117)", () => {
    render(<Check />);
    expect(screen.getByRole("button", { name: "Check device Kitchen" })).toHaveClass("btn-outline");
  });

  it("offers the redacted export after a check", async () => {
    mocked.mockResolvedValue(REPORT);
    render(<Check />);
    await userEvent.click(screen.getByRole("button", { name: "Check device Kitchen" }));

    const link = await screen.findByRole("link", { name: "Export report Kitchen" });
    expect(link).toHaveAttribute("href", "/api/diagnostics/devices/AABBCC/export");
    expect(link).toHaveAttribute("download");
  });

  it("shows an error state when the check fails", async () => {
    mocked.mockRejectedValue(new Error("boom"));
    const user = userEvent.setup();
    render(<Check />);
    await user.click(screen.getByRole("button", { name: "Check device Kitchen" }));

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
      render(<Check />);
      await userEvent.click(screen.getByRole("button", { name: "Check device Kitchen" }));
      return screen.findByRole("button", { name: "Set language" });
    }

    it("offers the action only on that finding", async () => {
      mocked.mockResolvedValue(SET);
      render(<Check />);
      await userEvent.click(screen.getByRole("button", { name: "Check device Kitchen" }));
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

    it("shows the progress in the button and hands on the focus when it goes away (UA-093, UA-066)", async () => {
      mocked.mockResolvedValueOnce(NOT_SET).mockResolvedValueOnce(SET);
      let answer: (value: { language: number; changed: boolean; error: null }) => void = () => {};
      mockedSetLanguage.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      await userEvent.click(await openCheck());
      const dialog = await screen.findByRole("alertdialog");
      await userEvent.click(within(dialog).getByRole("button", { name: "Set language" }));
      const button = await screen.findByRole("button", { name: "Setting language …" });
      expect(button.querySelector(".spinner-small")).not.toBeNull();
      expect(button).toHaveFocus();
      answer({ language: 3, changed: true, error: null });
      const note = await screen.findByText(/Language set/);
      expect(note.closest(".wz-status--success")).not.toBeNull();
      await waitFor(() => expect(button).not.toBeInTheDocument());
      expect(screen.getByRole("button", { name: "Check device Kitchen" })).toHaveFocus();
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
