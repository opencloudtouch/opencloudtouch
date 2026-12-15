import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import DeviceInfoHeader from "../../src/components/wizard/DeviceInfoHeader";
import { rebootDevice, type Device } from "../../src/api/devices";
import { i18next } from "../../src/i18n";

vi.mock("../../src/api/devices", async () => {
  const actual =
    await vi.importActual<typeof import("../../src/api/devices")>("../../src/api/devices");
  return { ...actual, rebootDevice: vi.fn() };
});
const reboot = vi.mocked(rebootDevice);

const device = {
  device_id: "AABBCC112233",
  name: "Living Room",
  model: "SoundTouch 20",
  ip: "192.168.1.101",
} as Device;

describe("DeviceInfoHeader", () => {
  it("links the device icon back to the device on the presets page", () => {
    render(
      <MemoryRouter>
        <DeviceInfoHeader device={device} />
      </MemoryRouter>
    );

    const link = screen.getByRole("link", { name: /Living Room/ });
    expect(link).toHaveAttribute("href", "/?device=AABBCC112233");
    expect(link).toHaveClass("device-icon");
  });

  it("locks the reboot button with a visible reason while the device must not be restarted (WIZ-16)", () => {
    render(
      <MemoryRouter>
        <DeviceInfoHeader device={device} rebootLocked rebootLockedReason="Backup is running" />
      </MemoryRouter>
    );
    const button = screen.getByRole("button", { name: i18next.t("deviceHeader.reboot") });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAccessibleDescription("Backup is running");
    expect(screen.getByText("Backup is running")).toBeVisible();
    fireEvent.click(button);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("keeps the reboot button available by default", () => {
    render(
      <MemoryRouter>
        <DeviceInfoHeader device={device} />
      </MemoryRouter>
    );
    expect(document.querySelector(".device-reboot-btn")).toBeEnabled();
    expect(document.querySelector(".device-reboot-btn")).not.toHaveAttribute("aria-disabled");
  });

  describe("reboot result (WIZ-16)", () => {
    beforeEach(() => {
      reboot.mockReset();
    });

    async function confirmReboot() {
      render(
        <MemoryRouter>
          <DeviceInfoHeader device={device} />
        </MemoryRouter>
      );
      const status = screen.getByRole("status");
      expect(status).toBeEmptyDOMElement();
      fireEvent.click(screen.getByRole("button", { name: i18next.t("deviceHeader.reboot") }));
      const dialog = screen.getByRole("alertdialog");
      await act(async () => {
        fireEvent.click(
          within(dialog).getByRole("button", { name: i18next.t("deviceHeader.reboot") })
        );
      });
      return status;
    }

    it("shows and announces a sent reboot as a word that stays", async () => {
      vi.useFakeTimers();
      reboot.mockResolvedValue({} as never);
      const status = await confirmReboot();
      expect(status).toHaveTextContent(i18next.t("deviceHeader.sent"));
      act(() => {
        vi.advanceTimersByTime(10_000);
      });
      expect(status).toHaveTextContent(i18next.t("deviceHeader.sent"));
      vi.useRealTimers();
    });

    it("shows a failed reboot with a word in an alert", async () => {
      reboot.mockRejectedValue(new Error("offline"));
      await confirmReboot();
      expect(screen.getByRole("alert")).toHaveTextContent(i18next.t("deviceHeader.rebootFailed"));
    });
  });
});
