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

import { AnnouncerProvider } from "../../../src/contexts/AnnouncerContext";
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
    expect(screen.getByTestId("connection-banner")).toHaveTextContent("Connection to OCT lost");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("offers Connect now once the attempts failed", () => {
    mockStatus = "disconnected";
    mockReconnect.mockClear();
    render(<ConnectionBanner />);
    expect(screen.getByTestId("connection-banner")).toHaveTextContent("No connection to OCT");
    fireEvent.click(screen.getByRole("button", { name: "Connect now" }));
    expect(mockReconnect).toHaveBeenCalledTimes(1);
  });

  describe("read out by the announcer (UA-045)", () => {
    const page = () => (
      <AnnouncerProvider>
        <ConnectionBanner />
        <main id="main-content" tabIndex={-1} />
      </AnnouncerProvider>
    );

    it("says that the connection is lost, failed and back, each time in one region only", () => {
      mockStatus = "connected";
      const { rerender } = render(page());
      expect(screen.getByTestId("announcer-polite")).toBeEmptyDOMElement();

      mockStatus = "reconnecting";
      rerender(page());
      expect(screen.getByTestId("announcer-polite")).toHaveTextContent("Connection to OCT lost");
      expect(screen.getByTestId("announcer-assertive")).toBeEmptyDOMElement();

      mockStatus = "disconnected";
      rerender(page());
      expect(screen.getByTestId("announcer-assertive")).toHaveTextContent("No connection to OCT");
      expect(screen.getByTestId("announcer-polite")).toBeEmptyDOMElement();

      mockStatus = "connected";
      rerender(page());
      expect(screen.getByTestId("announcer-polite")).toHaveTextContent("Connected to OCT again");
      expect(screen.getByTestId("announcer-assertive")).toBeEmptyDOMElement();
    });

    it("moves the focus of Connect now to the page when the connection is back", () => {
      mockStatus = "disconnected";
      const { rerender } = render(page());
      screen.getByRole("button", { name: "Connect now" }).focus();
      mockStatus = "connected";
      rerender(page());
      expect(screen.getByRole("main")).toHaveFocus();
    });
  });
});
