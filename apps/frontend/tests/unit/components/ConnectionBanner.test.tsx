import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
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

describe("ConnectionBanner", () => {
  it.each<ConnectionStatus>(["connecting", "connected"])("shows nothing while %s", (status) => {
    mockStatus = status;
    const { container } = render(<ConnectionBanner />);
    expect(container).toBeEmptyDOMElement();
  });

  it("says it reconnects by itself, without a button, during the automatic attempts", () => {
    mockStatus = "reconnecting";
    render(<ConnectionBanner />);
    expect(screen.getByRole("status")).toHaveTextContent("Connection to OCT lost");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("offers Connect now once the attempts failed", () => {
    mockStatus = "disconnected";
    mockReconnect.mockClear();
    render(<ConnectionBanner />);
    expect(screen.getByRole("alert")).toHaveTextContent("No connection to OCT");
    fireEvent.click(screen.getByRole("button", { name: "Connect now" }));
    expect(mockReconnect).toHaveBeenCalledTimes(1);
  });
});
