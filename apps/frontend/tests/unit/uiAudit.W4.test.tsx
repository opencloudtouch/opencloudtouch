/** Acceptance tests of the UI audit for the zones page (package W4), with the real child components. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import MultiRoom from "../../src/pages/MultiRoom";
import type { UseZonesResult } from "../../src/hooks/useZones";
import type { ZoneInfo } from "../../src/api/zones";

const zone = (...ids: string[]): ZoneInfo => ({
  master_id: ids[0]!,
  master_ip: "192.0.2.1",
  is_master: true,
  members: ids.map((id, i) => ({
    device_id: id,
    ip_address: "192.0.2.1",
    role: i === 0 ? "master" : "slave",
    name: `Speaker ${id}`,
  })),
});
const devices = ["A", "B", "C", "D", "E"].map((id) => ({
  device_id: id,
  name: `Speaker ${id}`,
  model: "SoundTouch 20",
}));

const zones: UseZonesResult = {
  zones: [],
  isLoading: false,
  error: null,
  createZone: vi.fn(),
  dissolveZone: vi.fn(),
  addMembers: vi.fn(),
  removeMembers: vi.fn(),
  changeMaster: vi.fn(),
  refetch: vi.fn(),
};
let offline = "";
const showToast = vi.fn();

vi.mock("../../src/hooks/useZones", () => ({ useZones: () => zones }));
vi.mock("../../src/contexts/DeviceEventContext", () => ({
  useDeviceEventContext: () => ({ subscribe: () => () => {}, connected: true }),
}));
vi.mock("../../src/contexts/ToastContext", () => ({ useToast: () => ({ show: showToast }) }));
vi.mock("../../src/hooks/useVolume", () => ({
  useVolume: () => ({ volume: 40, muted: false, setDeviceVolume: vi.fn(), toggleMute: vi.fn() }),
}));
vi.mock("../../src/hooks/useNowPlaying", () => ({
  useNowPlaying: (id: string) => ({
    nowPlaying: null,
    loading: false,
    deviceOffline: id === offline,
  }),
}));
vi.mock("../../src/api/stereoPairs", async (original) => ({
  ...(await original<object>()),
  getStereoPairs: vi.fn(async () => []),
}));

const show = async () => {
  const view = render(
    <MemoryRouter>
      <MultiRoom devices={devices} />
    </MemoryRouter>
  );
  await act(async () => {}); // the stereo pairs are loaded
  return view;
};
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const box = (id: string) => screen.getByRole("checkbox", { name: `Speaker ${id}` });

describe("zones page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    offline = "";
    Object.assign(zones, { zones: [zone("A", "B")], isLoading: false, error: null });
  });

  it("no two controls of the zones share a name (UA-007, UA-119)", async () => {
    zones.zones = [zone("A", "B"), zone("C", "D")];
    await show();
    const cards = screen
      .getAllByRole("list")
      .filter((list) => list.classList.contains("zn-members"));
    expect(cards.map((list) => within(list).getAllByRole("listitem").length)).toEqual([2, 2]);
    expect(within(cards[0]!).getByRole("slider", { name: "Volume: Speaker A" })).toBeVisible();
    const names = [...document.querySelectorAll(".zn :is(button, input)")].map(
      (el) => el.getAttribute("aria-label") ?? el.textContent
    );
    expect(names).toHaveLength(14);
    expect(new Set(names).size).toBe(names.length);
  });

  it("Edit goes to the selection, Cancel back to the button; Cancel comes first (UA-110, UA-066, UA-191)", async () => {
    await show();
    fireEvent.click(button("Edit: Speaker A zone"));
    expect(screen.getByRole("heading", { name: "Edit zone: Speaker A zone" })).toHaveFocus();
    const actions = document.querySelectorAll(".mr-bar-actions button");
    expect([...actions].map((b) => b.textContent)).toEqual(["Cancel", "Update zone"]);
    fireEvent.click(button("Cancel"));
    expect(button("Edit: Speaker A zone")).toHaveFocus();
  });

  it("Set as master hands the focus to the checkbox of that speaker (UA-066)", async () => {
    zones.zones = [];
    await show();
    fireEvent.click(box("A"));
    fireEvent.click(box("B"));
    fireEvent.click(button("Set as master: Speaker B"));
    expect(box("B")).toHaveFocus();
  });

  it("an update says so, keeps the focus and is sent once (UA-009, UA-110)", async () => {
    vi.mocked(zones.addMembers).mockReturnValue(new Promise(() => {}));
    await show();
    fireEvent.click(button("Edit: Speaker A zone"));
    fireEvent.click(box("E"));
    const update = button("Update zone");
    update.focus();
    fireEvent.click(update);
    expect(update).toHaveTextContent("Updating …");
    expect(update).toHaveAttribute("aria-busy", "true");
    expect(update).toHaveFocus();
    fireEvent.click(update);
    expect(zones.addMembers).toHaveBeenCalledTimes(1);
    // Cancel cannot take back what is on the way
    expect(button("Cancel")).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button("Cancel"));
    expect(screen.getByRole("heading", { name: "Edit zone: Speaker A zone" })).toBeInTheDocument();
  });

  it("dissolving shows its progress in the button and leaves the focus on the page (UA-093, UA-009)", async () => {
    let finish = () => {};
    vi.mocked(zones.dissolveZone).mockReturnValue(new Promise((r) => (finish = r)));
    const view = await show();
    const dissolve = button("Dissolve: Speaker A zone");
    dissolve.focus();
    fireEvent.click(dissolve);
    fireEvent.click(screen.getByTestId("confirm-dialog-confirm"));
    expect(dissolve).toHaveTextContent("Dissolving …");
    expect(dissolve.querySelector(".spinner-small")).not.toBeNull();
    expect(dissolve).toHaveFocus();

    zones.zones = [];
    finish();
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Zone dissolved", "success"));
    view.rerender(
      <MemoryRouter>
        <MultiRoom devices={devices} />
      </MemoryRouter>
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });

  it("an offline speaker says so (UA-114)", async () => {
    offline = "C";
    await show();
    expect(box("C")).toHaveAccessibleDescription(/Offline/);
    expect(box("D")).not.toHaveAccessibleDescription(/Offline/);
  });

  it("keeps the zones and says that they could not be refreshed (UA-188)", async () => {
    zones.error = "boom";
    await show();
    expect(screen.getByRole("alert")).toHaveTextContent("The zones could not be refreshed.");
    expect(button("Edit: Speaker A zone")).toBeInTheDocument();
    fireEvent.click(button("Retry"));
    expect(zones.refetch).toHaveBeenCalled();
  });

  it("renaming gives the focus back and stores the name (UA-046)", async () => {
    await show();
    fireEvent.click(button(/^Speaker A zone/));
    const input = screen.getByRole("textbox", { name: "Edit zone name" });
    fireEvent.change(input, { target: { value: "Party" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(button(/^Party/)).toHaveFocus());
  });

  it("has one primary button, also with a selection (UA-117)", async () => {
    zones.zones = [];
    await show();
    fireEvent.click(box("A"));
    fireEvent.click(box("B"));
    expect(document.querySelectorAll(".btn-primary")).toHaveLength(1);
  });

  it("without a zone there is an icon and what to do (UA-126)", async () => {
    zones.zones = [];
    await show();
    const empty = screen.getByText(/Select at least 2 devices/).closest(".ui-state");
    expect(empty?.querySelector("svg")).not.toBeNull();
  });
});
