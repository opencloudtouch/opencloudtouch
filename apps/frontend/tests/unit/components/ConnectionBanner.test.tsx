import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import type { ConnectionStatus } from "../../../src/hooks/useDeviceEvents";

let mockStatus: ConnectionStatus = "connected";
const mockReconnect = vi.fn();
vi.mock("../../../src/contexts/DeviceEventContext", () => ({
  useDeviceEventContext: () => ({
    status: mockStatus,
    reconnect: mockReconnect,
    subscribe: () => () => {},
    connected: mockStatus === "connected",
  }),
}));

import ConnectionBanner from "../../../src/components/ConnectionBanner";

const polite = () => screen.getByTestId("connection-live-polite");
const assertive = () => screen.getByTestId("connection-live-assertive");

describe("ConnectionBanner", () => {
  it.each<ConnectionStatus>(["connecting", "connected"])("shows nothing while %s", (status) => {
    mockStatus = status;
    render(<ConnectionBanner />);
    expect(screen.queryByTestId("connection-banner")).not.toBeInTheDocument();
    expect(polite()).toBeEmptyDOMElement();
    expect(assertive()).toBeEmptyDOMElement();
  });

  it("says it reconnects by itself, without a button, during the automatic attempts", () => {
    mockStatus = "reconnecting";
    render(<ConnectionBanner />);
    expect(polite()).toHaveTextContent("Connection to OCT lost");
    expect(assertive()).toBeEmptyDOMElement();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("offers Connect now once the attempts failed", () => {
    mockStatus = "disconnected";
    mockReconnect.mockClear();
    render(<ConnectionBanner />);
    expect(assertive()).toHaveTextContent("No connection to OCT");
    expect(polite()).toBeEmptyDOMElement();
    fireEvent.click(within(assertive()).getByRole("button", { name: "Connect now" }));
    expect(mockReconnect).toHaveBeenCalledTimes(1);
  });

  // SHELL-08: live regions exist before their text changes; no role switch in place
  it("keeps the labelled region and both live regions mounted across all states", () => {
    mockStatus = "connected";
    const { rerender } = render(<ConnectionBanner />);
    const region = screen.getByTestId("connection-region");
    const politeRegion = polite();
    const assertiveRegion = assertive();
    expect(region.tagName).toBe("SECTION");
    expect(region).toHaveAttribute("aria-label");
    expect(politeRegion).toHaveAttribute("aria-live", "polite");
    expect(assertiveRegion).toHaveAttribute("aria-live", "assertive");

    for (const status of ["reconnecting", "disconnected", "connected"] as const) {
      mockStatus = status;
      rerender(<ConnectionBanner />);
      expect(screen.getByTestId("connection-region")).toBe(region);
      expect(polite()).toBe(politeRegion);
      expect(assertive()).toBe(assertiveRegion);
    }
    // no element switches between role=status and role=alert
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
