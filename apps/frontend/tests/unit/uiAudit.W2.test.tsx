/**
 * Acceptance of the UI audit, package W2: play dialog, radio search, station detail, DLNA.
 * The findings are named by their id (docs/testing, UA-…). Layout is checked in
 * tests/playwright/uiAudit.W2.spec.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import StationDetail from "../../src/components/StationDetail";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const detail = {
  uuid: "s1",
  name: "Radio One",
  url: "https://radio.example/live",
  homepage: "https://radio.example/start",
  favicon: null,
  tags: null,
  country: "Germany",
  codec: null,
  bitrate: null,
  provider: "tunein",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("station detail", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  const show = (props: Partial<React.ComponentProps<typeof StationDetail>> = {}) =>
    render(<StationDetail stationUuid="s1" onBack={vi.fn()} onSelect={vi.fn()} {...props} />);

  it.each(["www.radio.example", "", "javascript:alert(1)", null])(
    "shows no link and does not crash for the homepage %j (UA-017)",
    async (homepage) => {
      fetchMock.mockImplementation(async () => json({ ...detail, homepage }));
      show();
      expect(await screen.findByRole("heading", { name: "Radio One" })).toBeInTheDocument();
      expect(screen.queryByRole("link")).not.toBeInTheDocument();
    }
  );

  it("takes the focus at once and hands it to the station's name (UA-019)", async () => {
    let answer: (r: Response) => void = () => {};
    fetchMock.mockReturnValue(new Promise<Response>((r) => (answer = r)));
    const { container } = show();
    expect(container.querySelector(".sd")).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent("Loading...");
    answer(json(detail));
    expect(await screen.findByRole("heading", { name: "Radio One" })).toHaveFocus();
  });

  it("offers Retry for a failed load and repeats exactly that request (UA-076)", async () => {
    fetchMock.mockImplementationOnce(async () => json({}, 502));
    fetchMock.mockImplementation(async () => json(detail));
    show({ provider: "tunein" });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Station details");
    expect(alert).toHaveTextContent("Failed to load. Please try again.");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { name: "Radio One" })).toHaveFocus();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]![0]).toBe(fetchMock.mock.calls[0]![0]);
  });

  it("keeps the focus on Save while the save runs and saves once (UA-009)", async () => {
    fetchMock.mockImplementation(async () => json(detail));
    const onSelect = vi.fn();
    const props = { stationUuid: "s1", onBack: vi.fn(), onSelect };
    const { rerender } = render(<StationDetail {...props} />);
    const save = await screen.findByRole("button", { name: /Save/ });
    await userEvent.click(save);
    rerender(<StationDetail {...props} saving />);
    expect(save).toHaveFocus();
    expect(save).toHaveAttribute("aria-busy", "true");
    expect(save.querySelectorAll(".spinner-small")).toHaveLength(1);
    await userEvent.click(save);
    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(1));
  });
});
