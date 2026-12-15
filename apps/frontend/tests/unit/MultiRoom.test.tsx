/**
 * Functional Tests for MultiRoom Component
 *
 * User Story: "Als User möchte ich mehrere Geräte zu einer Zone gruppieren"
 *
 * Test Strategy: Behaviour-driven testing focusing on zone management workflows
 * Coverage: Create Zone, Edit Zone, Dissolve Zone, Device Selection, Validation,
 *           Zone Names, NowPlaying, Volume per Member, Master Selection
 */

import { describe, test, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode, HTMLAttributes } from "react";
import MultiRoom from "../../src/pages/MultiRoom";
import type { ZoneInfo } from "../../src/api/zones";
import { MemoryRouter } from "react-router";
import { registerZonesI18n } from "./helpers/zonesI18n";
import { registerZonesBatch2I18n } from "./helpers/zonesBatch2I18n";
import { registerZonesBatch3I18n } from "./helpers/zonesBatch3I18n";

registerZonesI18n();
registerZonesBatch2I18n();
registerZonesBatch3I18n();

// ---- Mock framer-motion ----
vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, ...props }: { children: ReactNode } & HTMLAttributes<HTMLDivElement>) => (
      <div {...props}>{children}</div>
    ),
    section: ({ children, ...props }: { children: ReactNode } & HTMLAttributes<HTMLElement>) => (
      <section {...props}>{children}</section>
    ),
    label: ({ children, ...props }: { children: ReactNode } & HTMLAttributes<HTMLLabelElement>) => (
      <label {...props}>{children}</label>
    ),
  },
  AnimatePresence: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

// ---- Mock useZones hook ----
const mockCreateZone = vi.fn().mockResolvedValue({});
const mockDissolveZone = vi.fn().mockResolvedValue(undefined);
const mockAddMembers = vi.fn().mockResolvedValue({});
const mockRemoveMembers = vi.fn().mockResolvedValue(undefined);
const mockChangeMaster = vi.fn().mockResolvedValue({});
const mockRefetch = vi.fn().mockResolvedValue(undefined);

let mockZonesState: { zones: ZoneInfo[]; isLoading: boolean; error: string | null } = {
  zones: [],
  isLoading: false,
  error: null,
};

vi.mock("../../src/contexts/DeviceEventContext", () => ({
  useDeviceEventContext: () => ({ subscribe: () => () => {}, connected: true }),
}));

vi.mock("../../src/hooks/useZones", () => ({
  useZones: () => ({
    ...mockZonesState,
    createZone: mockCreateZone,
    dissolveZone: mockDissolveZone,
    addMembers: mockAddMembers,
    removeMembers: mockRemoveMembers,
    changeMaster: mockChangeMaster,
    refetch: mockRefetch,
  }),
}));

// ---- Mock useZoneNames hook ----
const mockGetZoneName = vi.fn((_, defaultName: string) => defaultName);
const mockSetZoneName = vi.fn();
const mockRemoveZoneName = vi.fn();

vi.mock("../../src/hooks/useZoneNames", () => ({
  useZoneNames: () => ({
    getZoneName: mockGetZoneName,
    setZoneName: mockSetZoneName,
    removeZoneName: mockRemoveZoneName,
  }),
}));

// ---- Mock useVolume hook ----
vi.mock("../../src/hooks/useVolume", () => ({
  useVolume: () => ({
    volume: 40,
    muted: false,
    loading: false,
    setDeviceVolume: vi.fn(),
    toggleMute: vi.fn(),
  }),
}));

// ---- Mock useNowPlaying hook ----
const mockUseNowPlaying = vi.fn().mockReturnValue({
  nowPlaying: null,
  loading: false,
  deviceOffline: false,
  error: null,
  refresh: vi.fn(),
});

vi.mock("../../src/hooks/useNowPlaying", () => ({
  useNowPlaying: (...args: unknown[]) => mockUseNowPlaying(...args),
}));

// ---- Mock VolumeSlider & NowPlaying ----
vi.mock("../../src/components/VolumeSlider", () => ({
  default: ({ deviceName }: { deviceName?: string }) => (
    <div data-testid="volume-slider" data-device-name={deviceName}>
      VolumeSlider
    </div>
  ),
}));

vi.mock("../../src/components/NowPlaying", () => ({
  default: () => <div data-testid="now-playing">NowPlaying</div>,
}));

// ---- Mock DeviceNowPlaying ----
vi.mock("../../src/components/DeviceNowPlaying", () => ({
  DeviceNowPlaying: ({ nowPlaying, loading }: { nowPlaying: unknown; loading?: boolean }) => (
    <div
      data-testid="device-now-playing"
      data-loading={loading ? "true" : "false"}
      data-has-data={nowPlaying ? "true" : "false"}
    >
      DeviceNowPlaying
    </div>
  ),
}));

// ---- Mock ToastContext ----
const mockShowToast = vi.fn();
vi.mock("../../src/contexts/ToastContext", () => ({
  useToast: () => ({ show: mockShowToast }),
}));

const mockDevices = [
  { device_id: "ST10-001", name: "Living Room", model: "SoundTouch 10" },
  { device_id: "ST30-002", name: "Schlafzimmer", model: "SoundTouch 30" },
  { device_id: "ST10-003", name: "Küche", model: "SoundTouch 10" },
  { device_id: "ST300-004", name: "Badezimmer", model: "SoundTouch 300" },
];

const MOCK_ZONE: ZoneInfo = {
  master_id: "ST10-001",
  master_ip: "192.168.1.10",
  is_master: true,
  members: [
    { device_id: "ST10-001", ip_address: "192.168.1.10", role: "master", name: "Living Room" },
    { device_id: "ST30-002", ip_address: "192.168.1.20", role: "slave", name: "Schlafzimmer" },
  ],
};

describe("MultiRoom - Zone Creation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockZonesState = { zones: [], isLoading: false, error: null };
  });

  test("shows an empty state with a way to find devices when fewer than two exist", () => {
    render(
      <MemoryRouter>
        <MultiRoom devices={mockDevices.slice(0, 1)} />
      </MemoryRouter>
    );

    expect(screen.getByText(/Multi-Room Zones/i)).toBeInTheDocument();
    expect(screen.getByText(/Create New Zone/i)).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
    expect(screen.getByText("Not enough devices for a zone")).toBeInTheDocument();
    expect(screen.getByText("A zone needs at least two devices. Found: 1.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Search for devices" })).toHaveAttribute(
      "href",
      "/settings"
    );
  });

  test("should display all available devices for selection", () => {
    render(<MultiRoom devices={mockDevices} />);

    expect(screen.getByText("Living Room")).toBeInTheDocument();
    expect(screen.getByText("Schlafzimmer")).toBeInTheDocument();
    expect(screen.getByText("Küche")).toBeInTheDocument();
    expect(screen.getByText("Badezimmer")).toBeInTheDocument();
  });

  test("should allow selecting multiple devices", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);

    const checkboxes = screen.getAllByRole("checkbox");

    await user.click(checkboxes[0]!);
    expect(checkboxes[0]).toBeChecked();
    expect(screen.getByText(/^1 device selected/)).toBeInTheDocument();

    await user.click(checkboxes[1]!);
    expect(checkboxes[1]).toBeChecked();
    expect(screen.getByText("2 devices selected")).toBeInTheDocument();
  });

  test("shows at most one primary button on the page (ZONE-10)", async () => {
    const user = userEvent.setup();
    const { container } = render(<MultiRoom devices={mockDevices} />);

    expect(container.querySelectorAll(".btn-primary").length).toBeLessThanOrEqual(1);
    const checkboxes = screen.getAllByRole("checkbox");
    await user.click(checkboxes[0]!);
    await user.click(checkboxes[1]!);

    const primaries = container.querySelectorAll(".btn-primary");
    expect(primaries).toHaveLength(1);
    expect(primaries[0]).toHaveAccessibleName("Create zone");
  });

  test("should disable create button when less than 2 devices selected", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);

    const checkboxes = screen.getAllByRole("checkbox");
    await user.click(checkboxes[0]!);

    await waitFor(() => {
      expect(screen.getByText(/selected\. Select at least 2/)).toBeInTheDocument();
      const createButton = screen.getByRole("button", { name: /Create Zone/i });
      expect(createButton).toBeDisabled();
    });
  });

  test("should call createZone API when 2+ devices selected and button clicked", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);

    const checkboxes = screen.getAllByRole("checkbox");
    await user.click(checkboxes[0]!);
    await user.click(checkboxes[1]!);

    const createButton = screen.getByRole("button", { name: /Create Zone/i });
    expect(createButton).toBeEnabled();

    await user.click(createButton);

    expect(mockCreateZone).toHaveBeenCalledWith("ST10-001", ["ST30-002"]);
  });

  test("a failed zone creation is a toast and keeps the device list (no list error box)", async () => {
    const user = userEvent.setup();
    mockCreateZone.mockRejectedValueOnce(new Error("Simulated failure: zone could not be created"));
    render(<MultiRoom devices={mockDevices} />);

    const checkboxes = screen.getAllByRole("checkbox");
    await user.click(checkboxes[0]!);
    await user.click(checkboxes[1]!);
    await user.click(screen.getByRole("button", { name: /Create Zone/i }));

    await waitFor(() =>
      expect(mockShowToast).toHaveBeenCalledWith("Zone could not be created", "error")
    );
    expect(screen.queryByText(/Error loading/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Simulated failure/)).not.toBeInTheDocument();
    expect(screen.getAllByRole("checkbox")).toHaveLength(checkboxes.length);
  });

  test("should allow deselecting devices", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);

    const checkboxes = screen.getAllByRole("checkbox");
    await user.click(checkboxes[0]!);
    expect(checkboxes[0]).toBeChecked();

    await user.click(checkboxes[0]!);
    expect(checkboxes[0]).not.toBeChecked();
    expect(screen.queryByText(/devices? selected/)).not.toBeInTheDocument();
  });

  test("should clear selection after successful zone creation", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);

    const checkboxes = screen.getAllByRole("checkbox");
    await user.click(checkboxes[2]!);
    await user.click(checkboxes[3]!);

    const createButton = screen.getByRole("button", { name: /Create Zone/i });
    await user.click(createButton);

    await waitFor(() => {
      expect(checkboxes[2]).not.toBeChecked();
      expect(checkboxes[3]).not.toBeChecked();
      expect(screen.queryByText(/devices? selected/)).not.toBeInTheDocument();
    });
  });
});

describe("MultiRoom - Zone Display", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockZonesState = { zones: [MOCK_ZONE], isLoading: false, error: null };
  });

  test("should display existing zones with master and slaves", () => {
    render(<MultiRoom devices={mockDevices} />);

    expect(screen.getByText(/Active Zones/i)).toBeInTheDocument();
    const masterBadges = screen.getAllByText("Main speaker");
    expect(masterBadges.length).toBeGreaterThan(0);
    const slaveBadges = screen.getAllByText("Grouped speaker");
    expect(slaveBadges.length).toBeGreaterThan(0);
  });

  test("should show volume slider per zone member", () => {
    render(<MultiRoom devices={mockDevices} />);

    const sliders = screen.getAllByTestId("volume-slider");
    expect(sliders).toHaveLength(2); // master + 1 slave
  });

  test("names each member's volume controls after the member (ZONE-03)", () => {
    render(<MultiRoom devices={mockDevices} />);

    const names = screen
      .getAllByTestId("volume-slider")
      .map((slider) => slider.getAttribute("data-device-name"));
    expect(names).toEqual(["Living Room", "Schlafzimmer"]);
  });

  test("should show now-playing section in zone card", () => {
    render(<MultiRoom devices={mockDevices} />);

    // NowPlaying returns null → shows standby
    expect(screen.getByText("Standby")).toBeInTheDocument();
  });

  test("should show zone name from useZoneNames", () => {
    mockGetZoneName.mockReturnValue("Mein Wohnzimmer");
    render(<MultiRoom devices={mockDevices} />);

    expect(screen.getByText("Mein Wohnzimmer")).toBeInTheDocument();
  });
});

describe("MultiRoom - Zone Management", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockZonesState = { zones: [MOCK_ZONE], isLoading: false, error: null };
  });

  test("should require confirmation before dissolving zone", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);

    const dissolveButton = screen.getByRole("button", { name: /Dissolve/i });
    await user.click(dissolveButton);

    // Should show a confirmation dialog and not dissolve yet
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(mockDissolveZone).not.toHaveBeenCalled();
  });

  test("should keep the zone when the dissolve dialog is cancelled", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);

    await user.click(screen.getByRole("button", { name: /Dissolve/i }));
    await user.click(screen.getByTestId("confirm-dialog-cancel"));

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(mockDissolveZone).not.toHaveBeenCalled();
  });

  test("should call dissolveZone API on confirmation", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);

    const dissolveButton = screen.getByRole("button", { name: /Dissolve/i });
    await user.click(dissolveButton);

    const confirmButton = screen.getByTestId("confirm-dialog-confirm");
    await user.click(confirmButton);

    expect(mockDissolveZone).toHaveBeenCalledWith("ST10-001");
    expect(mockRemoveZoneName).toHaveBeenCalledWith("ST10-001");
  });

  test("should allow editing existing zone", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);

    const editButton = screen.getByRole("button", { name: /Edit/i });
    await user.click(editButton);

    await waitFor(() => {
      expect(screen.getByText(/Edit zone/i)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Update Zone/i })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Cancel/i })).toBeInTheDocument();
    });
  });

  test("a failed zone update says 'could not be updated' (not 'created')", async () => {
    const user = userEvent.setup();
    mockAddMembers.mockRejectedValueOnce(new Error("Simulated failure"));
    mockRemoveMembers.mockRejectedValueOnce(new Error("Simulated failure"));
    render(<MultiRoom devices={mockDevices} />);

    await user.click(screen.getByRole("button", { name: /Edit/i }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Update Zone/i })).toBeInTheDocument()
    );
    for (const box of screen.getAllByRole("checkbox")) {
      if (!(box as HTMLInputElement).checked && !(box as HTMLInputElement).disabled)
        await user.click(box);
    }
    for (const box of screen.getAllByRole("checkbox")) {
      if (
        (box as HTMLInputElement).checked &&
        !(box as HTMLInputElement).disabled &&
        screen.getAllByRole("checkbox").filter((b) => (b as HTMLInputElement).checked).length > 2
      ) {
        await user.click(box);
        break;
      }
    }
    await user.click(screen.getByRole("button", { name: /Update Zone/i }));

    await waitFor(() =>
      expect(mockShowToast).toHaveBeenCalledWith("Zone could not be updated", "error")
    );
    expect(mockShowToast).not.toHaveBeenCalledWith("Zone could not be created", "error");
  });

  test("should disable devices already in a different zone", () => {
    render(<MultiRoom devices={mockDevices} />);

    // ST10-001 and ST30-002 are in zone → "In zone" badge
    const inZoneBadges = screen.getAllByText("In zone");
    expect(inZoneBadges.length).toBeGreaterThan(0);
  });
});

describe("MultiRoom - Master Selection (STORY-1011)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockZonesState = { zones: [], isLoading: false, error: null };
  });

  test("should swap master when set-master button clicked", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);

    const checkboxes = screen.getAllByRole("checkbox");
    await user.click(checkboxes[0]!); // ST10-001 = Master
    await user.click(checkboxes[1]!); // ST30-002 = Slave

    const setMasterBtn = screen.getByTitle("Make main speaker");
    await user.click(setMasterBtn);

    // Now create zone - ST30-002 should be first (master)
    const createButton = screen.getByRole("button", { name: /Create Zone/i });
    await user.click(createButton);

    expect(mockCreateZone).toHaveBeenCalledWith("ST30-002", ["ST10-001"]);
  });

  test("names the set-master button after its device", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);

    await user.click(screen.getByRole("checkbox", { name: "Living Room" }));
    await user.click(screen.getByRole("checkbox", { name: "Schlafzimmer" }));
    await user.click(screen.getByRole("checkbox", { name: "Küche" }));

    expect(
      screen.getByRole("button", { name: "Make Schlafzimmer the main speaker" })
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Make Küche the main speaker" })).toBeInTheDocument();
  });

  test("moves focus to the new master's card and announces the change", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);
    const status = screen.getByTestId("mr-master-status");
    expect(status).toBeEmptyDOMElement();

    await user.click(screen.getByRole("checkbox", { name: "Living Room" }));
    await user.click(screen.getByRole("checkbox", { name: "Schlafzimmer" }));
    await user.click(screen.getByRole("button", { name: "Make Schlafzimmer the main speaker" }));

    const check = screen.getByRole("checkbox", { name: "Schlafzimmer" });
    expect(document.activeElement).toBe(check);
    expect(check).toHaveAccessibleDescription(/Main speaker/);
    expect(status).toHaveTextContent("Schlafzimmer is now the main speaker");
  });

  test("announces which device becomes master when the master is deselected", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);

    await user.click(screen.getByRole("checkbox", { name: "Living Room" }));
    await user.click(screen.getByRole("checkbox", { name: "Schlafzimmer" }));
    await user.click(screen.getByRole("checkbox", { name: "Living Room" }));

    expect(screen.getByTestId("mr-master-status")).toHaveTextContent(
      "Living Room deselected. Schlafzimmer is now the main speaker"
    );
  });
});

describe("MultiRoom - Zone Name Editing (STORY-1009)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetZoneName.mockImplementation((_, defaultName: string) => defaultName);
    mockZonesState = { zones: [MOCK_ZONE], isLoading: false, error: null };
  });

  test("names the rename button after the zone (not only in a title)", () => {
    render(<MultiRoom devices={mockDevices} />);

    const nameButton = screen.getByRole("button", { name: "Rename Living Room zone" });
    expect(nameButton).toHaveTextContent("Living Room zone");
  });

  test("returns focus to the rename button after Enter and after Esc", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);

    await user.click(screen.getByRole("button", { name: "Rename Living Room zone" }));
    const input = screen.getByRole("textbox", { name: /Edit zone name/i });
    expect(input).toHaveAccessibleDescription("Enter saves, Esc cancels.");
    await user.type(input, "{Escape}");
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Rename Living Room zone" })
    );
    expect(mockSetZoneName).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Rename Living Room zone" }));
    await user.clear(screen.getByRole("textbox", { name: /Edit zone name/i }));
    await user.type(screen.getByRole("textbox", { name: /Edit zone name/i }), "Den{Enter}");
    expect(mockSetZoneName).toHaveBeenCalledWith("ST10-001", "Den");
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Rename Living Room zone" })
    );
  });

  test("an empty name keeps the current one", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);

    await user.click(screen.getByRole("button", { name: "Rename Living Room zone" }));
    await user.clear(screen.getByRole("textbox", { name: /Edit zone name/i }));
    await user.keyboard("{Enter}");
    expect(mockSetZoneName).not.toHaveBeenCalled();
  });

  test("should switch to input on zone name click", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);

    const nameButton = screen.getByRole("button", { name: "Rename Living Room zone" });
    await user.click(nameButton);

    const input = screen.getByRole("textbox", { name: /Edit zone name/i });
    expect(input).toBeInTheDocument();
  });

  test("should save zone name on Enter", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);

    const nameButton = screen.getByRole("button", { name: "Rename Living Room zone" });
    await user.click(nameButton);

    const input = screen.getByRole("textbox", { name: /Edit zone name/i });
    await user.clear(input);
    await user.type(input, "Mein Wohnzimmer{Enter}");

    expect(mockSetZoneName).toHaveBeenCalledWith("ST10-001", "Mein Wohnzimmer");
  });
});

describe("MultiRoom - Loading & Error States", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("should show loading state", () => {
    mockZonesState = { zones: [], isLoading: true, error: null };
    render(<MultiRoom devices={mockDevices} />);

    expect(screen.getByText(/Loading zones/i)).toBeInTheDocument();
  });

  test("should show error state", () => {
    mockZonesState = { zones: [], isLoading: false, error: "Network Error" };
    render(<MultiRoom devices={mockDevices} />);

    expect(screen.getByRole("alert")).toHaveTextContent("Zones could not be loaded");
    expect(screen.getByText("Network Error")).toBeInTheDocument();
  });

  test("a load error keeps the zone builder and the stereo section (ZONE-14)", () => {
    mockZonesState = { zones: [], isLoading: false, error: "Network Error" };
    render(<MultiRoom devices={mockDevices} />);

    expect(screen.getAllByRole("checkbox")).toHaveLength(4);
    expect(screen.getByRole("heading", { name: /create new zone/i })).toBeInTheDocument();
    expect(document.querySelector('[data-test="stereo-section"]')).not.toBeNull();
    expect(screen.queryByText(/No active zones/i)).not.toBeInTheDocument();
  });

  test("loading zones keeps the zone builder and the stereo section", () => {
    mockZonesState = { zones: [], isLoading: true, error: null };
    render(<MultiRoom devices={mockDevices} />);

    expect(screen.getAllByRole("checkbox")).toHaveLength(4);
    expect(document.querySelector('[data-test="stereo-section"]')).not.toBeNull();
  });

  test("a failed refresh keeps the cached zones and offers Retry", () => {
    mockZonesState = { zones: [MOCK_ZONE], isLoading: false, error: "Network Error" };
    render(<MultiRoom devices={mockDevices} />);

    expect(screen.getByRole("button", { name: "Rename Living Room zone" })).toBeInTheDocument();
    const notice = screen.getByRole("alert");
    expect(notice).toHaveTextContent(
      "Zones could not be refreshed. Showing the last loaded state."
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(mockRefetch).toHaveBeenCalled();
  });

  test("error state offers Retry that refetches the zones", () => {
    mockZonesState = { zones: [], isLoading: false, error: "Network Error" };
    render(<MultiRoom devices={mockDevices} />);

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(mockRefetch).toHaveBeenCalled();
  });

  test("should show empty state when no zones exist", () => {
    mockZonesState = { zones: [], isLoading: false, error: null };
    render(<MultiRoom devices={mockDevices} />);

    expect(screen.getByText(/No active zones/i)).toBeInTheDocument();
  });
});

describe("MultiRoom - User Guidance", () => {
  beforeEach(() => {
    mockZonesState = { zones: [], isLoading: false, error: null };
  });

  test("should display info box with multi-room hints", () => {
    render(<MultiRoom devices={mockDevices} />);

    expect(screen.getByText(/Multi-Room Notes/i)).toBeInTheDocument();
    expect(
      screen.getByText(/first selected device automatically becomes the main speaker/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/Volume can be adjusted individually per device/i)).toBeInTheDocument();
    expect(screen.getByText(/Click the zone name to rename it/i)).toBeInTheDocument();
  });
});

describe("MultiRoom - Toast Notifications (STORY-1008)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockZonesState = { zones: [], isLoading: false, error: null };
  });

  test("should show success toast on zone creation", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);

    const checkboxes = screen.getAllByRole("checkbox");
    await user.click(checkboxes[0]!);
    await user.click(checkboxes[1]!);

    const createButton = screen.getByRole("button", { name: /Create Zone/i });
    await user.click(createButton);

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith("Zone created", "success");
    });
  });

  test("should show error toast on zone creation failure", async () => {
    mockCreateZone.mockRejectedValueOnce(new Error("Network error"));
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);

    const checkboxes = screen.getAllByRole("checkbox");
    await user.click(checkboxes[0]!);
    await user.click(checkboxes[1]!);

    const createButton = screen.getByRole("button", { name: /Create Zone/i });
    await user.click(createButton);

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith("Zone could not be created", "error");
    });
  });

  test("should show success toast on zone dissolve", async () => {
    mockZonesState = { zones: [MOCK_ZONE], isLoading: false, error: null };
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);

    const dissolveButton = screen.getByRole("button", { name: /Dissolve/i });
    await user.click(dissolveButton);

    const confirmButton = screen.getByTestId("confirm-dialog-confirm");
    await user.click(confirmButton);

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith("Zone dissolved", "success");
    });
  });
});

describe("MultiRoom - 5+ Device Zone Display", () => {
  const fiveDevices = [
    { device_id: "D001", name: "Wohnzimmer", model: "SoundTouch 30" },
    { device_id: "D002", name: "Küche", model: "SoundTouch 10" },
    { device_id: "D003", name: "Schlafzimmer", model: "SoundTouch 10" },
    { device_id: "D004", name: "Bad", model: "SoundTouch 300" },
    { device_id: "D005", name: "Büro", model: "SoundTouch 20" },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("should select all 5 devices and create zone", async () => {
    mockZonesState = { zones: [], isLoading: false, error: null };
    const user = userEvent.setup();
    render(<MultiRoom devices={fiveDevices} />);

    const checkboxes = screen.getAllByRole("checkbox");
    expect(checkboxes).toHaveLength(5);

    for (const cb of checkboxes) {
      await user.click(cb);
    }

    await waitFor(() => {
      expect(screen.getByText("5 devices selected")).toBeInTheDocument();
    });

    const createButton = screen.getByRole("button", { name: /Create Zone/i });
    expect(createButton).toBeEnabled();

    await user.click(createButton);

    expect(mockCreateZone).toHaveBeenCalledWith("D001", ["D002", "D003", "D004", "D005"]);
  });
});

// ============================================================
// DeviceCard Tests — inline component coverage
// ============================================================

describe("MultiRoom - DeviceCard Rendering", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockZonesState = { zones: [], isLoading: false, error: null };
    mockUseNowPlaying.mockReturnValue({
      nowPlaying: null,
      loading: false,
      deviceOffline: false,
      error: null,
      refresh: vi.fn(),
    });
  });

  test("should render device name and model for each device card", () => {
    render(<MultiRoom devices={mockDevices} />);

    expect(screen.getByText("Living Room")).toBeInTheDocument();
    expect(screen.getAllByText("SoundTouch 10")).toHaveLength(2);
    expect(screen.getByText("Schlafzimmer")).toBeInTheDocument();
    expect(screen.getByText("SoundTouch 30")).toBeInTheDocument();
    expect(screen.getByText("Badezimmer")).toBeInTheDocument();
    expect(screen.getByText("SoundTouch 300")).toBeInTheDocument();
  });

  test("should call useNowPlaying with each device_id", () => {
    render(<MultiRoom devices={mockDevices} />);

    expect(mockUseNowPlaying).toHaveBeenCalledWith("ST10-001");
    expect(mockUseNowPlaying).toHaveBeenCalledWith("ST30-002");
    expect(mockUseNowPlaying).toHaveBeenCalledWith("ST10-003");
    expect(mockUseNowPlaying).toHaveBeenCalledWith("ST300-004");
  });

  test("should render DeviceNowPlaying component for each device card", () => {
    render(<MultiRoom devices={mockDevices} />);

    const nowPlayingElements = screen.getAllByTestId("device-now-playing");
    expect(nowPlayingElements).toHaveLength(mockDevices.length);
  });

  test("should pass nowPlaying data to DeviceNowPlaying when available", () => {
    const mockPlaying = {
      source: "INTERNET_RADIO",
      state: "PLAY_STATE",
      station_name: "Jazz FM",
      artist: null,
      track: null,
      artwork_url: null,
    };
    mockUseNowPlaying.mockReturnValue({
      nowPlaying: mockPlaying,
      loading: false,
      deviceOffline: false,
      error: null,
      refresh: vi.fn(),
    });

    render(<MultiRoom devices={mockDevices} />);

    const nowPlayingElements = screen.getAllByTestId("device-now-playing");
    nowPlayingElements.forEach((el) => {
      expect(el).toHaveAttribute("data-has-data", "true");
      expect(el).toHaveAttribute("data-loading", "false");
    });
  });

  test("should pass loading=true to DeviceNowPlaying when loading", () => {
    mockUseNowPlaying.mockReturnValue({
      nowPlaying: null,
      loading: true,
      deviceOffline: false,
      error: null,
      refresh: vi.fn(),
    });

    render(<MultiRoom devices={mockDevices} />);

    const nowPlayingElements = screen.getAllByTestId("device-now-playing");
    nowPlayingElements.forEach((el) => {
      expect(el).toHaveAttribute("data-loading", "true");
    });
  });
});

describe("MultiRoom - DeviceCard Selection & CSS Classes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockZonesState = { zones: [], isLoading: false, error: null };
    mockUseNowPlaying.mockReturnValue({
      nowPlaying: null,
      loading: false,
      deviceOffline: false,
      error: null,
      refresh: vi.fn(),
    });
  });

  test("should apply 'selected' class when device is checked", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);

    const checkboxes = screen.getAllByRole("checkbox");
    const firstCard = checkboxes[0]!.closest(".mr-dev")!;

    expect(firstCard.className).not.toContain("mr-dev--selected");

    await user.click(checkboxes[0]!);

    expect(firstCard.className).toContain("mr-dev--selected");

    await user.click(checkboxes[0]!);

    expect(firstCard.className).not.toContain("mr-dev--selected");
  });

  test("should disable checkbox for devices in other zones (not in edit mode)", () => {
    mockZonesState = { zones: [MOCK_ZONE], isLoading: false, error: null };
    render(<MultiRoom devices={mockDevices} />);

    const checkboxes = screen.getAllByRole("checkbox");
    // ST10-001 and ST30-002 are in the zone — their checkboxes should be disabled
    const disabledCheckboxes = checkboxes.filter((cb) => (cb as HTMLInputElement).disabled);
    expect(disabledCheckboxes).toHaveLength(2);
  });
});

describe("MultiRoom - DeviceCard Stale Devices", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockZonesState = { zones: [], isLoading: false, error: null };
    mockUseNowPlaying.mockReturnValue({
      nowPlaying: null,
      loading: false,
      deviceOffline: false,
      error: null,
      refresh: vi.fn(),
    });
  });

  test("should show stale badge (⚠️) for devices not seen in 24+ hours", () => {
    const staleDate = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    const devicesWithStale = [
      { device_id: "ST10-001", name: "Living Room", model: "SoundTouch 10", last_seen: staleDate },
      { device_id: "ST30-002", name: "Schlafzimmer", model: "SoundTouch 30" },
    ];

    render(<MultiRoom devices={devicesWithStale} />);

    // Stale device should have the warning badge
    const staleBadge = screen.getByTitle("Device unreachable");
    expect(staleBadge).toBeInTheDocument();
  });

  test("should apply 'stale' class on stale device card", () => {
    const staleDate = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    const devicesWithStale = [
      { device_id: "ST10-001", name: "Living Room", model: "SoundTouch 10", last_seen: staleDate },
      { device_id: "ST30-002", name: "Schlafzimmer", model: "SoundTouch 30" },
    ];

    render(<MultiRoom devices={devicesWithStale} />);

    const card = screen.getByRole("checkbox", { name: "Living Room" }).closest(".mr-dev")!;
    expect(card.className).toContain("mr-dev--stale");
  });

  test("should NOT show stale badge for recently seen devices", () => {
    const recentDate = new Date(Date.now() - 1 * 60 * 60 * 1000).toISOString();
    const devicesRecent = [
      { device_id: "ST10-001", name: "Living Room", model: "SoundTouch 10", last_seen: recentDate },
      { device_id: "ST30-002", name: "Schlafzimmer", model: "SoundTouch 30" },
    ];

    render(<MultiRoom devices={devicesRecent} />);

    expect(screen.queryByTitle("Device unreachable")).not.toBeInTheDocument();
  });

  test("should NOT show stale badge for devices without last_seen", () => {
    const devicesNoLastSeen = [
      { device_id: "ST10-001", name: "Living Room", model: "SoundTouch 10" },
      { device_id: "ST30-002", name: "Schlafzimmer", model: "SoundTouch 30" },
    ];

    render(<MultiRoom devices={devicesNoLastSeen} />);

    expect(screen.queryByTitle("Device unreachable")).not.toBeInTheDocument();
  });
});

describe("MultiRoom - DeviceCard Master/Slave Interaction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockZonesState = { zones: [], isLoading: false, error: null };
    mockUseNowPlaying.mockReturnValue({
      nowPlaying: null,
      loading: false,
      deviceOffline: false,
      error: null,
      refresh: vi.fn(),
    });
  });

  test("should show master badge only on first selected device", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);

    const checkboxes = screen.getAllByRole("checkbox");
    await user.click(checkboxes[0]!);

    await waitFor(() => {
      const masterBadges = screen.getAllByText("Main speaker");
      expect(masterBadges).toHaveLength(1);
    });
  });

  test("should show slave badge on subsequently selected devices", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);

    const checkboxes = screen.getAllByRole("checkbox");
    await user.click(checkboxes[0]!);
    await user.click(checkboxes[1]!);

    await waitFor(() => {
      expect(screen.getByText("Grouped speaker")).toBeInTheDocument();
    });
  });

  test("should show set-master (★) button only on slave devices", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);

    const checkboxes = screen.getAllByRole("checkbox");
    await user.click(checkboxes[0]!);

    // Only 1 selected → Master, no ★ button
    expect(screen.queryByTitle("Make main speaker")).not.toBeInTheDocument();

    await user.click(checkboxes[1]!);

    // 2 selected → ★ button on slave
    expect(screen.getByTitle("Make main speaker")).toBeInTheDocument();
  });
});

describe("MultiRoom - Editing a zone keeps its master (ZONE-02, ZONE-13)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetZoneName.mockImplementation((_, defaultName: string) => defaultName);
    mockZonesState = { zones: [MOCK_ZONE], isLoading: false, error: null };
  });

  const startEdit = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole("button", { name: "Edit" }));
  };

  test("Edit moves focus to the builder heading that names the zone", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);

    await startEdit(user);

    const heading = screen.getByRole("heading", { name: "Edit zone: Living Room zone" });
    expect(document.activeElement).toBe(heading);
    expect(screen.getByText("Editing")).toBeInTheDocument();
  });

  test("offers no master change and keeps the master selected while editing", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);
    await startEdit(user);

    expect(screen.queryByRole("button", { name: /main speaker/ })).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "Living Room stays the main speaker while you edit. To change it, dissolve the zone and create it again."
      )
    ).toBeInTheDocument();
    const master = screen.getByRole("checkbox", { name: "Living Room" });
    expect(master).toBeChecked();
    await user.click(master);
    expect(master).toBeChecked();
    expect(screen.getByTestId("mr-master-status")).not.toHaveTextContent(/is now the main speaker/);
  });

  test("takes the master from the member role, not the member order", async () => {
    const user = userEvent.setup();
    mockZonesState = {
      zones: [{ ...MOCK_ZONE, members: [MOCK_ZONE.members[1]!, MOCK_ZONE.members[0]!] }],
      isLoading: false,
      error: null,
    };
    render(<MultiRoom devices={mockDevices} />);
    await startEdit(user);

    await user.click(screen.getByRole("checkbox", { name: "Küche" }));
    await user.click(screen.getByRole("button", { name: "Update zone" }));

    await waitFor(() => expect(mockAddMembers).toHaveBeenCalledWith("ST10-001", ["ST10-003"]));
  });

  test("Update without changes sends nothing and shows no success toast", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);
    await startEdit(user);

    await user.click(screen.getByRole("button", { name: "Update zone" }));

    await waitFor(() =>
      expect(screen.getByTestId("mr-master-status")).toHaveTextContent(
        "No changes. The zone stays as it is."
      )
    );
    expect(mockAddMembers).not.toHaveBeenCalled();
    expect(mockRemoveMembers).not.toHaveBeenCalled();
    expect(mockShowToast).not.toHaveBeenCalledWith("Zone updated", "success");
  });

  test("while updating the button says Saving, keeps focus and ignores clicks", async () => {
    const user = userEvent.setup();
    let release: () => void = () => {};
    mockAddMembers.mockImplementationOnce(() => new Promise<void>((r) => (release = r)));
    render(<MultiRoom devices={mockDevices} />);
    await startEdit(user);
    await user.click(screen.getByRole("checkbox", { name: "Küche" }));

    await user.click(screen.getByRole("button", { name: "Update zone" }));
    const busy = screen.getByRole("button", { name: "Saving …" });
    expect(busy).not.toBeDisabled();
    expect(busy).toHaveAttribute("aria-disabled", "true");
    expect(document.activeElement).toBe(busy);
    await user.click(busy);
    expect(mockAddMembers).toHaveBeenCalledTimes(1);

    release();
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith("Zone updated", "success"));
    // the bar is gone: focus moves to the edited zone's Edit button
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Edit" }))
    );
  });

  test("Cancel returns focus to the zone's Edit button", async () => {
    const user = userEvent.setup();
    render(<MultiRoom devices={mockDevices} />);
    await startEdit(user);

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.getByRole("heading", { name: /create new zone/i })).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Edit" }));
  });
});
