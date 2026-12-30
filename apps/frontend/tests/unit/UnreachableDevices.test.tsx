import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import UnreachableDevices from "../../src/components/UnreachableDevices";
import { QueryWrapper } from "../utils/reactQueryTestUtils";

const renderIt = (devices: { ip: string; name?: string }[]) =>
  render(
    <QueryWrapper>
      <UnreachableDevices devices={devices} />
    </QueryWrapper>
  );

afterEach(() => vi.unstubAllGlobals());

describe("UnreachableDevices", () => {
  it("renders nothing without failed speakers", () => {
    const { container } = renderIt([]);
    expect(container).toBeEmptyDOMElement();
  });

  it("names the speaker by address when the event carries no name, and by name when it does", () => {
    renderIt([{ ip: "192.168.1.57" }, { ip: "192.168.1.58", name: "Bedroom" }]);
    expect(screen.getByRole("status")).toHaveTextContent("2 speakers not reachable");
    expect(screen.getByText("192.168.1.57")).toBeInTheDocument();
    expect(screen.getByText("Bedroom")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check again 192.168.1.57" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Check again Bedroom 192.168.1.58" })
    ).toBeInTheDocument();
  });

  it("checks only that speaker through the probe endpoint and confirms it", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ device_id: "X", ip: "192.168.1.57", name: "Bad", model: "ST10" }),
    });
    vi.stubGlobal("fetch", fetchMock);
    renderIt([{ ip: "192.168.1.57" }]);

    fireEvent.click(screen.getByRole("button", { name: "Check again 192.168.1.57" }));
    expect(screen.getByRole("button", { name: /^Checking …/ })).toHaveAttribute(
      "aria-disabled",
      "true"
    );
    await screen.findByText(/192\.168\.1\.57 was added/);

    const probe = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/api/devices/probe"));
    expect(probe?.[1]).toMatchObject({
      method: "POST",
      body: JSON.stringify({ ip: "192.168.1.57" }),
    });
  });

  it("says so and keeps the button when the speaker still does not answer", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue({ ok: false, status: 404, json: async () => ({}), text: async () => "" })
    );
    renderIt([{ ip: "192.168.1.57" }]);
    fireEvent.click(screen.getByRole("button", { name: "Check again 192.168.1.57" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("192.168.1.57 still does not answer")
    );
    expect(screen.getByRole("button", { name: "Check again 192.168.1.57" })).toBeEnabled();
  });
});
