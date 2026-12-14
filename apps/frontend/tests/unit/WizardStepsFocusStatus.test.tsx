/**
 * Wizard steps 3-6 (Backup, Connection, DNS, NTP): focus successor, live status and alert policy.
 *
 * WIZ-06: the button that started an action keeps focus while busy (aria-disabled, no native disabled);
 *         when the result removes it, focus moves to the success heading; the result is announced in a
 *         live region that was mounted empty.
 * WIZ-09: one alert per failure; warnings that contain buttons are not alerts.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, act, fireEvent, waitFor } from "@testing-library/react";
import React from "react";
import { i18next } from "../../src/i18n";

const mockCreateBackup = vi.fn();
const mockModifyHosts = vi.fn();
const mockPatchNtp = vi.fn();
const mockValidateHostname = vi.fn();

vi.mock("../../src/api/wizard", () => ({
  createBackup: (...a: unknown[]) => mockCreateBackup(...a),
  modifyHosts: (...a: unknown[]) => mockModifyHosts(...a),
  patchNtp: (...a: unknown[]) => mockPatchNtp(...a),
  validateHostname: (...a: unknown[]) => mockValidateHostname(...a),
  modifyConfig: vi.fn(),
  getServerInfo: vi.fn().mockResolvedValue({
    server_url: "http://oct.local:7777",
    server_ip: "192.168.1.50",
    default_port: 7777,
  }),
  detectStrategy: vi
    .fn()
    .mockResolvedValue({ proxy_available: false, strategy: "bmx_and_hosts", message: "" }),
}));

vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => (
      <div {...props}>{children}</div>
    ),
  },
  AnimatePresence: ({ children }: React.PropsWithChildren) => children,
}));

import Step4Backup from "../../src/components/wizard/Step4Backup";
import Step5ConfigModification from "../../src/components/wizard/Step5ConfigModification";
import Step6HostsModification from "../../src/components/wizard/Step6HostsModification";
import Step7NtpPatch from "../../src/components/wizard/Step7NtpPatch";

/** The step's own live region (the WizardStep "next disabled" hint is a separate status). */
function liveRegion(container: HTMLElement): HTMLElement {
  const el = container.querySelector<HTMLElement>(
    '.wizard-step-content [role="status"].visually-hidden'
  );
  if (!el) throw new Error("live region not found");
  return el;
}

function deferred<T>() {
  let resolve: (v: T) => void = () => {};
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Step4Backup (WIZ-06, WIZ-09)", () => {
  const renderStep = () =>
    render(
      <Step4Backup
        deviceId="d1"
        deviceIp="192.168.1.1"
        deviceName="Kitchen"
        onNext={vi.fn()}
        onPrevious={vi.fn()}
        onBackupComplete={vi.fn()}
      />
    );

  it("keeps focus on the busy button, sends one request, then focuses the success heading", async () => {
    const pending = deferred<unknown>();
    mockCreateBackup.mockReturnValue(pending.promise);
    const { container } = renderStep();
    const status = liveRegion(container);
    expect(status).toHaveTextContent("");

    const btn = screen.getByRole("button", { name: i18next.t("setup.wizard.step4.btnCreate") });
    btn.focus();
    await act(async () => {
      fireEvent.click(btn);
    });

    expect(document.activeElement).toBe(btn);
    expect(btn).toHaveAttribute("aria-disabled", "true");
    expect(btn).not.toBeDisabled();
    fireEvent.click(btn);
    expect(mockCreateBackup).toHaveBeenCalledTimes(1);
    expect(status).toHaveTextContent(
      i18next.t("setup.wizard.step4.progressMessage", { device: "Kitchen" })
    );

    await act(async () => {
      pending.resolve({
        success: true,
        volumes: [],
        total_size_mb: 1,
        total_duration_seconds: 2,
      });
    });

    const heading = screen.getByRole("heading", {
      name: i18next.t("setup.wizard.step4.successTitle"),
    });
    expect(document.activeElement).toBe(heading);
    expect(status).toHaveTextContent(i18next.t("setup.wizard.step4.successTitle"));
  });

  it("announces a failure with exactly one alert and keeps focus on the retry button", async () => {
    mockCreateBackup.mockRejectedValue(new Error("timeout"));
    renderStep();
    const btn = screen.getByRole("button", { name: i18next.t("setup.wizard.step4.btnCreate") });
    btn.focus();
    await act(async () => {
      fireEvent.click(btn);
    });

    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByText(i18next.t("setup.wizard.step4.nextWarning"))).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /retry/i }));
  });
});

describe("Step6HostsModification (WIZ-06)", () => {
  it("keeps focus while busy, then focuses the success heading and announces it", async () => {
    const pending = deferred<unknown>();
    mockModifyHosts.mockReturnValue(pending.promise);
    const { container } = render(
      <Step6HostsModification
        deviceId="d1"
        deviceIp="192.168.1.1"
        octIp="192.168.1.50"
        onNext={vi.fn()}
        onPrevious={vi.fn()}
        onHostsModified={vi.fn()}
      />
    );
    const status = liveRegion(container);
    const btn = screen.getByRole("button", { name: i18next.t("setup.wizard.step6.btnModify") });
    btn.focus();
    await act(async () => {
      fireEvent.click(btn);
    });

    expect(document.activeElement).toBe(btn);
    expect(btn).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(btn);
    expect(mockModifyHosts).toHaveBeenCalledTimes(1);

    await act(async () => {
      pending.resolve({ success: true, diff: "" });
    });

    const heading = screen.getByRole("heading", {
      name: i18next.t("setup.wizard.step6.successTitle"),
    });
    expect(document.activeElement).toBe(heading);
    expect(status).toHaveTextContent(i18next.t("setup.wizard.step6.successTitle"));
  });
});

describe("Step7NtpPatch (WIZ-06, WIZ-09)", () => {
  it("keeps focus while busy, then focuses the success heading and announces it", async () => {
    const pending = deferred<unknown>();
    mockPatchNtp.mockReturnValue(pending.promise);
    const { container } = render(
      <Step7NtpPatch deviceIp="192.168.1.1" onNext={vi.fn()} onPrevious={vi.fn()} />
    );
    const status = liveRegion(container);
    expect(status).toHaveTextContent("");
    const btn = screen.getByRole("button", { name: i18next.t("setup.wizard.step7.btnPatch") });
    btn.focus();
    await act(async () => {
      fireEvent.click(btn);
    });

    expect(document.activeElement).toBe(btn);
    expect(btn).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(btn);
    expect(mockPatchNtp).toHaveBeenCalledTimes(1);

    await act(async () => {
      pending.resolve({ success: true, message: "NTP set" });
    });

    const heading = screen.getByRole("heading", {
      name: i18next.t("setup.wizard.step7.successTitle"),
    });
    expect(document.activeElement).toBe(heading);
    expect(status).toHaveTextContent(i18next.t("setup.wizard.step7.successTitle"));
  });

  it("does not render the static optional notice as a live region", () => {
    render(<Step7NtpPatch deviceIp="192.168.1.1" onNext={vi.fn()} onPrevious={vi.fn()} />);
    const notice = screen.getByText(i18next.t("setup.wizard.step7.optionalNotice"));
    expect(notice.closest('output, [role="status"], [role="alert"]')).toBeNull();
  });
});

describe("Step5ConfigModification (WIZ-09)", () => {
  it("shows the reachability warning with its button outside any alert and announces it via status", async () => {
    mockValidateHostname.mockResolvedValue({
      resolvable: false,
      resolved_ip: null,
      matches_expected: null,
      oct_reachable: true,
      error: null,
      oct_error: null,
    });
    const { container } = render(
      <Step5ConfigModification
        deviceId="d1"
        deviceIp="192.168.1.1"
        octUrl="http://oct.local:7777"
        onNext={vi.fn()}
        onPrevious={vi.fn()}
        onConfigModified={vi.fn()}
      />
    );
    const btn = await screen.findByRole("button", {
      name: new RegExp(i18next.t("setup.wizard.step5.btnApply")),
    });
    await act(async () => {
      fireEvent.click(btn);
    });

    const warning = await waitFor(() => {
      const el = container.querySelector('[data-test="dns-warning"]');
      if (!el) throw new Error("no warning yet");
      return el;
    });
    expect(warning).not.toHaveAttribute("role", "alert");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(liveRegion(container)).toHaveTextContent(
      i18next.t("setup.wizard.step5.dnsWarningTitle")
    );
  });
});
