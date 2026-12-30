import { beforeEach, describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import DeviceInfoHeader from "../../src/components/wizard/DeviceInfoHeader";
import type { Device } from "../../src/api/devices";

const rebootDevice = vi.hoisted(() => vi.fn());
vi.mock("../../src/api/devices", () => ({ rebootDevice }));
beforeEach(() => {
  rebootDevice.mockReset();
});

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

  const reboot = () => screen.getByRole("button", { name: "Reboot device" });

  it("locks the restart while a step works on the speaker, and says why (UA-024)", () => {
    render(
      <MemoryRouter>
        <DeviceInfoHeader device={device} rebootLocked />
      </MemoryRouter>
    );
    // aria-disabled, not disabled: a step may lock it while it holds the focus
    expect(reboot()).toHaveAttribute("aria-disabled", "true");
    expect(reboot()).toBeEnabled();
    fireEvent.click(reboot());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(reboot()).toHaveAccessibleDescription(/while this step works on the device/);
    expect(screen.getByText(/while this step works on the device/)).toBeVisible();
  });

  it("keeps the restart enabled by default", () => {
    render(
      <MemoryRouter>
        <DeviceInfoHeader device={device} />
      </MemoryRouter>
    );
    expect(reboot()).toBeEnabled();
    expect(reboot()).not.toHaveAttribute("aria-describedby");
  });

  const confirm = async () => {
    fireEvent.click(reboot());
    expect(screen.getByRole("alertdialog")).toHaveTextContent("about one to two minutes"); // UA-072
    await act(async () => {
      fireEvent.click(screen.getByTestId("confirm-dialog-confirm"));
    });
  };

  it("a failed restart keeps its label and says what happened until the next action (UA-086)", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    rebootDevice.mockRejectedValue(new Error("RAW"));
    render(
      <MemoryRouter>
        <DeviceInfoHeader device={device} />
      </MemoryRouter>
    );
    await confirm();
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Restart not sent. The speaker keeps running."
    );
    expect(document.body).not.toHaveTextContent("RAW");
    expect(reboot()).toBeEnabled();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    vi.useRealTimers();
  });

  it("shows the running request in the button and sends it once (UA-048)", async () => {
    let done: () => void = () => undefined;
    rebootDevice.mockReturnValue(new Promise<void>((resolve) => (done = resolve)));
    render(
      <MemoryRouter>
        <DeviceInfoHeader device={device} />
      </MemoryRouter>
    );
    await confirm();
    const sending = screen.getByRole("button", { name: "Sending …" });
    expect(sending.querySelector(".spinner-small")).not.toBeNull();
    fireEvent.click(sending);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await act(async () => done());
    expect(screen.getByRole("status")).toHaveTextContent(/Restart command sent/);
    expect(rebootDevice).toHaveBeenCalledTimes(1);
  });
});
