/**
 * Step9Completion: the summary lists only recorded results (WIZ-05) and Done waits for the save,
 * showing a failure with Retry (WIZ-04).
 */
import { describe, it, expect, vi } from "vitest";
import type React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import Step9Completion from "../../src/components/wizard/Step9Completion";
import type { SetupOutcomes } from "../../src/components/wizard/setupOutcome";
import { i18next } from "../../src/i18n";

const ALL_DONE: SetupOutcomes = {
  1: "done",
  2: "done",
  3: "done",
  4: "done",
  5: "done",
  6: "done",
  7: "done",
};

function renderStep(props: Partial<React.ComponentProps<typeof Step9Completion>> = {}) {
  return render(
    <Step9Completion
      deviceName="Kitchen"
      backupPath="/media/usb/oct-backup"
      ntpServer={null}
      outcomes={ALL_DONE}
      onFinish={vi.fn().mockResolvedValue(undefined)}
      {...props}
    />
  );
}

const backupCreated = () => i18next.t("setup.wizard.step9.summaryItem3");

describe("Step9Completion summary (WIZ-05)", () => {
  it("lists a created backup only when the backup step was done", () => {
    renderStep();
    expect(screen.getByText(backupCreated())).toBeInTheDocument();
  });

  it.each(["skipped", "failed"] as const)(
    "never lists the backup as created when it was %s",
    (outcome) => {
      renderStep({ outcomes: { ...ALL_DONE, 3: outcome }, backupPath: null });
      expect(screen.queryByText(backupCreated())).not.toBeInTheDocument();
      expect(screen.getByText(i18next.t("setup.wizard.step9.noBackupTitle"))).toBeInTheDocument();
    }
  );

  it("lists only the steps that were recorded as done", () => {
    renderStep({ outcomes: { 1: "done", 2: "done" }, backupPath: null });
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toContain(i18next.t("setup.wizard.step9.summaryItem1"));
    expect(items).toContain(i18next.t("setup.wizard.step9.summaryItem2"));
    expect(items).not.toContain(i18next.t("setup.wizard.step9.summaryItem4"));
    expect(items).not.toContain(i18next.t("setup.wizard.step9.summaryItem6"));
  });

  it("lists the NTP server only when the NTP step was done", () => {
    renderStep({ outcomes: { ...ALL_DONE, 6: "skipped" }, ntpServer: null });
    expect(screen.queryByText(/NTP/)).not.toBeInTheDocument();
  });
});

describe("Step9Completion finish (WIZ-04)", () => {
  it("waits for the save, keeps focus on Done while busy and sends once", async () => {
    let resolve: () => void = () => {};
    const onFinish = vi.fn(() => new Promise<void>((r) => (resolve = r)));
    renderStep({ onFinish });
    const done = screen.getByRole("button", { name: i18next.t("setup.wizard.step9.btnDone") });
    done.focus();
    await act(async () => {
      fireEvent.click(done);
    });
    expect(done).toHaveAttribute("aria-disabled", "true");
    expect(done).not.toBeDisabled();
    expect(document.activeElement).toBe(done);
    fireEvent.click(done);
    expect(onFinish).toHaveBeenCalledTimes(1);
    await act(async () => resolve());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows a failed save as an alert and offers Retry", async () => {
    const onFinish = vi
      .fn()
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce(undefined);
    renderStep({ onFinish });
    const done = screen.getByRole("button", { name: i18next.t("setup.wizard.step9.btnDone") });
    done.focus();
    await act(async () => {
      fireEvent.click(done);
    });

    expect(screen.getByRole("alert")).toHaveTextContent(
      i18next.t("setup.wizard.step9.finishErrorTitle")
    );
    const retry = screen.getByRole("button", { name: i18next.t("common.retry") });
    expect(retry).toBe(done);
    expect(document.activeElement).toBe(retry);

    await act(async () => {
      fireEvent.click(retry);
    });
    expect(onFinish).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
