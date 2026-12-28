/**
 * Tests for Devices.tsx (the device card with now playing, source switch, keys, volume and presets)
 *
 * User Story: "Als User möchte ich Radiosender auf Preset-Tasten speichern"
 *
 * Focus: Functional tests for preset management
 * - Display device information and presets (1-6)
 * - Assign radio station to preset (opens search modal)
 * - Play preset (triggers backend API)
 * - Clear preset (removes assignment)
 * - Device switching with DeviceSwiper
 * - Edge cases: no devices, preset lifecycle
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act, within } from "@testing-library/react";
import { i18next } from "../../src/i18n";
import { MemoryRouter } from "react-router";
import Devices from "../../src/pages/Devices";
import { deleteDeviceById } from "../../src/api/devices";
import { dissolveStereoPair } from "../../src/api/stereoPairs";
import { markDeviceOffline, _resetOfflineStore } from "../../src/api/offlineDeviceStore";

// Mock toast context so tests don't require ToastProvider wrapper
const mockShowToast = vi.fn();
const mockHideToast = vi.fn();
vi.mock("../../src/contexts/ToastContext", () => ({
  useToast: () => ({ show: mockShowToast, hide: mockHideToast }),
  ToastProvider: ({ children }: { children: ReactNode }) => children,
}));

vi.mock("../../src/api/stereoPairs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/api/stereoPairs")>()),
  dissolveStereoPair: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../src/api/dlna", () => ({ saveDlnaPreset: vi.fn(), saveDlnaFromRecent: vi.fn() }));

// Mock API module
vi.mock("../../src/api/presets", () => ({
  getDevicePresets: vi.fn(),
  setPreset: vi.fn(),
  clearPreset: vi.fn(),
  syncPresetsFromDevice: vi.fn(),
}));

// Preserve the real device API methods and spy on the existing playPreset call.
vi.mock("../../src/api/devices", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/api/devices")>();
  return {
    ...actual,
    playPreset: vi.fn().mockResolvedValue(undefined),
    deleteDeviceById: vi.fn().mockResolvedValue(undefined),
    selectSource: vi.fn().mockResolvedValue(undefined),
    togglePlayPause: vi.fn().mockResolvedValue(undefined),
    nextTrack: vi.fn().mockResolvedValue(undefined),
    prevTrack: vi.fn().mockResolvedValue(undefined),
    sendKey: vi.fn(),
    playRecent: vi.fn(),
  };
});

// Source keys follow the device's capabilities; undefined = not detected (every key shown)
let mockCapabilities: unknown = undefined;
vi.mock("../../src/hooks/useDevices", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/hooks/useDevices")>();
  return { ...actual, useDeviceCapabilities: () => ({ data: mockCapabilities }) };
});

// Mock device hooks
const mockSetDeviceVolume = vi.fn();
const mockToggleMute = vi.fn();
let mockVolumeState = {
  volume: 45,
  muted: false,
  loading: false,
  setDeviceVolume: mockSetDeviceVolume,
  toggleMute: mockToggleMute,
};
vi.mock("../../src/hooks/useVolume", () => ({
  useVolume: () => mockVolumeState,
}));

const mockRefreshNowPlaying = vi.fn();
let mockNowPlayingState: Record<string, unknown> | null = null;
vi.mock("../../src/hooks/useNowPlaying", () => ({
  useNowPlaying: () => ({
    nowPlaying: mockNowPlayingState,
    loading: false,
    error: null,
    refresh: mockRefreshNowPlaying,
  }),
}));

// SSE device events: the tests push events through the captured callbacks
type SseCallback = (data: Record<string, unknown> & { device_id: string }) => void;
const sseSubs: Record<string, SseCallback> = {};
const mockDeviceEvents = {
  subscribe: (type: string, _id: string, cb: SseCallback) => {
    sseSubs[type] = cb;
    return () => delete sseSubs[type];
  },
  connected: true,
};
vi.mock("../../src/contexts/DeviceEventContext", () => ({
  useDeviceEventContext: () => mockDeviceEvents,
}));

let mockSourceError: { code: number } | null = null;
const mockDismissSourceError = vi.fn();
vi.mock("../../src/hooks/useSourceError", () => ({
  useSourceError: () => ({ error: mockSourceError, dismiss: mockDismissSourceError }),
}));

import { clearDeviceDataCache } from "../../src/utils/deviceDataCache";
import * as presetsApi from "../../src/api/presets";
import * as devicesApi from "../../src/api/devices";
import * as dlnaApi from "../../src/api/dlna";
import { ApiError } from "../../src/api/types";
import type { PresetResponse } from "../../src/api/presets";
import { useState, type ReactNode } from "react";

// Mock child components
vi.mock("../../src/components/DeviceSwiper", () => ({
  default: ({
    children,
    onIndexChange,
  }: {
    children: ReactNode;
    onIndexChange: (index: number) => void;
  }) => (
    <div data-testid="device-swiper">
      <button onClick={() => onIndexChange(0)}>Device 1</button>
      <button onClick={() => onIndexChange(1)}>Device 2</button>
      <div data-testid="swiper-content">{children}</div>
    </div>
  ),
}));

vi.mock("../../src/components/NowPlaying", () => ({
  default: ({
    nowPlaying,
    headerLabel,
    headerAction,
  }: {
    nowPlaying: { title: string } | null;
    headerLabel?: string;
    headerAction?: ReactNode;
  }) => (
    <div data-testid="now-playing">
      <span data-testid="np-label">{headerLabel}</span>
      {headerAction}
      {nowPlaying ? nowPlaying.title : "No playback"}
    </div>
  ),
}));

vi.mock("../../src/components/DeviceNameEditor", () => ({
  default: ({ name }: { name: string }) => (
    <h2 className="device-name" data-test="device-name">
      {name}
    </h2>
  ),
}));

vi.mock("../../src/components/VolumeSlider", () => ({
  default: ({
    volume,
    onVolumeChange,
    muted,
    onMuteToggle,
  }: {
    volume: number;
    onVolumeChange: (v: number) => void;
    muted: boolean;
    onMuteToggle: () => void;
  }) => (
    <div data-testid="volume-slider">
      <input
        type="range"
        value={volume}
        onChange={(e) => onVolumeChange(Number(e.target.value))}
        data-testid="volume-input"
      />
      <button onClick={onMuteToggle} data-testid="mute-button">
        {muted ? "Unmute" : "Mute"}
      </button>
    </div>
  ),
}));

vi.mock("../../src/components/PresetRow", () => ({
  default: ({
    number,
    preset,
    state,
    onToggle,
    onChange,
  }: {
    number: number;
    preset: { station_name: string } | null;
    state: string;
    onToggle: () => void;
    onChange: () => void;
  }) => (
    <div data-testid={`preset-${number}`}>
      <span>Preset {number}</span>
      {preset ? (
        <>
          <span data-testid={`preset-${number}-name`}>{preset.station_name}</span>
          <button onClick={onChange} data-testid={`preset-${number}-change`}>
            Change
          </button>
          <button onClick={onToggle} data-testid={`preset-${number}-play`} data-state={state}>
            Play
          </button>
        </>
      ) : (
        <button onClick={onChange} data-testid={`preset-${number}-assign`}>
          Assign
        </button>
      )}
    </div>
  ),
}));

let mockZones: unknown[] = [];
vi.mock("../../src/hooks/useZones", () => ({
  useZones: () => ({ zones: mockZones, isLoading: false, error: null }),
}));

vi.mock("../../src/components/RadioSearch", async (importOriginal) => ({
  // the real SlotPicker: the recents list saves through it
  SlotPicker: (await importOriginal<typeof import("../../src/components/RadioSearch")>())
    .SlotPicker,
  default: function RadioSearchMock({
    isOpen,
    onClose,
    onStationSelect,
    onDelete,
    hasExistingPreset,
    presetNumber,
    onDlnaSave,
    playOn,
  }: {
    isOpen: boolean;
    onClose: () => void;
    presetNumber?: number | null;
    playOn?: string | null;
    onDlnaSave?: (request: {
      device_id: string;
      preset_number: number;
      server_id: string;
      parent_id: string;
      object_id: string;
    }) => void;
    onStationSelect: (station: {
      stationuuid: string;
      name: string;
      country: string;
      url: string;
      homepage: string;
      favicon: string;
    }) => void;
    onDelete?: () => void;
    hasExistingPreset?: boolean;
  }) {
    const [saveError, setSaveError] = useState("");
    if (!isOpen) return null;
    return (
      <div data-testid="radio-search-modal">
        <p data-testid="search-save-error">{saveError}</p>
        <span data-testid="search-mode">{playOn ? `play:${playOn}` : "assign"}</span>
        <button onClick={onClose} data-testid="search-close">
          Close
        </button>
        <button
          onClick={async () => {
            try {
              await onStationSelect({
                stationuuid: "test-uuid",
                name: "Test Radio",
                country: "Germany",
                url: "http://test.com",
                homepage: "http://test-homepage.com",
                favicon: "http://test-favicon.com/icon.png",
              });
            } catch (err) {
              // the page hands the failure to the dialog, which shows its own text for it
              setSaveError((err as Error).message);
            }
          }}
          data-testid="select-station"
        >
          Select Test Radio
        </button>
        <button
          onClick={() => {
            onDlnaSave?.({
              device_id: "AABBCC123456",
              preset_number: presetNumber ?? 0,
              server_id: "s1",
              parent_id: "0",
              object_id: "f1",
            });
            onClose();
          }}
          data-testid="dlna-save"
        >
          Save DLNA
        </button>
        {hasExistingPreset && onDelete && (
          <button onClick={onDelete} data-testid="search-delete-preset">
            Delete Preset
          </button>
        )}
      </div>
    );
  },
}));

vi.mock("../../src/components/DeviceGearMenu", () => ({
  default: () => <span data-testid="gear-menu" />,
}));

/** The preset slots render once the first presets answer arrived (a skeleton before). */
const presetsLoaded = () =>
  waitFor(() => expect(screen.queryByTestId("loading-indicator")).not.toBeInTheDocument());

describe("Devices Page", () => {
  const mockDevices = [
    {
      device_id: "AABBCC123456",
      name: "Living Room",
      model: "SoundTouch 30",
      ip: "192.168.1.101",
    },
    {
      device_id: "DDEEFF789012",
      name: "Küche",
      model: "SoundTouch 10",
      ip: "192.168.1.102",
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    mockNowPlayingState = null;
    mockSourceError = null;
    mockCapabilities = undefined;
    mockZones = [];
    window.localStorage.clear();

    // Reset volume hook mock state
    mockVolumeState = {
      volume: 45,
      muted: false,
      loading: false,
      setDeviceVolume: mockSetDeviceVolume,
      toggleMute: mockToggleMute,
    };

    // Setup default API mocks
    vi.mocked(presetsApi.getDevicePresets).mockResolvedValue([]);
    vi.mocked(devicesApi.playRecent).mockRejectedValue(
      new ApiError("no recent", { status: 404, code: "no_recent_item" })
    );
    vi.mocked(presetsApi.setPreset).mockResolvedValue({
      id: 1,
      device_id: "AABBCC123456",
      preset_number: 1,
      station_uuid: "test-uuid",
      station_name: "Test Radio",
      station_url: "http://test.com",
      created_at: "2024-01-01T00:00:00Z",
      updated_at: "2024-01-01T00:00:00Z",
    });
    vi.mocked(presetsApi.clearPreset).mockResolvedValue({ message: "Preset cleared" });
    vi.mocked(presetsApi.syncPresetsFromDevice).mockResolvedValue({
      message: "Synced",
      kept_stored_presets: false,
    });
  });

  // Helper function to render and wait for initial load to complete
  const renderAndWaitForLoad = async (devices = mockDevices) => {
    const result = render(
      <MemoryRouter>
        <Devices devices={devices} />
      </MemoryRouter>
    );
    // Wait for any pending state updates from useEffect
    await act(async () => {
      await vi
        .waitFor(
          () => {
            expect(presetsApi.getDevicePresets).toHaveBeenCalled();
          },
          { timeout: 100 }
        )
        .catch(() => {
          // May not be called if no devices
        });
    });
    return result;
  };

  describe("Device Display", () => {
    it("should display current device information", async () => {
      await renderAndWaitForLoad();

      // Component uses data-test, not data-testid, so use text queries
      expect(screen.getByText("Living Room")).toBeInTheDocument();
      expect(screen.getByText("SoundTouch 30")).toBeInTheDocument();
      expect(screen.getByText("192.168.1.101")).toBeInTheDocument();
    });

    it("should show all 6 preset buttons", async () => {
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });
      await presetsLoaded();

      for (let i = 1; i <= 6; i++) {
        expect(screen.getByTestId(`preset-${i}`)).toBeInTheDocument();
      }
    });

    it("should show empty state when no devices available", async () => {
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={[]} />
          </MemoryRouter>
        );
      });

      expect(screen.getByText("No devices found")).toBeInTheDocument();
      expect(screen.queryByTestId("device-swiper")).not.toBeInTheDocument();
    });
  });

  describe("Preset Assignment Flow", () => {
    it("offers the sync as a setting row under the preset list with its consequence", async () => {
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });
      await presetsLoaded();

      const button = screen.getByRole("button", { name: i18next.t("presets.syncFromDevice") });
      // label in name: the short visible label is part of the accessible name
      expect(button).toHaveTextContent(i18next.t("presets.syncAction"));
      const row = button.closest('[data-test="dv-sync"]') as HTMLElement;
      expect(row).toHaveTextContent(i18next.t("presets.syncRowLabel"));
      expect(row).toHaveTextContent(i18next.t("presets.syncRowConsequence"));
      const list = screen.getByTestId("preset-list");
      expect(list.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("shows the success notice under the button only after the sync from the device worked", async () => {
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });
      await presetsLoaded();
      mockShowToast.mockClear();

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: i18next.t("presets.syncFromDevice") }));
      });

      expect(await screen.findByText(i18next.t("presets.syncedTitle"))).toBeVisible();
      expect(screen.getByTestId("sync-result").closest("output")).not.toBeNull();
      expect(mockShowToast).not.toHaveBeenCalled();
    });

    it("says that the stored presets stay unchanged when the speaker uses another server", async () => {
      vi.mocked(presetsApi.syncPresetsFromDevice).mockResolvedValue({
        message: "Synced 0",
        kept_stored_presets: true,
      });
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });
      await presetsLoaded();
      mockShowToast.mockClear();

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: i18next.t("presets.syncFromDevice") }));
      });

      expect(await screen.findByText(i18next.t("presets.keptTitle"))).toBeVisible();
      expect(screen.queryByText(i18next.t("presets.syncedTitle"))).toBeNull();
      // retrying a speaker of another server changes nothing: no retry
      expect(
        within(screen.getByTestId("sync-result")).queryByRole("button", {
          name: i18next.t("common.retry"),
        })
      ).toBeNull();
    });

    it("offers a retry and no success when the speaker cannot be read", async () => {
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });
      await presetsLoaded();
      mockShowToast.mockClear();
      vi.mocked(presetsApi.syncPresetsFromDevice).mockRejectedValue(new Error("sync failed"));

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: i18next.t("presets.syncFromDevice") }));
      });

      expect(await screen.findByText(i18next.t("presets.keptTitle"))).toBeVisible();
      expect(screen.queryByText(i18next.t("presets.syncedTitle"))).toBeNull();
      expect(screen.queryByTestId("error-message")).toBeNull();
      expect(
        within(screen.getByTestId("sync-result")).getByRole("button", {
          name: i18next.t("common.retry"),
        })
      ).toBeVisible();
    });

    it("should open radio search modal when clicking assign button", async () => {
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });
      await presetsLoaded();

      const assignButton = screen.getByTestId("preset-1-assign");
      fireEvent.click(assignButton);

      expect(screen.getByTestId("radio-search-modal")).toBeInTheDocument();
    });

    it("should assign station to preset when selected from search", async () => {
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });

      // Allow the initial empty-DB auto-sync to finish before assigning.
      await waitFor(() => {
        expect(presetsApi.getDevicePresets).toHaveBeenCalledTimes(2);
      });
      await act(async () => {});

      // Open search for preset 1
      const assignButton = screen.getByTestId("preset-1-assign");
      fireEvent.click(assignButton);

      // Select station
      const selectButton = screen.getByTestId("select-station");
      fireEvent.click(selectButton);

      // Verify preset is assigned
      await waitFor(() => {
        expect(screen.getByTestId("preset-1-name")).toHaveTextContent("Test Radio");
      });

      // Note: Modal remains open (component behavior - user must close manually)
    });

    it("opens the dialog in play mode for this speaker from the browse entry", async () => {
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });
      await presetsLoaded();

      fireEvent.click(screen.getByRole("button", { name: i18next.t("presets.browse") }));

      expect(screen.getByTestId("search-mode")).toHaveTextContent("play:Living Room");
    });

    it("keeps the assign mode when a preset row opens the dialog", async () => {
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });
      await presetsLoaded();

      fireEvent.click(screen.getByTestId("preset-1-assign"));

      expect(screen.getByTestId("search-mode")).toHaveTextContent("assign");
    });

    it("should close search modal when clicking close button", async () => {
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });
      await presetsLoaded();

      // Open search
      fireEvent.click(screen.getByTestId("preset-2-assign"));
      expect(screen.getByTestId("radio-search-modal")).toBeInTheDocument();

      // Close search
      fireEvent.click(screen.getByTestId("search-close"));
      expect(screen.queryByTestId("radio-search-modal")).not.toBeInTheDocument();
    });

    it("should allow assigning different stations to different presets", async () => {
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });

      // Allow the initial empty-DB auto-sync to finish before assigning.
      await waitFor(() => {
        expect(presetsApi.getDevicePresets).toHaveBeenCalledTimes(2);
      });
      await act(async () => {});

      // Assign to preset 1
      fireEvent.click(screen.getByTestId("preset-1-assign"));
      fireEvent.click(screen.getByTestId("select-station"));

      await waitFor(() => {
        expect(screen.getByTestId("preset-1-name")).toHaveTextContent("Test Radio");
      });

      // Assign to preset 2
      fireEvent.click(screen.getByTestId("preset-2-assign"));
      fireEvent.click(screen.getByTestId("select-station"));

      await waitFor(() => {
        expect(screen.getByTestId("preset-2-name")).toHaveTextContent("Test Radio");
      });

      // Both presets should be assigned
      expect(screen.getByTestId("preset-1-name")).toBeInTheDocument();
      expect(screen.getByTestId("preset-2-name")).toBeInTheDocument();
    });
  });

  describe("Power Button", () => {
    it("refreshes now-playing state after toggling power (#416)", async () => {
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });

      await act(async () => {
        fireEvent.click(screen.getByLabelText("Power on/off"));
      });

      // The device's own SSE push can be delayed or missed entirely, so the
      // power button must force a fresh fetch itself instead of only
      // trusting the push channel -- otherwise the UI is stuck showing the
      // pre-toggle state until something else (e.g. a tab switch) happens
      // to remount the hook.
      await waitFor(() => {
        expect(mockRefreshNowPlaying).toHaveBeenCalled();
      });
    });
  });

  describe("Preset Playback", () => {
    it("should show play button for assigned preset", async () => {
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });
      await presetsLoaded();

      // Assign preset first
      await act(async () => {
        fireEvent.click(screen.getByTestId("preset-3-assign"));
      });
      await act(async () => {
        fireEvent.click(screen.getByTestId("select-station"));
      });

      await waitFor(() => {
        expect(screen.getByTestId("preset-3-play")).toBeInTheDocument();
      });

      // Click play and verify it calls the already-shipped backend API.
      await act(async () => {
        fireEvent.click(screen.getByTestId("preset-3-play"));
      });

      await waitFor(() => {
        expect(devicesApi.playPreset).toHaveBeenCalledWith("AABBCC123456", 3);
      });
      expect(screen.getByTestId("preset-3-play")).toBeInTheDocument();
    });
  });

  describe("Preset Overwrite Flow", () => {
    it("should directly overwrite an occupied preset without confirmation", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue([
        {
          id: 1,
          device_id: "AABBCC123456",
          preset_number: 4,
          station_uuid: "uuid-4",
          station_name: "Old Radio",
          station_url: "http://old.com",
          created_at: "2024-01-01T00:00:00Z",
          updated_at: "2024-01-01T00:00:00Z",
        },
      ]);

      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });

      await waitFor(() => {
        expect(screen.getByTestId("preset-4-name")).toBeInTheDocument();
      });

      // Click change on occupied preset → select new station
      fireEvent.click(screen.getByTestId("preset-4-change"));
      fireEvent.click(screen.getByTestId("select-station"));

      // Should call setPreset API directly without confirmation dialog
      await waitFor(() => {
        expect(presetsApi.setPreset).toHaveBeenCalledWith(
          expect.objectContaining({
            device_id: "AABBCC123456",
            preset_number: 4,
            station_name: "Test Radio",
          })
        );
      });
    });
  });

  describe("Preset Deletion", () => {
    it("should show delete button in search modal for occupied preset", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue([
        {
          id: 1,
          device_id: "AABBCC123456",
          preset_number: 3,
          station_uuid: "uuid-3",
          station_name: "Old Station",
          station_url: "http://old.com",
          created_at: "2024-01-01T00:00:00Z",
          updated_at: "2024-01-01T00:00:00Z",
        },
      ]);

      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });

      await waitFor(() => {
        expect(screen.getByTestId("preset-3-name")).toBeInTheDocument();
      });

      // Open search for occupied preset
      fireEvent.click(screen.getByTestId("preset-3-change"));

      // Delete button should be visible
      expect(screen.getByTestId("search-delete-preset")).toBeInTheDocument();
    });

    it("should delete preset when delete button is clicked", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue([
        {
          id: 1,
          device_id: "AABBCC123456",
          preset_number: 2,
          station_uuid: "uuid-2",
          station_name: "Delete Me",
          station_url: "http://delete.com",
          created_at: "2024-01-01T00:00:00Z",
          updated_at: "2024-01-01T00:00:00Z",
        },
      ]);

      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });

      await waitFor(() => {
        expect(screen.getByTestId("preset-2-name")).toHaveTextContent("Delete Me");
      });

      // Open search → click delete → confirm in dialog
      fireEvent.click(screen.getByTestId("preset-2-change"));
      fireEvent.click(screen.getByTestId("search-delete-preset"));

      await waitFor(() => {
        expect(screen.getByTestId("confirm-dialog-confirm")).toBeInTheDocument();
      });
      fireEvent.click(screen.getByTestId("confirm-dialog-confirm"));

      await waitFor(() => {
        expect(presetsApi.clearPreset).toHaveBeenCalledWith("AABBCC123456", 2);
      });

      // Modal should close and preset should be gone
      await waitFor(() => {
        expect(screen.queryByTestId("radio-search-modal")).not.toBeInTheDocument();
      });
    });

    it("should not show delete button for empty preset", async () => {
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });
      await presetsLoaded();

      // Open search for empty preset
      fireEvent.click(screen.getByTestId("preset-1-assign"));

      // Delete button should NOT be visible
      expect(screen.queryByTestId("search-delete-preset")).not.toBeInTheDocument();
    });
  });

  describe("Device Switching", () => {
    it("should render DeviceSwiper component", async () => {
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });

      expect(screen.getByTestId("device-swiper")).toBeInTheDocument();
    });

    it("should update displayed device when swiper index changes", async () => {
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });

      // Initially shows first device
      expect(screen.getByText("Living Room")).toBeInTheDocument();

      // Switch to second device
      await act(async () => {
        fireEvent.click(screen.getByText("Device 2"));
      });

      // Should show second device
      expect(screen.getByText("Küche")).toBeInTheDocument();
      expect(screen.getByText("192.168.1.102")).toBeInTheDocument();
    });
  });

  describe("Volume Control", () => {
    it("should render volume slider", async () => {
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });

      expect(screen.getByTestId("volume-slider")).toBeInTheDocument();
      expect(screen.getByTestId("volume-input")).toHaveValue("45");
    });

    it("should call setDeviceVolume when slider changes", async () => {
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });

      const volumeInput = screen.getByTestId("volume-input");
      await act(async () => {
        fireEvent.change(volumeInput, { target: { value: "75" } });
      });

      expect(mockSetDeviceVolume).toHaveBeenCalledWith(75);
    });

    it("should call toggleMute when mute button clicked", async () => {
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });

      const muteButton = screen.getByTestId("mute-button");

      // Initially not muted
      expect(muteButton).toHaveTextContent("Mute");

      // Toggle mute
      await act(async () => {
        fireEvent.click(muteButton);
      });
      expect(mockToggleMute).toHaveBeenCalledTimes(1);
    });
  });

  describe("API Integration", () => {
    it("should load presets from API on mount", async () => {
      const mockPresets = [
        {
          id: 1,
          device_id: "AABBCC123456",
          preset_number: 1,
          station_uuid: "uuid-1",
          station_name: "Radio One",
          station_url: "http://radio1.com",
          created_at: "2024-01-01T00:00:00Z",
          updated_at: "2024-01-01T00:00:00Z",
        },
        {
          id: 2,
          device_id: "AABBCC123456",
          preset_number: 3,
          station_uuid: "uuid-3",
          station_name: "Radio Three",
          station_url: "http://radio3.com",
          created_at: "2024-01-01T00:00:00Z",
          updated_at: "2024-01-01T00:00:00Z",
        },
      ];

      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(mockPresets);

      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });

      // Should call API with device_id
      await waitFor(() => {
        expect(presetsApi.getDevicePresets).toHaveBeenCalledWith("AABBCC123456");
      });

      // Should display loaded presets
      await waitFor(() => {
        expect(screen.getByTestId("preset-1-name")).toHaveTextContent("Radio One");
        expect(screen.getByTestId("preset-3-name")).toHaveTextContent("Radio Three");
      });
    });

    it("should call setPreset API when assigning station", async () => {
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });
      await presetsLoaded();

      // Open search and select station
      fireEvent.click(screen.getByTestId("preset-2-assign"));
      fireEvent.click(screen.getByTestId("select-station"));

      // Should call API with correct parameters
      await waitFor(() => {
        expect(presetsApi.setPreset).toHaveBeenCalledWith({
          device_id: "AABBCC123456",
          preset_number: 2,
          station_uuid: "test-uuid",
          station_name: "Test Radio",
          station_url: "http://test.com",
          station_homepage: "http://test-homepage.com",
          station_favicon: "http://test-favicon.com/icon.png",
        });
      });
    });

    it("should call setPreset API directly when overwriting existing preset", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue([
        {
          id: 1,
          device_id: "AABBCC123456",
          preset_number: 4,
          station_uuid: "uuid-4",
          station_name: "Radio Four",
          station_url: "http://radio4.com",
          created_at: "2024-01-01T00:00:00Z",
          updated_at: "2024-01-01T00:00:00Z",
        },
      ]);

      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });

      await waitFor(() => {
        expect(screen.getByTestId("preset-4-name")).toBeInTheDocument();
      });

      // Click change → select station → should save directly
      fireEvent.click(screen.getByTestId("preset-4-change"));
      fireEvent.click(screen.getByTestId("select-station"));

      // Should call setPreset API directly without confirmation
      await waitFor(() => {
        expect(presetsApi.setPreset).toHaveBeenCalledWith(
          expect.objectContaining({
            device_id: "AABBCC123456",
            preset_number: 4,
          })
        );
      });
    });

    it("should reload presets when device changes", async () => {
      const device1Presets = [
        {
          id: 1,
          device_id: "AABBCC123456",
          preset_number: 1,
          station_uuid: "uuid-1",
          station_name: "Device 1 Radio",
          station_url: "http://radio1.com",
          created_at: "2024-01-01T00:00:00Z",
          updated_at: "2024-01-01T00:00:00Z",
        },
      ];

      const device2Presets = [
        {
          id: 2,
          device_id: "DDEEFF789012",
          preset_number: 2,
          station_uuid: "uuid-2",
          station_name: "Device 2 Radio",
          station_url: "http://radio2.com",
          created_at: "2024-01-01T00:00:00Z",
          updated_at: "2024-01-01T00:00:00Z",
        },
      ];

      vi.mocked(presetsApi.getDevicePresets)
        .mockResolvedValueOnce(device1Presets)
        .mockResolvedValueOnce(device2Presets);

      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });

      // Wait for device 1 presets to load
      await waitFor(() => {
        expect(screen.getByTestId("preset-1-name")).toHaveTextContent("Device 1 Radio");
      });

      // Switch to device 2
      fireEvent.click(screen.getByText("Device 2"));

      // Should load device 2 presets
      await waitFor(() => {
        expect(presetsApi.getDevicePresets).toHaveBeenCalledWith("DDEEFF789012");
        expect(screen.getByTestId("preset-2-name")).toHaveTextContent("Device 2 Radio");
      });

      // Device 1 preset should be gone
      expect(screen.queryByText("Device 1 Radio")).not.toBeInTheDocument();
    });
  });

  describe("Error Handling", () => {
    // Suppress console.error for error handling tests (expected behavior)
    const originalConsoleError = console.error;
    beforeEach(() => {
      console.error = vi.fn();
    });
    afterEach(() => {
      console.error = originalConsoleError;
    });

    it("should display error when loading presets fails", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockRejectedValue(new Error("Network error"));

      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });

      // Should display error message
      await waitFor(() => {
        expect(screen.getByTestId("error-message")).toHaveTextContent(
          "Presets could not be loaded. Please try again."
        );
      });
    });

    it("should dismiss error message when clicking close", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockRejectedValue(new Error("Network error"));

      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });

      await waitFor(() => {
        expect(screen.getByTestId("error-message")).toBeInTheDocument();
      });

      // Click close button
      const closeButton = screen.getByTestId("error-message").querySelector("button");
      fireEvent.click(closeButton!);

      // Error should be gone
      await waitFor(() => {
        expect(screen.queryByTestId("error-message")).not.toBeInTheDocument();
      });
    });

    it("keeps the dialog open when setting a preset fails; the dialog says it (UA-081)", async () => {
      vi.mocked(presetsApi.setPreset).mockRejectedValue(new Error("Failed to save preset"));

      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });
      await presetsLoaded();

      // Try to assign preset
      fireEvent.click(screen.getByTestId("preset-1-assign"));
      fireEvent.click(screen.getByTestId("select-station"));

      await waitFor(() => expect(presetsApi.setPreset).toHaveBeenCalled());
      await act(async () => {});
      expect(screen.getByTestId("search-save-error")).toHaveTextContent("Failed to save preset");
      expect(screen.queryByTestId("error-message")).not.toBeInTheDocument();
      expect(mockShowToast).not.toHaveBeenCalled();
    });

    it("keeps the dialog open when overwriting a preset fails (UA-081)", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue([
        {
          id: 1,
          device_id: "AABBCC123456",
          preset_number: 1,
          station_uuid: "uuid-1",
          station_name: "Test Radio",
          station_url: "http://test.com",
          created_at: "2024-01-01T00:00:00Z",
          updated_at: "2024-01-01T00:00:00Z",
        },
      ]);

      vi.mocked(presetsApi.setPreset).mockRejectedValue(new Error("Failed to save preset"));

      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });

      await waitFor(() => {
        expect(screen.getByTestId("preset-1-name")).toBeInTheDocument();
      });

      // Click change → select station (saves directly, no confirmation)
      fireEvent.click(screen.getByTestId("preset-1-change"));
      fireEvent.click(screen.getByTestId("select-station"));

      await waitFor(() => expect(presetsApi.setPreset).toHaveBeenCalled());
      await act(async () => {});
      expect(screen.getByTestId("search-save-error")).toHaveTextContent("Failed to save preset");
      expect(screen.queryByTestId("error-message")).not.toBeInTheDocument();
      expect(mockShowToast).not.toHaveBeenCalled();
    });
  });

  describe("Loading States", () => {
    it("should show loading indicator while loading presets", async () => {
      let resolvePresets: (value: PresetResponse[]) => void;
      const presetsPromise = new Promise<PresetResponse[]>((resolve) => {
        resolvePresets = resolve;
      });

      vi.mocked(presetsApi.getDevicePresets).mockReturnValue(presetsPromise);

      // Use fake timers to advance past the 500ms debounce
      vi.useFakeTimers();
      render(
        <MemoryRouter>
          <Devices devices={mockDevices} />
        </MemoryRouter>
      );

      // Advance past the 500ms debounce
      await act(async () => {
        vi.advanceTimersByTime(600);
      });
      vi.useRealTimers();

      // Should now be loading (loadPresets fired and set loading=true)
      await waitFor(() => {
        expect(screen.getByTestId("loading-indicator")).toBeInTheDocument();
      });

      // Resolve presets
      resolvePresets!([]);

      // Loading should disappear
      await waitFor(() => {
        expect(screen.queryByTestId("loading-indicator")).not.toBeInTheDocument();
      });
    });

    it("should show loading indicator while saving preset", async () => {
      let resolveSetPreset: (value: PresetResponse) => void;
      const setPresetPromise = new Promise<PresetResponse>((resolve) => {
        resolveSetPreset = resolve;
      });

      vi.mocked(presetsApi.setPreset).mockReturnValue(setPresetPromise);

      render(
        <MemoryRouter>
          <Devices devices={mockDevices} />
        </MemoryRouter>
      );

      // Wait for initial load to complete
      await waitFor(() => {
        expect(screen.queryByTestId("loading-indicator")).not.toBeInTheDocument();
      });

      // Start assigning preset
      fireEvent.click(screen.getByTestId("preset-1-assign"));
      fireEvent.click(screen.getByTestId("select-station"));

      // Should show loading
      await waitFor(() => {
        expect(screen.getByTestId("loading-indicator")).toBeInTheDocument();
      });

      // Resolve save
      resolveSetPreset!({
        id: 1,
        device_id: "AABBCC123456",
        preset_number: 1,
        station_uuid: "test-uuid",
        station_name: "Test Radio",
        station_url: "http://test.com",
        created_at: "2024-01-01T00:00:00Z",
        updated_at: "2024-01-01T00:00:00Z",
      });

      // Loading should disappear
      await waitFor(() => {
        expect(screen.queryByTestId("loading-indicator")).not.toBeInTheDocument();
      });
    });
  });
  describe("Remove online device", () => {
    it("offers the quiet remove button and the dialog says the device is reachable", async () => {
      const onRemoveDevice = vi.fn();
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} onRemoveDevice={onRemoveDevice} />
          </MemoryRouter>
        );
      });

      const button = screen.getByRole("button", { name: /remove device/i });
      expect(button).toHaveClass("btn-ghost");
      fireEvent.click(button);

      const dialog = await screen.findByRole("alertdialog");
      expect(dialog).toHaveTextContent("Living Room");
      expect(dialog).toHaveTextContent(/is reachable/i);

      fireEvent.click(await screen.findByTestId("confirm-dialog-confirm"));
      await waitFor(() => {
        expect(deleteDeviceById).toHaveBeenCalledWith(mockDevices[0]!.device_id);
        expect(onRemoveDevice).toHaveBeenCalledWith(mockDevices[0]!.device_id);
      });
    });
  });

  describe("Remove offline device", () => {
    afterEach(() => {
      _resetOfflineStore();
    });

    const openRemoveDialog = async () => {
      markDeviceOffline(mockDevices[0]!.device_id);
      const onRemoveDevice = vi.fn();
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} onRemoveDevice={onRemoveDevice} />
          </MemoryRouter>
        );
      });
      fireEvent.click(screen.getByRole("button", { name: /remove device|delete device/i }));
      return onRemoveDevice;
    };

    it("asks for confirmation naming the device before removing it", async () => {
      await openRemoveDialog();

      const dialog = await screen.findByRole("alertdialog");
      expect(dialog).toHaveTextContent("Living Room");
      expect(deleteDeviceById).not.toHaveBeenCalled();
    });

    it("does not remove the device when the user cancels", async () => {
      const onRemoveDevice = await openRemoveDialog();

      fireEvent.click(await screen.findByTestId("confirm-dialog-cancel"));

      expect(deleteDeviceById).not.toHaveBeenCalled();
      expect(onRemoveDevice).not.toHaveBeenCalled();
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });

    it("removes the device after the user confirms", async () => {
      const onRemoveDevice = await openRemoveDialog();

      fireEvent.click(await screen.findByTestId("confirm-dialog-confirm"));

      await waitFor(() => {
        expect(deleteDeviceById).toHaveBeenCalledWith(mockDevices[0]!.device_id);
        expect(onRemoveDevice).toHaveBeenCalledWith(mockDevices[0]!.device_id);
      });
    });
  });

  describe("Source switch, keys and preset toggle", () => {
    const presetRows = [
      {
        id: 1,
        device_id: "AABBCC123456",
        preset_number: 1,
        station_uuid: "u1",
        station_name: "SWR3",
        station_url: "http://a",
        created_at: "2024-01-01T00:00:00Z",
        updated_at: "2024-01-01T00:00:00Z",
      },
      {
        id: 2,
        device_id: "AABBCC123456",
        preset_number: 2,
        station_uuid: "u2",
        station_name: "NDR 2",
        station_url: "http://b",
        created_at: "2024-01-01T00:00:00Z",
        updated_at: "2024-01-01T00:00:00Z",
      },
    ];
    const playing = (source: string, extra: Record<string, unknown> = {}) => ({
      source,
      state: "PLAY_STATE",
      ...extra,
    });
    const renderDevices = async () => {
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });
    };

    it("shows three source buttons and presses the one the device plays", async () => {
      mockNowPlayingState = playing("BLUETOOTH", { station_name: "iPhone" });
      await renderDevices();

      expect(screen.getByRole("button", { name: "Bluetooth" })).toHaveAttribute(
        "aria-pressed",
        "true"
      );
      expect(screen.getByRole("button", { name: "Presets" })).toHaveAttribute(
        "aria-pressed",
        "false"
      );
    });

    it("offers no AUX key on a device that lists no AUX source (ST300)", async () => {
      mockCapabilities = { listed_sources: ["BLUETOOTH", "PRODUCT", "TUNEIN"] };
      mockNowPlayingState = playing("INTERNET_RADIO", { station_name: "SWR3" });
      await renderDevices();

      expect(screen.queryByRole("button", { name: "AUX" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Bluetooth" })).toBeInTheDocument();
    });

    it("switches to AUX through the backend and refreshes now playing", async () => {
      mockNowPlayingState = playing("INTERNET_RADIO", { station_name: "SWR3" });
      await renderDevices();

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "AUX" }));
      });

      await waitFor(() => {
        expect(devicesApi.selectSource).toHaveBeenCalledWith("AABBCC123456", "AUX");
      });
      expect(mockRefreshNowPlaying).toHaveBeenCalled();
    });

    it("shows the header text Switching... while the switch runs", async () => {
      mockNowPlayingState = playing("INTERNET_RADIO", { station_name: "SWR3" });
      let finish: () => void = () => {};
      vi.mocked(devicesApi.selectSource).mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          })
      );
      await renderDevices();

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Bluetooth" }));
      });
      expect(screen.getByTestId("np-label")).toHaveTextContent("Switching to Bluetooth…");
      expect(screen.getByRole("button", { name: "Bluetooth" })).toHaveAttribute(
        "aria-busy",
        "true"
      );

      await act(async () => {
        finish();
      });
      expect(screen.getByTestId("np-label")).toHaveTextContent("");
    });

    it("marks the key and shows a toast with retry when the switch fails", async () => {
      mockNowPlayingState = playing("INTERNET_RADIO", { station_name: "SWR3" });
      vi.mocked(devicesApi.selectSource).mockRejectedValueOnce(new Error("offline"));
      await renderDevices();

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "AUX" }));
      });

      const marked = await screen.findByRole("button", { name: "AUX, not reachable. Try again" });
      expect(marked).toHaveClass("si-bb--fail");
      expect(screen.getByRole("button", { name: "Presets" })).toHaveAttribute(
        "aria-pressed",
        "true"
      );
      expect(mockShowToast).toHaveBeenCalledWith(
        "AUX not reachable",
        "error",
        expect.objectContaining({
          action: { label: "Try again", onClick: expect.any(Function) },
        })
      );

      // tapping the marked key tries again; success clears the marker and the toast
      await act(async () => {
        fireEvent.click(marked);
      });
      expect(devicesApi.selectSource).toHaveBeenCalledTimes(2);
      await waitFor(() => expect(mockHideToast).toHaveBeenCalled());
      expect(screen.queryByRole("button", { name: /not reachable/ })).not.toBeInTheDocument();
    });

    it("retries from the toast action", async () => {
      mockNowPlayingState = playing("INTERNET_RADIO", { station_name: "SWR3" });
      vi.mocked(devicesApi.selectSource).mockRejectedValueOnce(new Error("offline"));
      await renderDevices();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "AUX" }));
      });
      await screen.findByRole("button", { name: "AUX, not reachable. Try again" });

      const options = mockShowToast.mock.calls.at(-1)?.[2] as {
        action: { onClick: () => void };
      };
      await act(async () => {
        options.action.onClick();
      });
      expect(devicesApi.selectSource).toHaveBeenCalledTimes(2);
    });

    it("Presets plays the preset this device played last", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      window.localStorage.setItem("oct.lastPreset.AABBCC123456", "2");
      mockNowPlayingState = playing("BLUETOOTH", { station_name: "iPhone" });
      await renderDevices();
      await waitFor(() => expect(screen.getByTestId("preset-2-name")).toBeInTheDocument());

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Presets" }));
      });

      await waitFor(() => {
        expect(devicesApi.playPreset).toHaveBeenCalledWith("AABBCC123456", 2);
      });
    });

    it("Presets falls back to the first saved preset when none was played yet", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue([presetRows[1]!]);
      mockNowPlayingState = playing("AUX");
      await renderDevices();
      await waitFor(() => expect(screen.getByTestId("preset-2-name")).toBeInTheDocument());

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Presets" }));
      });

      await waitFor(() => {
        expect(devicesApi.playPreset).toHaveBeenCalledWith("AABBCC123456", 2);
      });
    });

    it("Presets tells the user when no preset is saved and starts nothing", async () => {
      mockNowPlayingState = playing("BLUETOOTH", { station_name: "iPhone" });
      await renderDevices();

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Presets" }));
      });

      expect(mockShowToast).toHaveBeenCalledWith(
        "No preset is saved yet. Assign a station to a preset first.",
        "warning"
      );
      expect(devicesApi.playPreset).not.toHaveBeenCalled();
    });

    it("remembers a preset that is playing as the last one", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      mockNowPlayingState = playing("INTERNET_RADIO", { station_name: "NDR 2" });
      await renderDevices();

      await waitFor(() => {
        expect(window.localStorage.getItem("oct.lastPreset.AABBCC123456")).toBe("2");
      });
    });

    it("a preset changed on the speaker updates its row without a reload", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      await renderDevices();
      await waitFor(() => expect(screen.getByTestId("preset-2-name")).toHaveTextContent("NDR 2"));

      act(() =>
        sseSubs.presets!({
          device_id: "AABBCC123456",
          presets: [presetRows[0], { ...presetRows[1], station_name: "Radio Neu" }],
        })
      );

      expect(screen.getByTestId("preset-2-name")).toHaveTextContent("Radio Neu");
      expect(presetsApi.getDevicePresets).toHaveBeenCalledTimes(1);
    });

    it("a preset row toggles: start, pause, resume", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      await renderDevices();
      await waitFor(() => expect(screen.getByTestId("preset-1-play")).toBeInTheDocument());

      // idle: starts the preset
      await act(async () => {
        fireEvent.click(screen.getByTestId("preset-1-play"));
      });
      expect(devicesApi.playPreset).toHaveBeenCalledWith("AABBCC123456", 1);
      expect(devicesApi.togglePlayPause).not.toHaveBeenCalled();
    });

    it("pauses a running preset with the play/pause key instead of restarting it", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      mockNowPlayingState = playing("INTERNET_RADIO", { station_name: "SWR3" });
      await renderDevices();
      await waitFor(() =>
        expect(screen.getByTestId("preset-1-play")).toHaveAttribute("data-state", "playing")
      );

      await act(async () => {
        fireEvent.click(screen.getByTestId("preset-1-play"));
      });

      expect(devicesApi.togglePlayPause).toHaveBeenCalledWith("AABBCC123456");
      expect(devicesApi.playPreset).not.toHaveBeenCalled();
    });

    it("resumes a paused preset", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      mockNowPlayingState = {
        source: "INTERNET_RADIO",
        state: "PAUSE_STATE",
        station_name: "SWR3",
      };
      await renderDevices();
      await waitFor(() =>
        expect(screen.getByTestId("preset-1-play")).toHaveAttribute("data-state", "paused")
      );

      await act(async () => {
        fireEvent.click(screen.getByTestId("preset-1-play"));
      });

      expect(devicesApi.togglePlayPause).toHaveBeenCalledTimes(1);
      expect(devicesApi.playPreset).not.toHaveBeenCalled();
    });

    it("a radio preset stays starting until the speaker plays it and playing through a stop", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      const view = render(
        <MemoryRouter>
          <Devices devices={mockDevices} />
        </MemoryRouter>
      );
      await waitFor(() => expect(screen.getByTestId("preset-1-play")).toBeInTheDocument());

      await act(async () => {
        fireEvent.click(screen.getByTestId("preset-1-play"));
      });
      expect(devicesApi.playPreset).toHaveBeenCalledWith("AABBCC123456", 1);
      // The request returned; the speaker has not reported the station yet.
      expect(screen.getByTestId("preset-1-play")).toHaveAttribute("data-state", "starting");

      const report = (state: string) => {
        mockNowPlayingState = { source: "INTERNET_RADIO", state, station_name: "SWR3" };
        view.rerender(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
        return screen.getByTestId("preset-1-play").getAttribute("data-state");
      };
      expect(report("BUFFERING_STATE")).toBe("buffering");
      expect(report("PLAY_STATE")).toBe("playing");
      expect(report("STOP_STATE")).toBe("playing");
      expect(report("BUFFERING_STATE")).toBe("playing");
      expect(report("PLAY_STATE")).toBe("playing");
    });

    it("a renamed radio station still plays its row by the backend slot", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      mockNowPlayingState = playing("TUNEIN", { station_name: "SWR3", preset_number: 2 });
      await renderDevices();

      await waitFor(() =>
        expect(screen.getByTestId("preset-2-play")).toHaveAttribute("data-state", "playing")
      );
      // The name matches row 1, but the backend's slot decides
      expect(screen.getByTestId("preset-1-play")).toHaveAttribute("data-state", "idle");
    });

    it("a preset changed elsewhere goes from starting to playing, not to nothing", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      const view = render(
        <MemoryRouter>
          <Devices devices={mockDevices} />
        </MemoryRouter>
      );
      await waitFor(() => expect(screen.getByTestId("preset-2-play")).toBeInTheDocument());

      await act(async () => {
        fireEvent.click(screen.getByTestId("preset-2-play"));
      });
      expect(screen.getByTestId("preset-2-play")).toHaveAttribute("data-state", "starting");

      // The stored name "NDR 2" is stale: the speaker plays the station under a new name
      const report = (state: string) => {
        mockNowPlayingState = {
          source: "LOCAL_INTERNET_RADIO",
          state,
          station_name: "Changed In Another App",
          preset_number: 2,
        };
        view.rerender(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
        return screen.getByTestId("preset-2-play").getAttribute("data-state");
      };
      expect(report("BUFFERING_STATE")).toBe("buffering");
      expect(report("PLAY_STATE")).toBe("playing");
    });

    it("falls back to the station name when the backend found no slot", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      mockNowPlayingState = playing("INTERNET_RADIO", {
        station_name: "NDR 2",
        preset_number: null,
      });
      await renderDevices();

      await waitFor(() =>
        expect(screen.getByTestId("preset-2-play")).toHaveAttribute("data-state", "playing")
      );
    });

    it("a pause from the row shows paused at once", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      mockNowPlayingState = playing("INTERNET_RADIO", { station_name: "SWR3" });
      const view = render(
        <MemoryRouter>
          <Devices devices={mockDevices} />
        </MemoryRouter>
      );
      await waitFor(() =>
        expect(screen.getByTestId("preset-1-play")).toHaveAttribute("data-state", "playing")
      );
      await act(async () => {
        fireEvent.click(screen.getByTestId("preset-1-play"));
      });
      mockNowPlayingState = {
        source: "INTERNET_RADIO",
        state: "PAUSE_STATE",
        station_name: "SWR3",
      };
      view.rerender(
        <MemoryRouter>
          <Devices devices={mockDevices} />
        </MemoryRouter>
      );
      expect(screen.getByTestId("preset-1-play")).toHaveAttribute("data-state", "paused");
    });

    it("marks a preset as failed when the start fails and announces it", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      vi.mocked(devicesApi.playPreset).mockRejectedValueOnce(new Error("nope"));
      await renderDevices();
      await waitFor(() => expect(screen.getByTestId("preset-1-play")).toBeInTheDocument());

      await act(async () => {
        fireEvent.click(screen.getByTestId("preset-1-play"));
      });

      await waitFor(() => {
        expect(screen.getByTestId("preset-1-play")).toHaveAttribute("data-state", "failed");
      });
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Preset 1 (SWR3) could not be started. Tap it to try again."
      );
    });

    it("sends previous and next for a source with tracks", async () => {
      mockNowPlayingState = playing("STORED_MUSIC", {
        station_name: "Album",
        skip_enabled: true,
        skip_previous_enabled: true,
      });
      await renderDevices();

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Next track" }));
      });
      expect(devicesApi.nextTrack).toHaveBeenCalledWith("AABBCC123456");

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Previous track" }));
      });
      expect(devicesApi.prevTrack).toHaveBeenCalledWith("AABBCC123456");
    });

    it("disables previous/next for radio, and dashed keys with a note for AUX", async () => {
      mockNowPlayingState = playing("INTERNET_RADIO", { station_name: "SWR3" });
      const { unmount } = render(
        <MemoryRouter>
          <Devices devices={mockDevices} />
        </MemoryRouter>
      );
      expect(screen.getByRole("button", { name: "Next track" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
      unmount();

      mockNowPlayingState = playing("AUX");
      render(
        <MemoryRouter>
          <Devices devices={mockDevices} />
        </MemoryRouter>
      );
      expect(screen.getByRole("button", { name: "Pause" })).toHaveAttribute(
        "aria-disabled",
        "true"
      );
      expect(screen.getByText(/^AUX: the playback keys have no effect here/)).toBeInTheDocument();
    });

    it("shows the three keys inert on Bluetooth, with the reason", async () => {
      mockNowPlayingState = playing("BLUETOOTH");
      render(
        <MemoryRouter>
          <Devices devices={mockDevices} />
        </MemoryRouter>
      );
      for (const name of ["Previous track", "Pause", "Next track"]) {
        expect(screen.getByRole("button", { name })).toHaveAttribute("aria-disabled", "true");
      }
      expect(
        screen.getByText(/^Bluetooth: the playback keys have no effect here/)
      ).toBeInTheDocument();
    });

    const playKey = () =>
      within(screen.getByRole("group", { name: i18next.t("player.playbackTitle") })).getByRole(
        "button",
        { name: "Play" }
      );

    it("enables previous and next only as far as the speaker allows", async () => {
      mockNowPlayingState = playing("STORED_MUSIC", {
        skip_enabled: true,
        skip_previous_enabled: false,
      });
      await renderDevices();
      expect(screen.getByRole("button", { name: "Next track" })).toBeEnabled();
      expect(screen.getByRole("button", { name: "Previous track" })).toBeDisabled();
    });

    it.each([
      ["INVALID_SOURCE", { source: "INVALID_SOURCE", state: "STOP_STATE" }],
      ["no now playing", null],
    ])("without a source (%s) skip stays off and play starts the last preset", async (_l, np) => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      window.localStorage.setItem("oct.lastPreset.AABBCC123456", "2");
      mockNowPlayingState = np && { ...np, skip_enabled: true, skip_previous_enabled: true };
      await renderDevices();
      await waitFor(() => expect(screen.getByTestId("preset-2-name")).toBeInTheDocument());
      expect(screen.getByRole("button", { name: "Next track" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Previous track" })).toBeDisabled();

      await act(async () => {
        fireEvent.click(playKey());
      });
      expect(devicesApi.playPreset).toHaveBeenCalledWith("AABBCC123456", 2);
      expect(devicesApi.togglePlayPause).not.toHaveBeenCalled();
    });

    it("without a source play starts the most recent item first", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      window.localStorage.setItem("oct.lastPreset.AABBCC123456", "2");
      vi.mocked(devicesApi.playRecent).mockResolvedValueOnce({
        device_id: "AABBCC123456",
        source: "TUNEIN",
        location: "/v1/playback/station/s1",
        name: "Radio Eins",
      });
      mockNowPlayingState = { source: "INVALID_SOURCE", state: "STOP_STATE" };
      await renderDevices();
      await waitFor(() => expect(screen.getByTestId("preset-2-name")).toBeInTheDocument());

      await act(async () => {
        fireEvent.click(playKey());
      });
      expect(devicesApi.playRecent).toHaveBeenCalledWith("AABBCC123456");
      expect(devicesApi.playPreset).not.toHaveBeenCalled();
      expect(mockRefreshNowPlaying).toHaveBeenCalled();
      expect(mockShowToast).not.toHaveBeenCalled();
    });

    it("without a source and without any recent item play falls back to the last preset", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      window.localStorage.setItem("oct.lastPreset.AABBCC123456", "2");
      mockNowPlayingState = { source: "INVALID_SOURCE", state: "STOP_STATE" };
      await renderDevices();
      await waitFor(() => expect(screen.getByTestId("preset-2-name")).toBeInTheDocument());

      await act(async () => {
        fireEvent.click(playKey());
      });
      expect(devicesApi.playPreset).toHaveBeenCalledWith("AABBCC123456", 2);
      expect(mockShowToast).not.toHaveBeenCalled();
    });

    it("without a recent item and without a last preset play turns disabled", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      mockNowPlayingState = { source: "INVALID_SOURCE", state: "STOP_STATE" };
      await renderDevices();
      await waitFor(() => expect(screen.getByTestId("preset-2-name")).toBeInTheDocument());
      expect(playKey()).toBeEnabled();

      await act(async () => {
        fireEvent.click(playKey());
      });
      expect(devicesApi.playPreset).not.toHaveBeenCalled();
      expect(mockShowToast).not.toHaveBeenCalled();
      expect(playKey()).toBeDisabled();
      const reason = i18next.t("device.nothingToPlay");
      expect(playKey()).toHaveAccessibleDescription(reason);
      expect(screen.getAllByRole("status").map((el) => el.textContent)).toContain(reason);
    });

    it.each([
      [502, "play_failed", i18next.t("errors.api.play_failed")],
      [503, "device_unreachable", i18next.t("errors.api.device_unreachable")],
    ])("a failed play-recent (%s %s) shows the error toast", async (status, code, message) => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      window.localStorage.setItem("oct.lastPreset.AABBCC123456", "2");
      vi.mocked(devicesApi.playRecent).mockRejectedValueOnce(
        new ApiError("failed", { status, code })
      );
      mockNowPlayingState = { source: "INVALID_SOURCE", state: "STOP_STATE" };
      await renderDevices();
      await waitFor(() => expect(screen.getByTestId("preset-2-name")).toBeInTheDocument());

      await act(async () => {
        fireEvent.click(playKey());
      });
      expect(mockShowToast).toHaveBeenCalledWith(message, "error", {
        action: { label: "Retry", onClick: expect.any(Function) },
      });
      expect(devicesApi.playPreset).not.toHaveBeenCalled();
      expect(playKey()).toBeEnabled();
    });

    it("the Retry of a failed command sends it again, once, only when the user taps it", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      window.localStorage.setItem("oct.lastPreset.AABBCC123456", "2");
      vi.mocked(devicesApi.playRecent)
        .mockRejectedValueOnce(new ApiError("failed", { status: 503, code: "device_unreachable" }))
        .mockResolvedValue({ name: "Recent" } as never);
      mockNowPlayingState = { source: "INVALID_SOURCE", state: "STOP_STATE" };
      await renderDevices();
      await waitFor(() => expect(screen.getByTestId("preset-2-name")).toBeInTheDocument());

      await act(async () => {
        fireEvent.click(playKey());
      });
      expect(devicesApi.playRecent).toHaveBeenCalledTimes(1); // nothing is repeated by itself
      const options = mockShowToast.mock.calls.at(-1)?.[2] as {
        action: { onClick: () => void };
      };
      await act(async () => {
        options.action.onClick();
      });
      expect(devicesApi.playRecent).toHaveBeenCalledTimes(2);
    });

    describe("a Retry that is pressed late (UA-036)", () => {
      const retry = () =>
        (mockShowToast.mock.calls.at(-1)?.[2] as { action: { onClick: () => void } }).action;
      const page = () => (
        <MemoryRouter>
          <Devices devices={mockDevices} />
        </MemoryRouter>
      );

      it("sends nothing when the speaker already does what was wanted", async () => {
        mockNowPlayingState = { ...playing("INTERNET_RADIO"), state: "PAUSE_STATE" };
        vi.mocked(devicesApi.togglePlayPause).mockRejectedValueOnce(new Error("offline"));
        const { rerender } = render(page());
        await act(async () => fireEvent.click(playKey()));
        expect(devicesApi.togglePlayPause).toHaveBeenCalledTimes(1);

        mockNowPlayingState = playing("INTERNET_RADIO"); // started on the speaker meanwhile
        rerender(page());
        await act(async () => retry().onClick());
        expect(devicesApi.togglePlayPause).toHaveBeenCalledTimes(1);

        mockNowPlayingState = { ...playing("INTERNET_RADIO"), state: "PAUSE_STATE" };
        rerender(page());
        await act(async () => retry().onClick());
        expect(devicesApi.togglePlayPause).toHaveBeenCalledTimes(2);
      });

      it("goes away with its speaker; a later failure of that speaker has no Retry", async () => {
        mockShowToast.mockReturnValue(7);
        mockNowPlayingState = { ...playing("INTERNET_RADIO"), state: "PAUSE_STATE" };
        let fail: (error: Error) => void = () => {};
        vi.mocked(devicesApi.togglePlayPause)
          .mockRejectedValueOnce(new Error("offline"))
          .mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
        await renderDevices();
        await act(async () => fireEvent.click(playKey()));
        expect(retry()).toBeDefined();
        await act(async () => fireEvent.click(playKey()));
        expect(mockHideToast).toHaveBeenCalledWith(7); // a new attempt replaces the old message

        mockHideToast.mockClear();
        await act(async () => fireEvent.click(screen.getByRole("button", { name: "Device 2" })));
        await act(async () => fail(new Error("offline")));
        expect(mockShowToast.mock.calls.at(-1)).toEqual([expect.any(String), "error"]);
      });
    });

    describe("shuffle and repeat", () => {
      const settings = (shuffle: string | null, repeat: string | null) =>
        playing("STORED_MUSIC", {
          shuffle_setting: shuffle,
          repeat_setting: repeat,
          skip_enabled: true,
          skip_previous_enabled: true,
        });
      const answer = (shuffle: string, repeat: string) => ({
        message: "ok",
        device_id: "AABBCC123456",
        shuffle_setting: shuffle,
        repeat_setting: repeat,
      });

      it("shuffle button toggles and sends SHUFFLE_ON/OFF", async () => {
        mockNowPlayingState = settings("SHUFFLE_OFF", "REPEAT_OFF");
        vi.mocked(devicesApi.sendKey)
          .mockResolvedValueOnce(answer("SHUFFLE_ON", "REPEAT_OFF"))
          .mockResolvedValueOnce(answer("SHUFFLE_OFF", "REPEAT_OFF"));
        await renderDevices();
        const shuffle = screen.getByRole("button", { name: "Shuffle" });

        await act(async () => fireEvent.click(shuffle));
        expect(devicesApi.sendKey).toHaveBeenLastCalledWith("AABBCC123456", "SHUFFLE_ON");
        expect(shuffle).toHaveAttribute("aria-pressed", "true");

        await act(async () => fireEvent.click(shuffle));
        expect(devicesApi.sendKey).toHaveBeenLastCalledWith("AABBCC123456", "SHUFFLE_OFF");
        expect(shuffle).toHaveAttribute("aria-pressed", "false");
      });

      it("repeat cycles off all one", async () => {
        mockNowPlayingState = settings("SHUFFLE_OFF", "REPEAT_OFF");
        vi.mocked(devicesApi.sendKey)
          .mockResolvedValueOnce(answer("SHUFFLE_OFF", "REPEAT_ALL"))
          .mockResolvedValueOnce(answer("SHUFFLE_OFF", "REPEAT_ONE"))
          .mockResolvedValueOnce(answer("SHUFFLE_OFF", "REPEAT_OFF"));
        await renderDevices();

        for (const [from, wire] of [
          ["off", "REPEAT_ALL"],
          ["all", "REPEAT_ONE"],
          ["one", "REPEAT_OFF"],
        ]) {
          await act(async () =>
            fireEvent.click(screen.getByRole("button", { name: `Repeat: ${from}` }))
          );
          expect(devicesApi.sendKey).toHaveBeenLastCalledWith("AABBCC123456", wire);
        }
        expect(screen.getByRole("button", { name: "Repeat: off" })).toBeInTheDocument();
      });

      it("state follows the speaker answer", async () => {
        mockNowPlayingState = settings("SHUFFLE_OFF", "REPEAT_OFF");
        // The speaker refuses the change: its read-back wins over the requested value.
        vi.mocked(devicesApi.sendKey).mockResolvedValueOnce(answer("SHUFFLE_OFF", "REPEAT_OFF"));
        const { rerender } = render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );

        await act(async () => fireEvent.click(screen.getByRole("button", { name: "Shuffle" })));
        expect(screen.getByRole("button", { name: "Shuffle" })).toHaveAttribute(
          "aria-pressed",
          "false"
        );

        // A newer now_playing event replaces the key answer.
        mockNowPlayingState = settings("SHUFFLE_ON", "REPEAT_ONE");
        rerender(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
        expect(screen.getByRole("button", { name: "Shuffle" })).toHaveAttribute(
          "aria-pressed",
          "true"
        );
        expect(screen.getByRole("button", { name: "Repeat: one" })).toBeInTheDocument();
      });

      it("controls disabled without settings", async () => {
        mockNowPlayingState = settings(null, null);
        await renderDevices();
        expect(screen.getByRole("button", { name: "Next track" })).toBeEnabled();
        expect(screen.getByRole("button", { name: "Shuffle" })).toBeDisabled();
        expect(screen.getByRole("button", { name: /^Repeat/ })).toBeDisabled();
      });

      it("failed key keeps state", async () => {
        mockNowPlayingState = settings("SHUFFLE_ON", "REPEAT_ALL");
        vi.mocked(devicesApi.sendKey).mockRejectedValueOnce(new Error("offline"));
        await renderDevices();

        await act(async () => fireEvent.click(screen.getByRole("button", { name: "Repeat: all" })));
        expect(devicesApi.sendKey).toHaveBeenCalledWith("AABBCC123456", "REPEAT_ONE");
        expect(screen.getByRole("button", { name: "Repeat: all" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Shuffle" })).toHaveAttribute(
          "aria-pressed",
          "true"
        );
        expect(mockShowToast).toHaveBeenCalledWith(expect.any(String), "error", {
          action: { label: "Retry", onClick: expect.any(Function) },
        });
      });
    });

    it("locks source and keys in standby", async () => {
      mockNowPlayingState = { source: "STANDBY", state: "STOP_STATE" };
      await renderDevices();

      expect(screen.getByText("Device on standby. Switch it on to listen.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Play" })).toBeEnabled();
      for (const name of ["Previous track", "Next track", "Shuffle"]) {
        expect(screen.getByRole("button", { name })).toBeDisabled();
      }
      expect(screen.getByRole("button", { name: /Repeat/ })).toBeDisabled();
      expect(screen.getByRole("button", { name: "AUX" })).toHaveAttribute("aria-disabled", "true");
      // the volume is inert; the standby text is not and explains the locked keys (UA-061)
      expect(screen.getByTestId("volume-slider").closest("[inert]")).not.toBeNull();
      const hint = "Device on standby. Switch it on to listen.";
      expect(screen.getByText(hint).closest("[inert]")).toBeNull();
      for (const name of ["AUX", "Previous track", "Next track", "Shuffle"])
        expect(screen.getByRole("button", { name })).toHaveAccessibleDescription(hint);
      fireEvent.click(screen.getByRole("button", { name: "AUX" }));
      expect(devicesApi.selectSource).not.toHaveBeenCalled();
    });

    it("announces a preset as starting, and as playing only when the speaker plays it (UA-063)", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      const page = () => (
        <MemoryRouter>
          <Devices devices={mockDevices} />
        </MemoryRouter>
      );
      const { rerender } = render(page());
      const play = await screen.findByTestId("preset-1-play");
      await act(async () => {
        fireEvent.click(play);
      });
      expect(screen.getByText("Preset 1 is starting: SWR3")).toBeInTheDocument();
      expect(screen.queryByText("SWR3 is playing (preset 1)")).not.toBeInTheDocument();

      for (const state of ["BUFFERING_STATE", "PLAY_STATE"]) {
        mockNowPlayingState = playing("LOCAL_INTERNET_RADIO", { state, preset_number: 1 });
        rerender(page());
      }
      expect(await screen.findByText("SWR3 is playing (preset 1)")).toBeInTheDocument();
    });

    describe("a preset that did not start within 20 s", () => {
      const page = () => (
        <MemoryRouter>
          <Devices devices={mockDevices} />
        </MemoryRouter>
      );
      const row = () => screen.getByTestId("preset-1-play");
      /** Starts preset 1 while NDR 2 plays, does `next`, and lets the time run out. */
      const start = async (
        next: (rerender: (ui: ReactNode) => void) => void,
        before: Record<string, unknown> = playing("INTERNET_RADIO", { station_name: "NDR 2" })
      ) => {
        vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
        mockNowPlayingState = before;
        const { rerender } = render(page());
        await screen.findByTestId("preset-1-play");
        vi.useFakeTimers();
        await act(async () => void fireEvent.click(row()));
        await act(async () => next(rerender));
        await act(async () => void vi.advanceTimersByTime(20_000));
      };
      const reports = (state: Record<string, unknown>) => (rerender: (ui: ReactNode) => void) => {
        mockNowPlayingState = state;
        rerender(page());
      };
      afterEach(() => vi.useRealTimers());

      it("failed when the speaker still plays what it played before", async () => {
        await start(() => {});
        expect(row()).toHaveAttribute("data-state", "failed");
      });

      it("failed when the speaker never left standby", async () => {
        await start(() => {}, { source: "STANDBY", state: "STOP_STATE" });
        expect(row()).toHaveAttribute("data-state", "failed");
      });

      it("failed when the speaker plays nothing", async () => {
        await start(reports({ source: "INVALID_SOURCE", state: "STOP_STATE" }));
        expect(row()).toHaveAttribute("data-state", "failed");
      });

      it.each([
        ["another source", playing("AUX")],
        ["another station", playing("INTERNET_RADIO", { station_name: "Radio Eins" })],
        ["standby", { source: "STANDBY", state: "STOP_STATE" }],
      ])("is no failure when the speaker was switched to %s meanwhile", async (_name, state) => {
        await start(reports(state));
        expect(row()).toHaveAttribute("data-state", "idle");
      });

      it.each(["AUX", "Power on/off"])("is no failure after the user pressed %s", async (name) => {
        await start(() => void fireEvent.click(screen.getByRole("button", { name })));
        expect(row()).toHaveAttribute("data-state", "idle");
      });
    });

    it("the power key keeps the focus while its command runs (UA-009)", async () => {
      vi.spyOn(devicesApi, "power").mockReturnValue(new Promise(() => {}));
      await renderDevices();
      const key = screen.getByRole("button", { name: "Power on/off" });
      key.focus();
      fireEvent.click(key);
      expect(key).toHaveAttribute("aria-busy", "true");
      expect(key).toBeEnabled();
      expect(key).toHaveFocus();
      fireEvent.click(key);
      expect(devicesApi.power).toHaveBeenCalledTimes(1);
    });

    it("a failed deletion shows the error and no success message (UA-013, UA-070)", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      vi.mocked(presetsApi.clearPreset).mockRejectedValue(new Error("down"));
      await renderDevices();
      fireEvent.click(await screen.findByTestId("preset-1-change"));
      fireEvent.click(screen.getByTestId("search-delete-preset"));
      const dialog = screen.getByRole("alertdialog", { name: "Delete preset 1?" });
      expect(dialog).toHaveTextContent("“SWR3” is removed from button 1 of Living Room.");
      fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
      const box = await screen.findByTestId("error-message");
      expect(mockShowToast).not.toHaveBeenCalled();
      // closing it takes the button away: the focus stays with the presets
      fireEvent.click(within(box).getByRole("button", { name: "Close" }));
      expect(screen.queryByTestId("error-message")).toBeNull();
      expect(document.activeElement).toHaveAttribute("data-test", "dv-presets");
    });

    describe("while a restore works on the speaker, presets stay as they are (UA-039)", () => {
      const TEXT = /being restored right now\. Nothing was changed/;
      const refusal = new ApiError("raw", { status: 409, code: "restore_already_running" });
      beforeEach(() => {
        vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
        mockShowToast.mockClear();
      });
      const expectUnchanged = () => {
        expect(screen.getByTestId("preset-1-name")).toHaveTextContent("SWR3");
        expect(mockShowToast).not.toHaveBeenCalled();
        expect(screen.queryByText("raw")).toBeNull();
      };

      it("deleting", async () => {
        vi.mocked(presetsApi.clearPreset).mockRejectedValue(refusal);
        await renderDevices();
        fireEvent.click(await screen.findByTestId("preset-1-change"));
        fireEvent.click(screen.getByTestId("search-delete-preset"));
        fireEvent.click(screen.getByTestId("confirm-dialog-confirm"));
        expect(await screen.findByTestId("error-message")).toHaveTextContent(TEXT);
        expectUnchanged();
      });

      it("saving a station: the dialog stays open", async () => {
        vi.mocked(presetsApi.setPreset).mockRejectedValue(refusal);
        await renderDevices();
        fireEvent.click(await screen.findByTestId("preset-1-change"));
        await act(async () => {
          fireEvent.click(screen.getByTestId("select-station"));
        });
        expect(screen.getByTestId("radio-search-modal")).toBeInTheDocument();
        expect(screen.getByTestId("search-save-error")).toHaveTextContent("raw"); // handed over
        expect(mockShowToast).not.toHaveBeenCalled();
        fireEvent.click(screen.getByTestId("search-close"));
        expectUnchanged();
      });

      it("saving a media library entry", async () => {
        vi.mocked(dlnaApi.saveDlnaPreset).mockRejectedValue(refusal);
        await renderDevices();
        fireEvent.click(await screen.findByTestId("preset-1-change"));
        fireEvent.click(screen.getByTestId("dlna-save"));
        expect(await screen.findByTestId("error-message")).toHaveTextContent(TEXT);
        expectUnchanged();
      });

      it("loading from the speaker: the reason stands under the button, Retry works", async () => {
        vi.mocked(presetsApi.syncPresetsFromDevice).mockRejectedValue(refusal);
        await renderDevices();
        await screen.findByTestId("preset-1-play");
        fireEvent.click(screen.getByRole("button", { name: "Load presets from speaker" }));
        fireEvent.click(screen.getByRole("button", { name: "Replace" }));
        const result = await screen.findByTestId("sync-result");
        expect(result).toHaveTextContent(TEXT);
        expect(result).not.toHaveTextContent(/did not answer/);
        expect(screen.queryByTestId("error-message")).toBeNull();
        expectUnchanged();
        expect(presetsApi.syncPresetsFromDevice).toHaveBeenCalledTimes(1);
        expect(within(result).getByRole("button", { name: "Retry" })).toBeEnabled();
      });
    });

    it("asks before loading presets from the speaker replaces stored ones (UA-069)", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      await renderDevices();
      await screen.findByTestId("preset-1-play");
      fireEvent.click(screen.getByRole("button", { name: "Load presets from speaker" }));
      const dialog = screen.getByRole("alertdialog", { name: "Load the buttons of Living Room?" });
      expect(presetsApi.syncPresetsFromDevice).not.toHaveBeenCalled();
      fireEvent.click(within(dialog).getByRole("button", { name: "Replace" }));
      await waitFor(() => expect(presetsApi.syncPresetsFromDevice).toHaveBeenCalledTimes(1));
    });

    it("presets that could not be read show Retry instead of empty slots (UA-014, UA-066)", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockRejectedValueOnce(new Error("down"));
      await renderDevices();
      expect(await screen.findByTestId("error-message")).toBeInTheDocument();
      expect(screen.queryByTestId("preset-1-assign")).not.toBeInTheDocument();
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      fireEvent.click(within(screen.getByTestId("error-message")).getByRole("button"));
      expect(await screen.findByTestId("preset-1-play")).toBeInTheDocument();
      expect(screen.queryByTestId("error-message")).not.toBeInTheDocument();
      expect(document.activeElement).toHaveAttribute("data-test", "dv-presets");
    });

    it("keeps both timer pills usable in standby", async () => {
      mockNowPlayingState = { source: "STANDBY", state: "STOP_STATE" };
      await renderDevices();

      expect(screen.getByTestId("timer-pills")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Sleep timer" })).toBeEnabled();
      expect(screen.getByRole("button", { name: "Wake timer" })).toBeEnabled();
    });

    it("Play in standby starts the most recent item", async () => {
      vi.mocked(devicesApi.playRecent).mockResolvedValueOnce({
        device_id: "AABBCC123456",
        source: "TUNEIN",
        location: "/v1/playback/station/s1",
        name: "Radio Eins",
      });
      mockNowPlayingState = { source: "STANDBY", state: "STOP_STATE" };
      await renderDevices();

      await act(async () => {
        fireEvent.click(playKey());
      });
      expect(devicesApi.playRecent).toHaveBeenCalledWith("AABBCC123456");
      expect(devicesApi.togglePlayPause).not.toHaveBeenCalled();
      expect(mockRefreshNowPlaying).toHaveBeenCalled();
    });

    it("Play in standby without a recent item falls back to the last preset", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      window.localStorage.setItem("oct.lastPreset.AABBCC123456", "2");
      mockNowPlayingState = { source: "STANDBY", state: "STOP_STATE" };
      await renderDevices();
      await waitFor(() => expect(screen.getByTestId("preset-2-name")).toBeInTheDocument());

      await act(async () => {
        fireEvent.click(playKey());
      });
      expect(devicesApi.playPreset).toHaveBeenCalledWith("AABBCC123456", 2);
    });

    it("a preset row in standby starts that preset", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      mockNowPlayingState = { source: "STANDBY", state: "STOP_STATE" };
      await renderDevices();
      await waitFor(() => expect(screen.getByTestId("preset-2-name")).toBeInTheDocument());

      await act(async () => {
        fireEvent.click(screen.getByTestId("preset-2-play"));
      });
      expect(devicesApi.playPreset).toHaveBeenCalledWith("AABBCC123456", 2);
    });

    it("keeps the presets editable in standby (assigning a station only touches the database)", async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue(presetRows);
      mockNowPlayingState = { source: "STANDBY", state: "STOP_STATE" };
      await renderDevices();
      await waitFor(() => expect(screen.getByTestId("preset-1-change")).toBeInTheDocument());

      expect(screen.getByTestId("preset-1-change").closest("[inert]")).toBeNull();
      await act(async () => {
        fireEvent.click(screen.getByTestId("preset-3-assign"));
      });
      expect(screen.getByTestId("radio-search-modal")).toBeInTheDocument();
    });

    it("a zone member cannot change the source and says why", async () => {
      mockZones = [
        {
          master_id: "MASTER",
          members: [
            { device_id: "MASTER", role: "master", name: "Wohnzimmer" },
            { device_id: "AABBCC123456", role: "slave" },
          ],
        },
      ];
      mockNowPlayingState = playing("INTERNET_RADIO", { station_name: "SWR3" });
      await renderDevices();

      const aux = screen.getByRole("button", { name: "AUX" });
      expect(aux).toHaveAttribute("aria-disabled", "true");
      expect(aux).toHaveAttribute("aria-describedby", "dv-slave-hint");
      expect(document.getElementById("dv-slave-hint")).toHaveTextContent(
        "The source is set by master Wohnzimmer."
      );
      expect(screen.getByRole("button", { name: "Pause" })).toBeDisabled();
    });

    describe("stereo pair shown as one device", () => {
      const left = {
        ...mockDevices[1]!,
        name: "Office left",
        ip: "10.0.0.5",
        stereo_role: "LEFT" as const,
        stereo_master: true,
        stereo_pair_id: 7,
        stereo_pair_name: "Office Stereo",
        stereo_partner_name: "Office right",
        stereo_master_name: "Office left",
      };
      const right = {
        ...mockDevices[1]!,
        device_id: "RIGHT00000001",
        name: "Office right",
        ip: "10.0.0.6",
        stereo_role: "RIGHT" as const,
        stereo_master: false,
        stereo_pair_id: 7,
        stereo_pair_name: "Office Stereo",
        stereo_partner_name: "Office left",
        stereo_master_name: "Office left",
      };

      const q = (id: string) => document.querySelector(`[data-test="${id}"]`);

      const renderPair = async () => {
        mockNowPlayingState = playing("INTERNET_RADIO", { station_name: "SWR3" });
        await act(async () => {
          render(
            <MemoryRouter>
              <Devices devices={[left, right]} />
            </MemoryRouter>
          );
        });
      };

      it("shows the pair name, the doubled model, the master ip and the pair badge", async () => {
        await renderPair();

        expect(q("device-name")).toHaveTextContent("Office Stereo");
        expect(q("device-model")).toHaveTextContent("2× SoundTouch 10");
        expect(q("device-ip")).toHaveTextContent("10.0.0.5");
        expect(q("device-stereo")).toHaveTextContent("L/R stereo");
      });

      it("lists both speakers instead of a partner line", async () => {
        await renderPair();

        expect(q("device-stereo-members")).toHaveTextContent(
          "Left: Office left · Right: Office right"
        );
        expect(screen.queryByText(/Partner:/)).toBeNull();
      });

      it("does not offer the right speaker as a device of its own", async () => {
        await renderPair();

        expect(document.querySelectorAll('[data-test="device-card"]')).toHaveLength(1);
        expect(q("device-name")).not.toHaveTextContent("Office right");
      });

      it("keeps every control usable, including AUX and the transport keys", async () => {
        await renderPair();

        expect(screen.getByRole("button", { name: "AUX" })).not.toHaveAttribute(
          "aria-disabled",
          "true"
        );
        expect(screen.getByRole("button", { name: "Pause" })).toBeEnabled();
        expect(document.getElementById("dv-slave-hint")).toBeNull();
      });

      it("offers Dissolve instead of Remove device and dissolves the pair", async () => {
        await renderPair();

        expect(screen.queryByRole("button", { name: /Remove device/ })).toBeNull();
        fireEvent.click(q("device-remove")!);
        fireEvent.click(
          within(screen.getByRole("alertdialog")).getByRole("button", { name: "Dissolve" })
        );

        await waitFor(() => expect(dissolveStereoPair).toHaveBeenCalledWith(7));
        expect(deleteDeviceById).not.toHaveBeenCalled();
      });

      it("does not announce that presets are lost when the pair is dissolved", async () => {
        await renderPair();

        fireEvent.click(q("device-remove")!);

        expect(screen.getByRole("alertdialog")).not.toHaveTextContent(/preset/i);
      });
    });

    it("drops the result of a switch that finishes after the user moved to another device", async () => {
      mockNowPlayingState = playing("INTERNET_RADIO", { station_name: "SWR3" });
      let fail: (err: Error) => void = () => {};
      vi.mocked(devicesApi.selectSource).mockImplementationOnce(
        () =>
          new Promise<void>((_, reject) => {
            fail = reject;
          })
      );
      await renderDevices();

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "AUX" }));
      });
      await act(async () => {
        fireEvent.click(screen.getByText("Device 2"));
      });
      await act(async () => {
        fail(new Error("late failure"));
      });

      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("shows no player, presets or volume for an offline device", async () => {
      markDeviceOffline("AABBCC123456");
      await renderDevices();

      expect(screen.queryByTestId("now-playing")).not.toBeInTheDocument();
      expect(screen.queryByTestId("preset-list")).not.toBeInTheDocument();
      expect(screen.queryByTestId("volume-slider")).not.toBeInTheDocument();
    });

    it("keeps both timer pills usable for an offline device", async () => {
      markDeviceOffline("AABBCC123456");
      await renderDevices();

      expect(screen.getByTestId("timer-pills")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Sleep timer" })).toBeEnabled();
      expect(screen.getByRole("button", { name: "Wake timer" })).toBeEnabled();
    });
  });

  describe("DLNA presets", () => {
    beforeEach(() => {
      clearDeviceDataCache();
      _resetOfflineStore();
    });
    const dlnaPreset = (n: number, url: string) => ({
      id: n,
      device_id: "AABBCC123456",
      preset_number: n,
      station_uuid: `u${n}`,
      station_name: "Same Name",
      station_url: url,
      source: "STORED_MUSIC",
      dlna: true,
      created_at: "2024-01-01T00:00:00Z",
      updated_at: "2024-01-01T00:00:00Z",
    });
    const renderWith = async (url2: string, np: Record<string, unknown> = {}) => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue([
        dlnaPreset(1, "http://srv/a"),
        dlnaPreset(2, url2),
      ]);
      mockNowPlayingState = {
        source: "STORED_MUSIC",
        state: "PLAY_STATE",
        station_name: "Same Name",
        dlna: true,
        preset_number: 2,
        ...np,
      };
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });
      await waitFor(() => expect(screen.getByTestId("preset-2-name")).toBeInTheDocument());
    };

    it("only the matching slot is playing", async () => {
      await renderWith("http://srv/b");
      expect(screen.getByTestId("preset-2-play")).toHaveAttribute("data-state", "playing");
      expect(screen.getByTestId("preset-1-play")).toHaveAttribute("data-state", "idle");
    });

    it("a track the speaker cannot skip disables skip", async () => {
      await renderWith("http://srv/b TRACK", { skip_enabled: false, skip_previous_enabled: false });
      expect(screen.getByRole("button", { name: "Next track" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Previous track" })).toBeDisabled();
    });

    it("a folder the speaker can skip keeps skip enabled", async () => {
      await renderWith("http://srv/b", { skip_enabled: true, skip_previous_enabled: true });
      expect(screen.getByRole("button", { name: "Next track" })).toBeEnabled();
      expect(screen.getByRole("button", { name: "Previous track" })).toBeEnabled();
    });
  });

  describe("DLNA save outside the dialog", () => {
    const radioRow = {
      id: 1,
      device_id: "AABBCC123456",
      preset_number: 1,
      station_uuid: "u1",
      station_name: "SWR3",
      station_url: "http://a",
      created_at: "2024-01-01T00:00:00Z",
      updated_at: "2024-01-01T00:00:00Z",
    };
    const savedAlbum = {
      ...radioRow,
      station_uuid: "f1",
      station_name: "Album",
      station_url: "f1",
      station_homepage: null,
      station_favicon: null,
      source: "STORED_MUSIC",
      source_account: "s1/0",
      source_tab: "dlna" as const,
      dlna: true,
    };
    const startSave = async () => {
      vi.mocked(presetsApi.getDevicePresets).mockResolvedValue([radioRow]);
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });
      await waitFor(() => expect(screen.getByTestId("preset-1-name")).toHaveTextContent("SWR3"));
      fireEvent.click(screen.getByTestId("preset-1-change"));
      fireEvent.click(screen.getByTestId("dlna-save"));
    };

    it("closes the dialog at once, shows the saving row and then the new preset", async () => {
      let resolve: (v: typeof savedAlbum) => void = () => {};
      vi.mocked(dlnaApi.saveDlnaPreset).mockReturnValue(new Promise((r) => (resolve = r)));
      await startSave();

      expect(screen.queryByTestId("radio-search-modal")).not.toBeInTheDocument();
      expect(screen.getByTestId("preset-1-play")).toHaveAttribute("data-state", "saving");
      expect(dlnaApi.saveDlnaPreset).toHaveBeenCalledWith(
        expect.objectContaining({ preset_number: 1, object_id: "f1" })
      );

      await act(async () => resolve(savedAlbum));
      expect(screen.getByTestId("preset-1-name")).toHaveTextContent("Album");
      expect(screen.getByTestId("preset-1-play")).toHaveAttribute("data-state", "idle");
      expect(mockShowToast).toHaveBeenCalledWith("Preset 1 saved.", "success");
      expect(screen.queryByTestId("error-message")).not.toBeInTheDocument();
    });

    it("a failed save restores the row and shows the error in the preset error box", async () => {
      let reject: (e: unknown) => void = () => {};
      vi.mocked(dlnaApi.saveDlnaPreset).mockReturnValue(new Promise((_r, j) => (reject = j)));
      await startSave();
      expect(screen.getByTestId("preset-1-play")).toHaveAttribute("data-state", "saving");

      await act(async () =>
        reject(new ApiError("unreachable", { status: 503, code: "device_unreachable" }))
      );
      expect(screen.getByTestId("preset-1-name")).toHaveTextContent("SWR3");
      expect(screen.getByTestId("preset-1-play")).toHaveAttribute("data-state", "idle");
      expect(screen.getByTestId("error-message")).toHaveTextContent(
        i18next.t("errors.api.device_unreachable")
      );
      expect(mockShowToast).not.toHaveBeenCalledWith(expect.anything(), "success");
    });
  });

  describe("source error alert", () => {
    const renderDevices = async () => {
      await act(async () => {
        render(
          <MemoryRouter>
            <Devices devices={mockDevices} />
          </MemoryRouter>
        );
      });
    };

    it("shows no alert without an event", async () => {
      await renderDevices();
      expect(screen.queryByTestId("source-error")).not.toBeInTheDocument();
    });

    it("shows the alert for the error and dismisses it", async () => {
      mockSourceError = { code: 1608 };
      await renderDevices();
      const alert = screen.getByTestId("source-error");
      expect(alert).toHaveAttribute("role", "alert");
      fireEvent.click(within(alert).getByRole("button"));
      expect(mockDismissSourceError).toHaveBeenCalledTimes(1);
    });

    const sources = ["STORED_MUSIC", "INTERNET_RADIO", "LOCAL_INTERNET_RADIO", "TUNEIN"];
    const decoderCases: [string, number][] = [...sources, "BLUETOOTH", "AUX", "STANDBY"].flatMap(
      (source) => [1652, 3102].map((code): [string, number] => [source, code])
    );
    it.each(decoderCases)(
      "shows the bad-format alert in source %s for decoder error %i",
      async (source, code) => {
        mockNowPlayingState = { source, state: "STOP_STATE" };
        mockSourceError = { code };
        await renderDevices();
        const alert = screen.getByTestId("source-error");
        expect(alert).toHaveTextContent(i18next.t("devices.sourceError.badFormat.title"));
        expect(alert).toHaveClass("wz-status--error");
      }
    );
  });

  describe("Saving a media library recent", () => {
    const libraryRecent = {
      id: 7,
      name: "Song 7",
      source: "STORED_MUSIC",
      image_url: null,
      played_at: "2026-12-01T18:30:00Z",
      playable: true,
      stream_url: null,
      tunein_id: null,
    };
    const saved = {
      id: 1,
      device_id: "AABBCC123456",
      preset_number: 3,
      station_uuid: "STORED_MUSIC_3",
      station_name: "Song 7",
      station_url: "42 TRACK",
      source: "STORED_MUSIC",
      dlna: true,
      created_at: "2024-01-01T00:00:00Z",
      updated_at: "2024-01-01T00:00:00Z",
    };

    beforeEach(() => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({ ok: true, status: 200, json: async () => [libraryRecent] }))
      );
    });
    afterEach(() => vi.unstubAllGlobals());

    const saveIntoSlot3 = async () => {
      await renderAndWaitForLoad();
      fireEvent.click(
        await screen.findByRole("button", {
          name: i18next.t("browse.saveLabel", { title: "Song 7" }),
        })
      );
      const sheet = screen.getByRole("dialog", { name: i18next.t("browse.pickSlot") });
      fireEvent.click(
        within(sheet).getByRole("button", {
          name: new RegExp(`^${i18next.t("player.dlna.preset", { number: 3 })},`),
        })
      );
      await waitFor(() => expect(dlnaApi.saveDlnaFromRecent).toHaveBeenCalled());
    };

    it("saves a media library recent through the new route", async () => {
      vi.mocked(dlnaApi.saveDlnaFromRecent).mockResolvedValue(saved as never);
      await saveIntoSlot3();
      await waitFor(() =>
        expect(dlnaApi.saveDlnaFromRecent).toHaveBeenCalledWith({
          device_id: "AABBCC123456",
          preset_number: 3,
          recent_id: 7,
          confirm: false,
        })
      );
      expect(presetsApi.setPreset).not.toHaveBeenCalled();
    });

    it("asks before saving a folder whose first entry is not audio", async () => {
      vi.mocked(dlnaApi.saveDlnaFromRecent)
        .mockRejectedValueOnce(
          new ApiError("no audio", { status: 409, code: "dlna_folder_no_audio_first" })
        )
        .mockResolvedValueOnce(saved as never);
      await saveIntoSlot3();
      expect(await screen.findByText(i18next.t("dlna.save.noAudioFirst"))).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: i18next.t("dlna.save.saveAnyway") }));
      await waitFor(() =>
        expect(dlnaApi.saveDlnaFromRecent).toHaveBeenLastCalledWith(
          expect.objectContaining({ recent_id: 7, confirm: true })
        )
      );
      expect(dlnaApi.saveDlnaFromRecent).toHaveBeenCalledTimes(2);
    });

    it("saves nothing when the folder question is declined", async () => {
      vi.mocked(dlnaApi.saveDlnaFromRecent).mockRejectedValueOnce(
        new ApiError("no audio", { status: 409, code: "dlna_folder_no_audio_first" })
      );
      await saveIntoSlot3();
      fireEvent.click(
        await screen.findByRole("button", { name: i18next.t("dlna.save.chooseAnother") })
      );
      await waitFor(() =>
        expect(screen.queryByText(i18next.t("dlna.save.noAudioFirst"))).toBeNull()
      );
      expect(dlnaApi.saveDlnaFromRecent).toHaveBeenCalledTimes(1);
    });

    it("shows a save failure of a media library recent in the preset error box", async () => {
      vi.mocked(dlnaApi.saveDlnaFromRecent).mockRejectedValue(
        new ApiError("gone", { status: 404, code: "dlna_server_not_found" })
      );
      await saveIntoSlot3();
      expect(await screen.findByTestId("error-message")).toHaveTextContent(
        i18next.t("errors.api.dlna_server_not_found")
      );
    });
  });
});
