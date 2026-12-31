"""Tests for DeviceSyncService."""

import threading
from unittest.mock import AsyncMock, MagicMock

import pytest

from opencloudtouch.db import Device
from opencloudtouch.devices.events import DiscoveryEventType
from opencloudtouch.devices.mock_client import MockDeviceClient
from opencloudtouch.devices.models import SyncResult
from opencloudtouch.devices.services.sync_service import DeviceSyncService
from opencloudtouch.discovery import DiscoveredDevice

# Preserve the real implementation before the autouse fixture patches it.
original_fetch_capabilities = DeviceSyncService._fetch_device_capabilities
original_fetch_marge_uuid = DeviceSyncService._fetch_marge_account_uuid


@pytest.fixture
def mock_repository():
    """Create mock device repository."""
    repo = AsyncMock()
    repo.upsert = AsyncMock()
    return repo


@pytest.fixture
def discovered_devices():
    """Sample discovered devices."""
    return [
        DiscoveredDevice(ip="192.168.1.10", port=8090, model="SoundTouch 30"),
        DiscoveredDevice(ip="192.168.1.20", port=8090, model="SoundTouch 10"),
    ]


@pytest.fixture
def mock_device_info():
    """Sample device info from client."""
    info = MagicMock()
    info.device_id = "AABBCCDDEEFF"
    info.name = "Living Room"
    info.type = "SoundTouch 30"
    info.mac_address = "AA:BB:CC:DD:EE:FF"
    info.firmware_version = "28.0.6.46539"
    return info


@pytest.fixture(autouse=True)
def mock_device_metadata_queries(monkeypatch):
    """Keep sync unit tests isolated from real SoundTouch network calls."""

    async def mock_fetch_capabilities(device_ip, client):
        return {
            "features": {"bass_control": True},
            "settings": {
                "bass": {
                    "available": True,
                    "minimum": -9,
                    "maximum": 0,
                    "default": 0,
                }
            },
        }

    async def mock_fetch_marge_uuid(device_ip):
        return None

    monkeypatch.setattr(
        DeviceSyncService,
        "_fetch_device_capabilities",
        staticmethod(mock_fetch_capabilities),
    )
    monkeypatch.setattr(
        DeviceSyncService,
        "_fetch_marge_account_uuid",
        staticmethod(mock_fetch_marge_uuid),
    )


@pytest.mark.asyncio
async def test_mock_speakers_report_a_fixed_account(monkeypatch):
    """Mock speakers count as set up, so their DLNA servers can be set up."""
    from opencloudtouch.devices.services.sync_service import MOCK_MARGE_ACCOUNT_UUID

    monkeypatch.setenv("OCT_MOCK_MODE", "true")
    assert await original_fetch_marge_uuid("192.168.1.100") == MOCK_MARGE_ACCOUNT_UUID
    assert MOCK_MARGE_ACCOUNT_UUID


@pytest.mark.asyncio
async def test_mock_capabilities_preserve_existing_fields(monkeypatch):
    """Bass discovery must retain the complete UI capabilities structure."""
    monkeypatch.setenv("OCT_MOCK_MODE", "true")
    monkeypatch.setattr(
        DeviceSyncService,
        "_fetch_device_capabilities",
        staticmethod(original_fetch_capabilities),
    )
    client = MockDeviceClient("AABBCC112233")

    flags = await DeviceSyncService._fetch_device_capabilities("192.168.1.100", client)

    assert flags["device_id"] == "AABBCC112233"
    assert flags["device_type"] == "SoundTouch 20"
    assert flags["is_soundbar"] is False
    assert "features" in flags
    assert "sources" in flags
    assert "advanced" in flags
    assert "bluetooth" in flags["features"]
    assert "zone_support" in flags["features"]
    assert flags["features"]["bass_control"] is True
    assert flags["settings"]["bass"] == {
        "available": True,
        "minimum": -9,
        "maximum": 0,
        "default": 0,
    }


@pytest.mark.asyncio
async def test_mock_capabilities_return_none_on_bass_probe_failure(monkeypatch):
    """A failed bass probe must not discard other device capabilities."""
    monkeypatch.setenv("OCT_MOCK_MODE", "true")
    client = MockDeviceClient("AABBCC112233")

    async def failing_bass_probe():
        raise ConnectionError("Bass endpoint unavailable")

    monkeypatch.setattr(client, "get_bass_capabilities", failing_bass_probe)

    flags = await original_fetch_capabilities("192.168.1.100", client)

    # Partial capability dicts would overwrite previously persisted bass data.
    assert flags is None


@pytest.mark.asyncio
async def test_bass_probe_exception_logs_debug_without_traceback(monkeypatch, caplog):
    """Unsupported bass probes preserve stored capabilities without ERROR logs."""
    import logging

    monkeypatch.setenv("OCT_MOCK_MODE", "true")
    client = MockDeviceClient("AABBCC112233")

    async def unsupported_bass_probe():
        raise ValueError("Invalid /bassCapabilities response")

    monkeypatch.setattr(client, "get_bass_capabilities", unsupported_bass_probe)

    with caplog.at_level(logging.DEBUG):
        flags = await original_fetch_capabilities("192.168.1.100", client)

    assert flags is None
    records = [
        record
        for record in caplog.records
        if "bass capabilities" in record.getMessage().lower()
    ]
    assert len(records) == 1
    assert records[0].levelno == logging.DEBUG
    assert records[0].exc_info is None
    assert not any(record.levelno >= logging.ERROR for record in caplog.records)


class TestDeviceSyncService:
    """Test suite for DeviceSyncService."""

    def test_service_initialization(self, mock_repository):
        """Test service can be instantiated with required dependencies."""
        service = DeviceSyncService(
            repository=mock_repository,
            discovery_timeout=10,
            manual_ips=["192.168.1.30"],
            discovery_enabled=True,
        )

        assert service.repository is mock_repository
        assert service.discovery_timeout == 10
        assert service.manual_ips == ["192.168.1.30"]
        assert service.discovery_enabled is True

    def test_service_defaults(self, mock_repository):
        """Test service uses defaults when optional params omitted."""
        service = DeviceSyncService(repository=mock_repository)

        assert service.discovery_timeout == 10
        assert service.manual_ips == []
        assert service.discovery_enabled is True

    @pytest.mark.asyncio
    async def test_sync_no_devices_discovered(self, mock_repository, monkeypatch):
        """Test sync when no devices are discovered."""

        # Mock discovery to return empty list
        async def mock_discover_ssdp(self):
            return []

        async def mock_discover_manual(self):
            return []

        monkeypatch.setattr(DeviceSyncService, "_discover_via_ssdp", mock_discover_ssdp)
        monkeypatch.setattr(
            DeviceSyncService, "_discover_via_manual_ips", mock_discover_manual
        )

        service = DeviceSyncService(repository=mock_repository)
        result = await service.sync()

        assert isinstance(result, SyncResult)
        assert result.discovered == 0
        assert result.synced == 0
        assert result.failed == 0

    @pytest.mark.asyncio
    async def test_sync_success(
        self, mock_repository, discovered_devices, mock_device_info, monkeypatch
    ):
        """Test successful device synchronization."""

        # Mock discovery
        async def mock_discover_ssdp(self):
            return discovered_devices

        # Mock device client
        mock_client = AsyncMock()
        mock_client.get_info = AsyncMock(return_value=mock_device_info)

        def mock_get_client(base_url):
            return mock_client

        monkeypatch.setattr(DeviceSyncService, "_discover_via_ssdp", mock_discover_ssdp)
        monkeypatch.setattr(
            "opencloudtouch.devices.services.sync_service.get_device_client",
            mock_get_client,
        )

        service = DeviceSyncService(
            repository=mock_repository, manual_ips=[], discovery_enabled=True
        )
        result = await service.sync()

        assert result.discovered == 2
        assert result.synced == 2
        assert result.failed == 0
        assert mock_repository.upsert.call_count == 2

    @pytest.mark.asyncio
    async def test_sync_with_failures(
        self, mock_repository, discovered_devices, monkeypatch
    ):
        """Test sync handles device query failures gracefully."""

        # Mock discovery
        async def mock_discover_ssdp(self):
            return discovered_devices

        # Mock client - first succeeds, second fails
        call_count = 0

        def mock_get_client(base_url):
            nonlocal call_count
            call_count += 1

            mock_client = AsyncMock()
            if call_count == 1:
                info = MagicMock()
                info.device_id = "AABBCCDDEEFF"
                info.name = "Living Room"
                info.type = "SoundTouch 30"
                info.mac_address = "AA:BB:CC:DD:EE:FF"
                info.firmware_version = "28.0.6"
                mock_client.get_info = AsyncMock(return_value=info)
            else:
                mock_client.get_info = AsyncMock(
                    side_effect=Exception("Connection timeout")
                )

            return mock_client

        monkeypatch.setattr(DeviceSyncService, "_discover_via_ssdp", mock_discover_ssdp)
        monkeypatch.setattr(
            "opencloudtouch.devices.services.sync_service.get_device_client",
            mock_get_client,
        )

        service = DeviceSyncService(repository=mock_repository)
        result = await service.sync()

        assert result.discovered == 2
        assert result.synced == 1
        assert result.failed == 1

    @pytest.mark.asyncio
    async def test_sync_combines_ssdp_and_manual(self, mock_repository, monkeypatch):
        """Test sync combines SSDP and manual discovery."""
        ssdp_device = DiscoveredDevice(
            ip="192.168.1.10", port=8090, model="SoundTouch 30"
        )
        manual_device = DiscoveredDevice(
            ip="192.168.1.20", port=8090, model="SoundTouch 10"
        )

        async def mock_discover_ssdp(self):
            return [ssdp_device]

        async def mock_discover_manual(self):
            return [manual_device]

        mock_client = AsyncMock()
        mock_info = MagicMock()
        mock_info.device_id = "TEST123"
        mock_info.name = "Test Device"
        mock_info.type = "SoundTouch 30"
        mock_info.mac_address = "AA:BB:CC:DD:EE:FF"
        mock_info.firmware_version = "28.0.6"
        mock_client.get_info = AsyncMock(return_value=mock_info)

        monkeypatch.setattr(DeviceSyncService, "_discover_via_ssdp", mock_discover_ssdp)
        monkeypatch.setattr(
            DeviceSyncService, "_discover_via_manual_ips", mock_discover_manual
        )
        monkeypatch.setattr(
            "opencloudtouch.devices.services.sync_service.get_device_client",
            lambda url: mock_client,
        )

        service = DeviceSyncService(
            repository=mock_repository, manual_ips=["192.168.1.20"]
        )
        result = await service.sync()

        assert result.discovered == 2  # Both sources
        assert result.synced == 2
        assert result.failed == 0

    @pytest.mark.asyncio
    async def test_sync_ssdp_disabled(self, mock_repository, monkeypatch):
        """Test sync works with SSDP disabled."""
        manual_device = DiscoveredDevice(
            ip="192.168.1.20", port=8090, model="SoundTouch 10"
        )

        async def mock_discover_manual(self):
            return [manual_device]

        mock_client = AsyncMock()
        mock_info = MagicMock()
        mock_info.device_id = "TEST123"
        mock_info.name = "Test Device"
        mock_info.type = "SoundTouch 10"
        mock_info.mac_address = "AA:BB:CC:DD:EE:FF"
        mock_info.firmware_version = "28.0.6"
        mock_client.get_info = AsyncMock(return_value=mock_info)

        monkeypatch.setattr(
            DeviceSyncService, "_discover_via_manual_ips", mock_discover_manual
        )
        monkeypatch.setattr(
            "opencloudtouch.devices.services.sync_service.get_device_client",
            lambda url: mock_client,
        )

        service = DeviceSyncService(
            repository=mock_repository,
            manual_ips=["192.168.1.20"],
            discovery_enabled=False,  # SSDP disabled
        )
        result = await service.sync()

        assert result.discovered == 1  # Only manual
        assert result.synced == 1

    @pytest.mark.asyncio
    async def test_fetch_device_info_creates_device(
        self, mock_repository, mock_device_info, monkeypatch
    ):
        """Test _fetch_device_info creates Device from discovered device."""
        discovered = DiscoveredDevice(
            ip="192.168.1.10", port=8090, model="SoundTouch 30"
        )

        mock_client = AsyncMock()
        mock_client.get_info = AsyncMock(return_value=mock_device_info)

        monkeypatch.setattr(
            "opencloudtouch.devices.services.sync_service.get_device_client",
            lambda url: mock_client,
        )

        service = DeviceSyncService(repository=mock_repository)
        device = await service._fetch_device_info(discovered)

        assert isinstance(device, Device)
        assert device.device_id == "AABBCCDDEEFF"
        assert device.ip == "192.168.1.10"
        assert device.name == "Living Room"
        assert device.model == "SoundTouch 30"

    def test_sync_result_to_dict(self):
        """Test SyncResult converts to dict for API response."""
        result = SyncResult(discovered=5, synced=3, failed=2)
        result_dict = result.to_dict()

        assert result_dict == {
            "discovered": 5,
            "synced": 3,
            "failed": 2,
        }

    # ── sync_with_events ────────────────────────────────────────────────────

    @pytest.mark.asyncio
    async def test_sync_with_events_publishes_device_found(
        self, mock_repository, discovered_devices, mock_device_info, monkeypatch
    ):
        """sync_with_events() publishes device_found events for each discovery."""
        from unittest.mock import AsyncMock as _AM

        async def mock_discover_ssdp(self):
            return discovered_devices

        mock_client = _AM()
        mock_client.get_info = _AM(return_value=mock_device_info)
        monkeypatch.setattr(DeviceSyncService, "_discover_via_ssdp", mock_discover_ssdp)
        monkeypatch.setattr(
            "opencloudtouch.devices.services.sync_service.get_device_client",
            lambda url: mock_client,
        )

        mock_bus = _AM()
        mock_bus.publish = _AM()

        service = DeviceSyncService(repository=mock_repository)
        result = await service.sync_with_events(mock_bus)

        assert result.discovered == 2
        assert result.synced == 2
        assert result.failed == 0
        # device_found (×2) + device_synced (×2) = 4 publish calls
        assert mock_bus.publish.call_count == 4

    @pytest.mark.asyncio
    async def test_sync_with_events_publishes_device_failed(
        self, mock_repository, discovered_devices, monkeypatch
    ):
        """sync_with_events() publishes device_failed for devices that error."""
        from unittest.mock import AsyncMock as _AM

        async def mock_discover_ssdp(self):
            return discovered_devices

        mock_client = _AM()
        mock_client.get_info = _AM(side_effect=Exception("timeout"))
        monkeypatch.setattr(DeviceSyncService, "_discover_via_ssdp", mock_discover_ssdp)
        monkeypatch.setattr(
            "opencloudtouch.devices.services.sync_service.get_device_client",
            lambda url: mock_client,
        )

        mock_bus = _AM()
        mock_bus.publish = _AM()

        service = DeviceSyncService(repository=mock_repository)
        result = await service.sync_with_events(mock_bus)

        assert result.failed == 2
        assert result.synced == 0
        # device_found (×2) + device_failed (×2) = 4
        assert mock_bus.publish.call_count == 4

    @pytest.mark.asyncio
    async def test_a_speaker_that_accepts_no_connection_costs_only_itself(
        self, mock_repository, mock_device_info, monkeypatch
    ):
        """One dead speaker neither stops OCT nor keeps the others from being synced."""
        devices = [
            DiscoveredDevice(ip=f"192.168.1.{n}", port=8090) for n in range(1, 17)
        ]
        release = threading.Event()

        async def mock_discover_ssdp(self):
            return devices

        def open_client(url):
            if url == "http://192.168.1.1:8090":
                release.wait(5)  # like a connect attempt nobody answers
                raise ConnectionError("no answer")
            client = AsyncMock()
            client.get_info.return_value = mock_device_info
            return client

        module = "opencloudtouch.devices.services.sync_service"
        monkeypatch.setattr(DeviceSyncService, "_discover_via_ssdp", mock_discover_ssdp)
        monkeypatch.setattr(f"{module}.get_device_client", open_client)
        monkeypatch.setattr(f"{module}.SPEAKER_TIMEOUT_SECONDS", 0.5)
        bus = AsyncMock()

        try:
            result = await DeviceSyncService(
                repository=mock_repository
            ).sync_with_events(bus)
            assert not release.is_set()  # it did not wait for the dead speaker
        finally:
            release.set()

        assert (result.discovered, result.synced, result.failed) == (16, 15, 1)
        failed = bus.publish.await_args.args[0]
        assert failed.type == DiscoveryEventType.DEVICE_FAILED
        assert failed.data["ip"] == "192.168.1.1"
        assert failed.data["error"] == "no answer within 0.5 s: 192.168.1.1"

    @pytest.mark.asyncio
    async def test_sync_with_events_no_devices(self, mock_repository, monkeypatch):
        """sync_with_events() handles empty discovery list."""
        from unittest.mock import AsyncMock as _AM

        async def mock_discover_ssdp(self):
            return []

        monkeypatch.setattr(DeviceSyncService, "_discover_via_ssdp", mock_discover_ssdp)

        mock_bus = _AM()
        mock_bus.publish = _AM()

        service = DeviceSyncService(repository=mock_repository)
        result = await service.sync_with_events(mock_bus)

        assert result.discovered == 0
        assert result.synced == 0
        assert mock_bus.publish.call_count == 0

    # ── error paths in _discover_via_ssdp / _discover_via_manual_ips ───────

    @pytest.mark.asyncio
    async def test_discover_via_ssdp_returns_empty_on_exception(
        self, mock_repository, monkeypatch
    ):
        """_discover_via_ssdp() returns [] when discovery raises."""
        from unittest.mock import AsyncMock as _AM

        async def failing_discover(*args, **kwargs):
            raise RuntimeError("network error")

        mock_adapter = _AM()
        mock_adapter.discover = _AM(side_effect=RuntimeError("network error"))

        monkeypatch.setattr(
            "opencloudtouch.devices.services.sync_service.get_discovery_adapter",
            lambda timeout: mock_adapter,
        )

        service = DeviceSyncService(repository=mock_repository, discovery_enabled=True)
        result = await service._discover_via_ssdp()
        assert result == []

    @pytest.mark.asyncio
    async def test_discover_via_manual_ips_returns_empty_on_exception(
        self, mock_repository, monkeypatch
    ):
        """_discover_via_manual_ips() returns [] when discovery raises."""

        class FailingManual:
            def __init__(self, ips):
                pass

            async def discover(self):
                raise RuntimeError("cannot reach")

        monkeypatch.setattr(
            "opencloudtouch.devices.services.sync_service.ManualDiscovery",
            FailingManual,
        )

        service = DeviceSyncService(
            repository=mock_repository, manual_ips=["192.168.1.50"]
        )
        result = await service._discover_via_manual_ips()
        assert result == []


class TestDeviceSyncServiceDeduplication:
    """Regression tests for device deduplication in _discover_devices.

    Bug: When a device appears in both SSDP and manual-IP results, it would be
    synced twice — producing an incorrect SyncResult.discovered count and
    redundant API calls to the device.

    Fixed: _discover_devices() deduplicates by IP address before returning.
    """

    @pytest.mark.asyncio
    async def test_duplicate_ip_removed(self, mock_repository, monkeypatch):
        """Devices found by both SSDP and manual IPs are deduplicated by IP."""
        shared_ip = DiscoveredDevice(
            ip="192.168.1.100", port=8090, model="SoundTouch 30"
        )
        ssdp_only = DiscoveredDevice(
            ip="192.168.1.101", port=8090, model="SoundTouch 10"
        )

        async def mock_ssdp(self):
            return [shared_ip, ssdp_only]

        async def mock_manual(self):
            # Same IP as shared_ip — should be deduplicated
            return [
                DiscoveredDevice(ip="192.168.1.100", port=8090, model="SoundTouch 30")
            ]

        monkeypatch.setattr(DeviceSyncService, "_discover_via_ssdp", mock_ssdp)
        monkeypatch.setattr(DeviceSyncService, "_discover_via_manual_ips", mock_manual)

        service = DeviceSyncService(
            repository=mock_repository,
            manual_ips=["192.168.1.100"],
            discovery_enabled=True,
        )
        result = await service._discover_devices()

        assert len(result) == 2
        ips = [d.ip for d in result]
        assert "192.168.1.100" in ips
        assert "192.168.1.101" in ips

    @pytest.mark.asyncio
    async def test_no_duplicates_unchanged(self, mock_repository, monkeypatch):
        """When no duplicates exist, all devices are returned."""
        dev_a = DiscoveredDevice(ip="192.168.1.10", port=8090, model="SoundTouch 30")
        dev_b = DiscoveredDevice(ip="192.168.1.20", port=8090, model="SoundTouch 10")
        dev_c = DiscoveredDevice(ip="192.168.1.30", port=8090, model="SoundTouch 10")

        async def mock_ssdp(self):
            return [dev_a, dev_b]

        async def mock_manual(self):
            return [dev_c]

        monkeypatch.setattr(DeviceSyncService, "_discover_via_ssdp", mock_ssdp)
        monkeypatch.setattr(DeviceSyncService, "_discover_via_manual_ips", mock_manual)

        service = DeviceSyncService(
            repository=mock_repository,
            manual_ips=["192.168.1.30"],
            discovery_enabled=True,
        )
        result = await service._discover_devices()

        assert len(result) == 3

    @pytest.mark.asyncio
    async def test_sync_result_counts_unique_devices(
        self, mock_repository, monkeypatch
    ):
        """SyncResult.discovered reflects unique devices, not raw count."""
        shared_ip = DiscoveredDevice(
            ip="192.168.1.100", port=8090, model="SoundTouch 30"
        )

        async def mock_ssdp(self):
            return [shared_ip]

        async def mock_manual(self):
            # Same IP — after deduplication only 1 total device
            return [
                DiscoveredDevice(ip="192.168.1.100", port=8090, model="SoundTouch 30")
            ]

        mock_info = MagicMock()
        mock_info.device_id = "AABBCCDDEE00"
        mock_info.name = "Kitchen"
        mock_info.type = "SoundTouch 30"
        mock_info.mac_address = "AA:BB:CC:DD:EE:00"
        mock_info.firmware_version = "28.0.0"

        async def mock_fetch(self, discovered):
            return Device(
                device_id=mock_info.device_id,
                ip=discovered.ip,
                name=mock_info.name,
                model=mock_info.type,
                mac_address=mock_info.mac_address,
                firmware_version=mock_info.firmware_version,
            )

        monkeypatch.setattr(DeviceSyncService, "_discover_via_ssdp", mock_ssdp)
        monkeypatch.setattr(DeviceSyncService, "_discover_via_manual_ips", mock_manual)
        monkeypatch.setattr(DeviceSyncService, "_fetch_device_info", mock_fetch)

        service = DeviceSyncService(
            repository=mock_repository,
            manual_ips=["192.168.1.100"],
            discovery_enabled=True,
        )
        result = await service.sync()

        # discovered must reflect unique count (1), not raw count (2)
        assert result.discovered == 1
        assert result.synced == 1
        assert result.failed == 0


class TestFetchAndUpsertOne:
    """Tests for fetch_and_upsert_one."""

    @pytest.mark.asyncio
    async def test_fetch_and_upsert_one_success(self, mock_repository, monkeypatch):
        """Fetches device info and upserts to DB."""
        discovered = DiscoveredDevice(ip="192.168.1.50", port=8090)

        fetched_device = Device(
            device_id="AABB11223344",
            ip="192.168.1.50",
            name="Kitchen",
            model="SoundTouch 20",
            mac_address="AA:BB:11:22:33:44",
            firmware_version="28.0.3.46454",
        )

        async def mock_fetch(self, disc):
            return fetched_device

        monkeypatch.setattr(DeviceSyncService, "_fetch_device_info", mock_fetch)

        service = DeviceSyncService(repository=mock_repository)
        result = await service.fetch_and_upsert_one(discovered)

        assert result.device_id == "AABB11223344"
        assert result.name == "Kitchen"
        mock_repository.upsert.assert_called_once_with(fetched_device)

    @pytest.mark.asyncio
    async def test_fetch_and_upsert_one_propagates_error(
        self, mock_repository, monkeypatch
    ):
        """Propagates exceptions from _fetch_device_info."""
        discovered = DiscoveredDevice(ip="192.168.1.99", port=8090)

        async def mock_fetch(self, disc):
            raise Exception("Device offline")

        monkeypatch.setattr(DeviceSyncService, "_fetch_device_info", mock_fetch)

        service = DeviceSyncService(repository=mock_repository)

        with pytest.raises(Exception, match="Device offline"):
            await service.fetch_and_upsert_one(discovered)


@pytest.mark.asyncio
async def test_known_devices_are_reprobed_by_unicast(mock_repository):
    """GAP-27: a speaker OCT already knows is probed at its stored address even when
    multicast finds nothing and it is not in the manual list (Docker bridge, VLAN,
    host firewall). Hardware baseline 2026-12-07: SSDP found 0 on the test host and the
    known second speaker was skipped once it left the manual list."""
    mock_repository.get_all = AsyncMock(
        return_value=[MagicMock(ip="192.168.1.30"), MagicMock(ip="192.168.1.10")]
    )
    service = DeviceSyncService(
        repository=mock_repository,
        discovery_enabled=False,
        manual_ips=["192.168.1.10"],
    )

    found = await service._discover_devices()

    assert sorted(d.ip for d in found) == ["192.168.1.10", "192.168.1.30"]
