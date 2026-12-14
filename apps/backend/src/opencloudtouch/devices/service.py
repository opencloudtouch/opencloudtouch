"""Device service - Business logic layer for device operations.

Orchestrates device discovery, synchronization, and management.
Separates HTTP layer (routes) from business logic from data layer (repository).
"""

import asyncio
import logging
from contextlib import asynccontextmanager
from typing import Any, AsyncIterator, Callable, List, Optional

from opencloudtouch.core import error_codes
from opencloudtouch.core.exceptions import (
    DeviceCommandRejectedError,
    DeviceNotFoundError,
    DomainValidationError,
    raise_coded,
)
from opencloudtouch.core.logging import clip_for_log
from opencloudtouch.db import Device
from opencloudtouch.devices.services.wake_volume import (
    WAKE_KEYS,
    restore_volume,
    standby_volume,
)
from opencloudtouch.devices.adapter import get_device_client
from opencloudtouch.devices.capabilities import (
    get_capabilities_for_ip,
    get_feature_flags_for_ui,
    merge_bass_capabilities,
)
from opencloudtouch.devices.client import (
    PRESET_KEYS,
    TRANSPORT_KEYS,
    BassInfo,
    NowPlayingInfo,
    VolumeInfo,
)
from opencloudtouch.devices.events import DiscoveryEvent, DiscoveryEventType
from opencloudtouch.devices.interfaces import (
    IDeviceRepository,
    IDeviceSyncService,
    IDiscoveryAdapter,
)
from opencloudtouch.devices.models import KEY_MAPPING, KeyType, SyncResult
from opencloudtouch.discovery import SOUNDTOUCH_HTTP_PORT, DiscoveredDevice
from opencloudtouch.stereo_pairs.group_client import GroupClientError, get_group_client
from opencloudtouch.stereo_pairs.repository import StereoPairRepository

logger = logging.getLogger(__name__)

# Type for post-sync callback: async (device_id, ip) → None
OnDeviceSynced = Optional[Callable[[str, str], Any]]


class DeviceService:
    """Service for managing device operations.

    This service provides business logic for device operations,
    ensuring separation between HTTP layer (routes) and data layer (repository).

    Responsibilities:
    - Orchestrate device discovery
    - Orchestrate device synchronization (via IDeviceSyncService)
    - Manage device data access (via IDeviceRepository)
    - Handle device capability queries
    """

    # Backstop only: the search and every single speaker have their own time limit
    _SYNC_STREAM_TIMEOUT: int = 30

    def __init__(
        self,
        repository: IDeviceRepository,
        sync_service: IDeviceSyncService,
        discovery_adapter: IDiscoveryAdapter,
        stereo_pair_repo: StereoPairRepository | None = None,
    ):
        """Initialize device service.

        Args:
            repository: IDeviceRepository for data persistence
            sync_service: IDeviceSyncService for sync operations
            discovery_adapter: IDiscoveryAdapter for discovery
            stereo_pair_repo: finds the pair whose master gets the transport keys
        """
        self.repository = repository
        self.sync_service = sync_service
        self.discovery_adapter = discovery_adapter
        self._stereo_pair_repo = stereo_pair_repo
        self._on_device_synced: OnDeviceSynced = None

    def set_on_device_synced(self, callback) -> None:
        """Register callback invoked after each device sync: callback(device_id, ip)."""
        self._on_device_synced = callback

    async def discover_devices(self, timeout: int = 10) -> List[DiscoveredDevice]:
        """Discover devices on the network.

        Uses SSDP/UPnP discovery to find Bose SoundTouch devices.

        Args:
            timeout: Discovery timeout in seconds

        Returns:
            List of discovered devices

        Raises:
            Exception: If discovery fails
        """
        logger.info("Starting device discovery (timeout: %ss)", timeout)

        devices = await self.discovery_adapter.discover(timeout=timeout)

        logger.info("Discovery complete: %d device(s) found", len(devices))
        for d in devices:
            logger.debug("Discovered: ip=%s, name=%s", d.ip, getattr(d, "name", "?"))

        return devices

    async def sync_devices(self) -> SyncResult:
        """Synchronize devices to database.

        Discovers devices and queries each for detailed info, then persists to DB.

        Returns:
            SyncResult with discovery/sync statistics
        """
        logger.info("Starting device sync")

        result = await self.sync_service.sync()

        logger.info(
            f"Sync complete: {result.synced} synced, {result.failed} failed "
            f"(discovered: {result.discovered})"
        )

        # Notify WS manager of synced devices (IP change → reconnect)
        if self._on_device_synced:
            await self._notify_ws_for_synced_devices()

        return result

    async def sync_devices_with_events(self, event_bus) -> SyncResult:
        """Synchronize devices to database with event streaming.

        Same as sync_devices() but publishes events to event_bus for SSE streaming.

        Args:
            event_bus: DiscoveryEventBus for publishing events

        Returns:
            SyncResult with discovery/sync statistics
        """
        logger.info("Starting device sync with event streaming")

        # Publish started event
        await event_bus.publish(
            DiscoveryEvent(
                type=DiscoveryEventType.STARTED,
                data={"message": "Starting device discovery"},
            )
        )

        try:
            # Run sync with event callbacks
            # asyncio.timeout as backstop: SSDP runs in thread executor so
            # cancellation is handled at coroutine level
            async with asyncio.timeout(self._SYNC_STREAM_TIMEOUT):
                result = await self.sync_service.sync_with_events(event_bus)

            # Publish completed event
            await event_bus.publish(
                DiscoveryEvent(
                    type=DiscoveryEventType.COMPLETED,
                    data={
                        "discovered": result.discovered,
                        "synced": result.synced,
                        "failed": result.failed,
                    },
                )
            )

            logger.info(
                f"Sync complete: {result.synced} synced, {result.failed} failed "
                f"(discovered: {result.discovered})"
            )

            # Notify WS manager of synced devices (IP change → reconnect)
            if self._on_device_synced:
                await self._notify_ws_for_synced_devices()

            return result

        except asyncio.TimeoutError:
            error_msg = f"Device search took longer than {self._SYNC_STREAM_TIMEOUT}s"
            logger.error(error_msg)
            # Publish timeout error event
            await event_bus.publish(
                DiscoveryEvent(
                    type=DiscoveryEventType.ERROR,
                    data={"message": error_msg},
                )
            )
            # Return empty result instead of crashing
            return SyncResult(discovered=0, synced=0, failed=0)

        except Exception as e:
            logger.exception("Sync with events failed")
            # Publish error event
            await event_bus.publish(
                DiscoveryEvent(type=DiscoveryEventType.ERROR, data={"message": str(e)})
            )
            raise

    async def probe_single_device(self, ip: str) -> Device:
        """Probe a single device by IP, fetch its info, and upsert to DB.

        Args:
            ip: IP address of the device

        Returns:
            Device model with complete information

        Raises:
            Exception: If device is not reachable or sync fails
        """
        discovered = DiscoveredDevice(ip=ip, port=SOUNDTOUCH_HTTP_PORT)
        device = await self.sync_service.fetch_and_upsert_one(discovered)
        return device

    async def _notify_ws_for_synced_devices(self) -> None:
        """Call on_device_synced for all known devices (IP change → reconnect)."""
        try:
            devices = await self.repository.get_all()
            for device in devices:
                if device.ip and self._on_device_synced:
                    await self._on_device_synced(device.device_id, device.ip)
        except Exception:
            logger.exception("Failed to notify WS manager of synced devices")

    async def get_all_devices(self) -> List[Device]:
        """Get all devices from database.

        Returns:
            List of all devices
        """
        return await self.repository.get_all()

    async def get_device_by_id(self, device_id: str) -> Optional[Device]:
        """Get device by ID.

        Args:
            device_id: Device ID

        Returns:
            Device if found, None otherwise
        """
        return await self.repository.get_by_device_id(device_id)

    async def get_device_capabilities(self, device_id: str) -> dict:
        """Get persisted device capabilities for UI feature detection."""
        device = await self.repository.get_by_device_id(device_id)
        if not device:
            raise DeviceNotFoundError(device_id)

        if device.capabilities is not None:
            return device.capabilities

        # Backward-compatible fallback for devices stored before capability
        # persistence was introduced. Re-discovery will persist the result.
        logger.info(
            "No stored capabilities for %s; querying device",
            clip_for_log(device_id, 64),
        )
        detected = await get_capabilities_for_ip(device.ip)
        flags = get_feature_flags_for_ui(detected)

        client = None
        try:
            base_url = f"http://{device.ip}:{SOUNDTOUCH_HTTP_PORT}"  # NOSONAR — Bose devices only support HTTP
            client = await asyncio.to_thread(get_device_client, base_url)
            bass = await client.get_bass_capabilities()
        except Exception:
            logger.debug(
                "Could not fetch bass capabilities for %s",
                clip_for_log(device_id, 64),
                exc_info=True,
            )
        else:
            merge_bass_capabilities(flags, bass)
        finally:
            if client is not None:
                await client.close()

        return flags

    @asynccontextmanager
    async def _device_client(self, device_id: str) -> AsyncIterator:
        """Async context manager: look up device, create HTTP client, ensure close.

        Args:
            device_id: Device ID to look up

        Yields:
            Configured device HTTP client

        Raises:
            ValueError: If device not found in repository
        """
        device = await self.repository.get_by_device_id(device_id)
        if not device:
            raise DeviceNotFoundError(device_id)
        base_url = f"http://{device.ip}:{SOUNDTOUCH_HTTP_PORT}"  # NOSONAR — Bose devices only support HTTP
        client = await asyncio.to_thread(get_device_client, base_url)
        try:
            yield client
        finally:
            await client.close()

    async def get_device_bass(self, device_id: str) -> BassInfo:
        """Get current bass state from a device."""
        async with self._device_client(device_id) as client:
            return await client.get_bass()

    async def set_device_bass(self, device_id: str, level: int) -> None:
        """Validate against discovered capabilities and set bass on the device."""
        capabilities = await self.get_device_capabilities(device_id)
        bass = capabilities.get("settings", {}).get("bass")

        if not bass or not bass.get("available", False):
            raise ValueError("Bass control is not available on this device")

        minimum = bass.get("minimum")
        maximum = bass.get("maximum")
        if minimum is None or maximum is None:
            raise ValueError("Bass range is not available for this device")
        if level < minimum or level > maximum:
            raise ValueError(f"Bass level must be between {minimum} and {maximum}")

        async with self._device_client(device_id) as client:
            await client.set_bass(level)

    async def pair_master(self, device_id: str) -> str:
        """Current master of the speaker's stereo pair, else the speaker itself.

        The speakers move the master role by themselves, so it is read every time.
        """
        if self._stereo_pair_repo is None:
            return device_id
        pair = await self._stereo_pair_repo.get_by_device(device_id)
        device = await self.repository.get_by_device_id(device_id)
        if not pair or pair.status != "active" or not device:
            return device_id
        try:
            group = await get_group_client(device.ip).get_group()
        except GroupClientError as exc:
            logger.warning("[STEREO] Master unknown, key not rerouted: %s", exc)
            return device_id
        master_id = group.master_id if group else None
        if master_id not in (pair.left_device_id, pair.right_device_id):
            return device_id
        # a master OCT has no device row for cannot be addressed
        if not await self.repository.get_by_device_id(master_id):
            return device_id
        return master_id

    async def _key_target(self, device_id: str, key: str) -> str:
        """Device that gets the key: transport keys go to the current pair master."""
        if key not in TRANSPORT_KEYS:
            return device_id
        return await self.pair_master(device_id)

    async def start_pair_preset(self, device_id: str, key: str) -> bool:
        """Start a pair from standby with this speaker's preset; False: press the key.

        In standby the speaker passes only the slot number on, so a master that is the
        other speaker would play its own preset of that slot (hardware T61).
        """
        master_id = await self.pair_master(device_id)
        if master_id == device_id:
            return False
        async with self._device_client(device_id) as client:
            if (await client.get_now_playing()).source != "STANDBY":
                return False
            item = await client.get_preset_item(PRESET_KEYS[key])
        if item is None:
            return False
        async with (
            self._device_client(master_id) as client,
            self._device_client(device_id) as other,
        ):
            level = await standby_volume(client)
            try:
                await client.select_content_item(item)
            except DeviceCommandRejectedError:
                raise_coded(
                    502, error_codes.PLAY_FAILED, "The speaker could not play the item"
                )
            if level is not None:
                # The other speaker may wake later than the master's volume is set
                await asyncio.gather(
                    restore_volume(client, level), restore_volume(other, level)
                )
        logger.info("[STEREO] Preset started on the pair master %s", master_id)
        return True

    async def press_key(self, device_id: str, key: str, state: str = "both") -> None:
        """
        Simulate a key press on a device.

        Args:
            device_id: Device ID
            key: Key name (e.g., "PRESET_1", "PRESET_2", ...)
            state: Key state ("press", "release", or "both")

        Raises:
            ValueError: If device not found
            Exception: If key press fails
        """
        logger.info(  # NOSONAR
            "Pressing key %s on device %s (state: %s)", key, device_id, state
        )
        if key in PRESET_KEYS and await self.start_pair_preset(device_id, key):
            return
        target_id = await self._key_target(device_id, key)
        async with self._device_client(target_id) as client:
            # A preset key wakes a speaker in standby at the firmware's turn-on volume
            level = await standby_volume(client) if key in WAKE_KEYS else None
            await client.press_key(key, state)
            if level is not None:
                await restore_volume(client, level)
        logger.info(  # NOSONAR
            "Successfully pressed key %s on device %s", key, device_id
        )

    async def select_source(self, device_id: str, source: str) -> None:
        """Switch a device to an input source (BLUETOOTH, AUX, AIRPLAY)."""
        logger.info("Selecting source %s on device %s", source, device_id)  # NOSONAR
        async with self._device_client(device_id) as client:
            await client.select_source(source)

    async def delete_all_devices(self, allow_dangerous_operations: bool) -> None:
        """Delete all devices from database.

        **Testing/Development only.**

        Args:
            allow_dangerous_operations: Must be True to proceed

        Raises:
            PermissionError: If dangerous operations are disabled
        """
        if not allow_dangerous_operations:
            raise PermissionError(
                "Dangerous operations are disabled. "
                "Set OCT_ALLOW_DANGEROUS_OPERATIONS=true to enable (testing only)"
            )

        logger.warning("Deleting all devices from database")

        await self.repository.delete_all()

        logger.info("All devices deleted")

    async def delete_by_device_id(self, device_id: str) -> None:
        """Delete device by id from database.

        Args:
            device_id: Id of the device to delete
        """

        await self.repository.delete_by_device_id(device_id)

        logger.info(
            "Successfully deleted device with id %s", clip_for_log(device_id, 64)
        )

    async def send_key(
        self, device_id: str, key: KeyType | str, state: str = "both"
    ) -> NowPlayingInfo:
        """Send playback key and return now playing info.

        Args:
            device_id: Target device ID
            key: Supported key (KeyType or string value)
            state: press|release|both

        Raises:
            ValueError: If device missing, key invalid, or state invalid
        """

        try:
            key_enum = key if isinstance(key, KeyType) else KeyType(key)
        except Exception:
            raise DomainValidationError(
                f"Unsupported key: {key}", field="key"
            ) from None

        valid_states = {"press", "release", "both"}
        if state not in valid_states:
            raise DomainValidationError(
                f"Invalid state: {state}. Must be one of {sorted(valid_states)}",
                field="state",
            )

        mapped = KEY_MAPPING.get(key_enum)
        if mapped is None:
            raise DomainValidationError(f"Unsupported key: {key}", field="key")

        key_value = mapped.value if hasattr(mapped, "value") else str(mapped)

        target_id = await self._key_target(device_id, key_enum.value)
        async with self._device_client(target_id) as client:
            await client.press_key(key_value, state)
            now_playing = await client.get_now_playing()
        return now_playing

    async def get_now_playing(self, device_id: str) -> NowPlayingInfo:
        """Get now playing info for a device."""
        async with self._device_client(device_id) as client:
            return await client.get_now_playing()

    async def get_volume(self, device_id: str) -> VolumeInfo:
        """Get current volume state for a device."""
        async with self._device_client(device_id) as client:
            return await client.get_volume()

    async def set_volume(self, device_id: str, level: int) -> VolumeInfo:
        """Set volume level and return updated state."""
        if not 0 <= level <= 100:
            raise DomainValidationError(
                f"Volume must be 0-100, got {level}", field="level"
            )
        async with self._device_client(device_id) as client:
            await client.set_volume(level)
            return await client.get_volume()

    async def set_mute(self, device_id: str, muted: bool) -> VolumeInfo:
        """Set mute state and return updated volume state."""
        async with self._device_client(device_id) as client:
            await client.set_mute(muted)
            return await client.get_volume()

    async def reboot_device(self, device_id: str) -> None:
        """Send reboot command to device."""
        async with self._device_client(device_id) as client:
            await client.reboot()
