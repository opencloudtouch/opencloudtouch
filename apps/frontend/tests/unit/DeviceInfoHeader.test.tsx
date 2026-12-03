import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import DeviceInfoHeader from "../../src/components/wizard/DeviceInfoHeader";
import type { Device } from "../../src/api/devices";

const device = {
  device_id: "AABBCC112233",
  name: "Living Room",
  model: "SoundTouch 20",
  ip: "192.168.1.101",
} as Device;

describe("DeviceInfoHeader", () => {
  it("links the device name back to the device on the presets page", () => {
    render(
      <MemoryRouter>
        <DeviceInfoHeader device={device} />
      </MemoryRouter>,
    );

    const link = screen.getByRole("link", { name: /Living Room/ });
    expect(link).toHaveAttribute("href", "/?device=AABBCC112233");
    expect(link).toHaveTextContent("Living Room");
  });

  it("disables the reboot button while the device must not be restarted", () => {
    render(
      <MemoryRouter>
        <DeviceInfoHeader device={device} rebootLocked />
      </MemoryRouter>,
    );
    expect(screen.getByRole("button", { name: "Reboot device" })).toBeDisabled();
    expect(screen.getByText("Not available while the restore is running")).toBeInTheDocument();
  });

  it("shows the model and the IP address next to the name", () => {
    render(
      <MemoryRouter>
        <DeviceInfoHeader device={device} />
      </MemoryRouter>,
    );
    expect(screen.getByText("SoundTouch 20")).toBeInTheDocument();
    expect(screen.getByText("192.168.1.101")).toBeInTheDocument();
  });

  it("keeps the reboot button enabled by default", () => {
    render(
      <MemoryRouter>
        <DeviceInfoHeader device={device} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("button", { name: "Reboot device" })).toBeEnabled();
  });
});
