"""Tests for PresetService business logic.

Covers sync_presets_from_device (all source branches),
set_preset, get_preset, get_all_presets, clear_preset, clear_all_presets.
"""

import asyncio
import base64
import json
import socket
from unittest.mock import AsyncMock, MagicMock, patch
from xml.etree import ElementTree as ET

import httpx
import pytest

from opencloudtouch.core.config import get_config
from opencloudtouch.core.exceptions import DeviceConnectionError, DeviceNotFoundError
from opencloudtouch.presets.models import Preset
from opencloudtouch.presets.service import PresetService

# ---------------------------------------------------------------------------
# Helpers / XML builders
# ---------------------------------------------------------------------------


def _build_presets_xml(*presets: dict) -> bytes:
    """Build a <presets> XML document from a list of preset dicts.

    Each dict may contain: id, source, location, item_name
    """
    root = ET.Element("presets")
    for p in presets:
        preset_elem = ET.SubElement(root, "preset", id=str(p["id"]))
        ci = ET.SubElement(
            preset_elem,
            "ContentItem",
            source=p.get("source", "INTERNET_RADIO"),
            location=p.get("location", "http://stream.example.com/radio.mp3"),
        )
        item_name_elem = ET.SubElement(ci, "itemName")
        item_name_elem.text = p.get("item_name", "Test Station")
    return ET.tostring(root)


def _build_bmx_location(stream_url: str, name: str = "BMX Station") -> str:
    """Build a BMX adapter URL with base64-encoded JSON payload."""
    data = {"streamUrl": stream_url, "name": name}
    encoded = base64.b64encode(json.dumps(data).encode()).decode()
    return f"http://content.api.bose.io:7777/core02/svc-bmx-adapter-orion/prod/orion/station?data={encoded}"


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


@pytest.fixture
def mock_repo():
    repo = AsyncMock()
    repo.set_preset = AsyncMock(side_effect=lambda p: p)
    repo.get_preset = AsyncMock(return_value=None)
    repo.get_all_presets = AsyncMock(return_value=[])
    repo.clear_preset = AsyncMock(return_value=1)
    repo.clear_all_presets = AsyncMock(return_value=0)
    return repo


@pytest.fixture
def mock_device_repo():
    repo = AsyncMock()
    device = MagicMock()
    device.ip = "192.168.1.100"
    device.device_id = "dev-001"
    repo.get_by_device_id = AsyncMock(return_value=device)
    return repo


@pytest.fixture
def service(mock_repo, mock_device_repo, monkeypatch):
    # Clearing a slot also clears it on the speaker: the mock client keeps these tests
    # off the network, whatever the order or the environment of the run.
    monkeypatch.setenv("OCT_MOCK_MODE", "true")
    return PresetService(repository=mock_repo, device_repository=mock_device_repo)


@pytest.fixture
def real_mode(service, monkeypatch):
    """Sync reads the speaker only outside mock mode; runs after ``service``.

    The speaker's /info reports this OCT as its Marge server, so imports pass the gate.
    """
    monkeypatch.delenv("OCT_MOCK_MODE", raising=False)
    monkeypatch.setattr(
        service, "_fetch_marge_url", AsyncMock(return_value=_own_marge())
    )


def _own_marge() -> str:
    """The Marge URL of this OCT as the wizard writes it via the hosts redirect."""
    return f"http://content.api.bose.io:{get_config().port}"


@pytest.mark.asyncio
async def test_sync_presets_mock_mode_skips_speaker_read(service):
    """Mock mode: no speaker read, no DB change, 0 synced (like GET /presets)."""
    fetch = AsyncMock()
    with patch.object(service, "_fetch_device_presets", fetch):
        assert await service.sync_presets_from_device("dev-001") == 0

    fetch.assert_not_called()
    service.repository.set_preset.assert_not_called()
    service.repository.clear_preset.assert_not_called()


# ---------------------------------------------------------------------------
# sync_presets_from_device — device / HTTP errors
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_sync_presets_raises_if_device_not_found(
    service, real_mode, mock_device_repo
):
    """Device not in DB → DeviceNotFoundError raised."""
    mock_device_repo.get_by_device_id = AsyncMock(return_value=None)

    with pytest.raises(DeviceNotFoundError, match="not found"):
        await service.sync_presets_from_device("unknown-device")


@pytest.mark.asyncio
async def test_sync_presets_raises_on_http_error(service, real_mode):
    """Device HTTP request fails → DeviceConnectionError (HTTP 503 at the API)."""
    with patch("opencloudtouch.presets.service.httpx.AsyncClient") as mock_client_cls:
        instance = AsyncMock()
        instance.__aenter__ = AsyncMock(return_value=instance)
        instance.__aexit__ = AsyncMock(return_value=False)
        instance.get = AsyncMock(side_effect=httpx.ConnectError("Connection refused"))
        mock_client_cls.return_value = instance

        with pytest.raises(DeviceConnectionError):
            await service.sync_presets_from_device("dev-001")


# ---------------------------------------------------------------------------
# sync_presets_from_device — empty presets
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_sync_presets_empty_returns_zero(service, real_mode):
    """No <preset> elements → 0 synced."""
    empty_xml = ET.tostring(ET.Element("presets"))
    with patch.object(
        service, "_fetch_device_presets", AsyncMock(return_value=empty_xml)
    ):
        count = await service.sync_presets_from_device("dev-001")

    assert count == 0
    service.repository.set_preset.assert_not_called()


# ---------------------------------------------------------------------------
# sync_presets_from_device — INTERNET_RADIO source
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_sync_presets_internet_radio(service, real_mode):
    xml = _build_presets_xml(
        {
            "id": 1,
            "source": "INTERNET_RADIO",
            "location": "http://radio.example.com/stream.mp3",
            "item_name": "My Radio",
        }
    )
    with patch.object(service, "_fetch_device_presets", AsyncMock(return_value=xml)):
        count = await service.sync_presets_from_device("dev-001")

    assert count == 1
    saved: Preset = service.repository.set_preset.call_args[0][0]
    assert saved.source == "INTERNET_RADIO"
    assert saved.station_uuid == "internet_radio_1"
    assert saved.station_url == "http://radio.example.com/stream.mp3"
    assert saved.station_name == "My Radio"
    assert saved.device_id == "dev-001"
    assert saved.preset_number == 1


# ---------------------------------------------------------------------------
# sync_presets_from_device — TUNEIN source
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_sync_presets_tunein(service, real_mode):
    xml = _build_presets_xml(
        {
            "id": 3,
            "source": "TUNEIN",
            "location": "/v1/playback/station/s12345",
            "item_name": "TuneIn Station",
        }
    )
    with patch.object(service, "_fetch_device_presets", AsyncMock(return_value=xml)):
        count = await service.sync_presets_from_device("dev-001")

    assert count == 1
    saved: Preset = service.repository.set_preset.call_args[0][0]
    assert saved.source == "TUNEIN"
    assert saved.station_uuid == "tunein_/v1/playback/station/s12345"
    assert saved.station_url == "/v1/playback/station/s12345"
    assert saved.preset_number == 3


# ---------------------------------------------------------------------------
# sync_presets_from_device — LOCAL_INTERNET_RADIO — BMX URL
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_sync_presets_bmx_url_success(service, real_mode):
    """BMX URL with valid base64 JSON → decoded and saved as INTERNET_RADIO."""
    stream_url = "http://stream.example.com/live.mp3"
    location = _build_bmx_location(stream_url, "Bose Radio")
    xml = _build_presets_xml(
        {
            "id": 2,
            "source": "LOCAL_INTERNET_RADIO",
            "location": location,
            "item_name": "Renamed",
        }
    )
    with patch.object(service, "_fetch_device_presets", AsyncMock(return_value=xml)):
        count = await service.sync_presets_from_device("dev-001")

    assert count == 1
    saved: Preset = service.repository.set_preset.call_args[0][0]
    assert saved.source == "INTERNET_RADIO"
    assert saved.station_url == stream_url
    assert saved.station_name == "Renamed"  # the speaker's itemName wins
    assert saved.station_uuid.startswith("bmx_imported_2_")


@pytest.mark.asyncio
async def test_sync_presets_bmx_url_no_data_param(service, real_mode):
    """BMX URL without ?data= → preset skipped."""
    location = "http://content.api.bose.io:7777/core02/svc-bmx-adapter-orion/prod/orion/station"
    xml = _build_presets_xml(
        {"id": 1, "source": "LOCAL_INTERNET_RADIO", "location": location}
    )
    with patch.object(service, "_fetch_device_presets", AsyncMock(return_value=xml)):
        count = await service.sync_presets_from_device("dev-001")

    assert count == 0


@pytest.mark.asyncio
async def test_sync_presets_bmx_url_missing_stream_url(service, real_mode):
    """BMX URL JSON without streamUrl → preset skipped."""
    data = {"name": "Station Without URL"}
    encoded = base64.b64encode(json.dumps(data).encode()).decode()
    location = f"http://content.api.bose.io:7777/orion/station?data={encoded}"
    xml = _build_presets_xml(
        {"id": 1, "source": "LOCAL_INTERNET_RADIO", "location": location}
    )
    with patch.object(service, "_fetch_device_presets", AsyncMock(return_value=xml)):
        count = await service.sync_presets_from_device("dev-001")

    assert count == 0


@pytest.mark.asyncio
async def test_sync_presets_bmx_url_invalid_base64(service, real_mode):
    """BMX URL with corrupted base64 → preset skipped (no exception raised)."""
    location = (
        "http://content.api.bose.io:7777/orion/station?data=!!!not_valid_base64!!!"
    )
    xml = _build_presets_xml(
        {"id": 1, "source": "LOCAL_INTERNET_RADIO", "location": location}
    )
    with patch.object(service, "_fetch_device_presets", AsyncMock(return_value=xml)):
        count = await service.sync_presets_from_device("dev-001")

    assert count == 0


# ---------------------------------------------------------------------------
# sync_presets_from_device — LOCAL_INTERNET_RADIO — OCT URL
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_sync_presets_oct_url_success(service, real_mode):
    """OCT descriptor URL → UUID extracted from path."""
    location = "http://oct.local:7777/stations/preset/abc-uuid-123.mp3"
    xml = _build_presets_xml(
        {
            "id": 4,
            "source": "LOCAL_INTERNET_RADIO",
            "location": location,
            "item_name": "My OCT Station",
        }
    )
    with patch.object(service, "_fetch_device_presets", AsyncMock(return_value=xml)):
        count = await service.sync_presets_from_device("dev-001")

    assert count == 1
    saved: Preset = service.repository.set_preset.call_args[0][0]
    assert saved.source == "LOCAL_INTERNET_RADIO"
    assert saved.station_uuid == "abc-uuid-123"
    assert saved.station_url == location
    assert saved.preset_number == 4


@pytest.mark.asyncio
async def test_sync_presets_oct_url_invalid_location(service, real_mode):
    """OCT local preset with unrecognized URL format → preset skipped."""
    xml = _build_presets_xml(
        {
            "id": 1,
            "source": "LOCAL_INTERNET_RADIO",
            "location": "http://unknown.host/something",
        }
    )
    with patch.object(service, "_fetch_device_presets", AsyncMock(return_value=xml)):
        count = await service.sync_presets_from_device("dev-001")

    assert count == 0


# ---------------------------------------------------------------------------
# sync_presets_from_device — unknown source
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_sync_presets_unknown_source(service, real_mode):
    """Unknown source type → imported with synthetic UUID, original source kept."""
    xml = _build_presets_xml(
        {
            "id": 5,
            "source": "SPOTIFY",
            "location": "spotify:station:abc",
            "item_name": "Spotify Station",
        }
    )
    with patch.object(service, "_fetch_device_presets", AsyncMock(return_value=xml)):
        count = await service.sync_presets_from_device("dev-001")

    assert count == 1
    saved: Preset = service.repository.set_preset.call_args[0][0]
    assert saved.source == "SPOTIFY"
    assert saved.station_uuid == "SPOTIFY_5"


# ---------------------------------------------------------------------------
# sync_presets_from_device — preset validation (skipped cases)
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_sync_presets_skips_out_of_range_ids(service, real_mode):
    """Preset IDs 0 and 7 are out of range and must be skipped."""
    xml = _build_presets_xml(
        {"id": 0, "source": "INTERNET_RADIO", "location": "http://x.com/s.mp3"},
        {"id": 7, "source": "INTERNET_RADIO", "location": "http://x.com/s.mp3"},
    )
    with patch.object(service, "_fetch_device_presets", AsyncMock(return_value=xml)):
        count = await service.sync_presets_from_device("dev-001")

    assert count == 0


@pytest.mark.asyncio
async def test_sync_presets_skips_non_integer_ids(service, real_mode):
    """Non-integer preset id → skipped."""
    root = ET.Element("presets")
    elem = ET.SubElement(root, "preset", id="abc")
    ci = ET.SubElement(
        elem, "ContentItem", source="INTERNET_RADIO", location="http://x.com"
    )
    ET.SubElement(ci, "itemName").text = "X"

    with patch.object(
        service, "_fetch_device_presets", AsyncMock(return_value=ET.tostring(root))
    ):
        count = await service.sync_presets_from_device("dev-001")

    assert count == 0


@pytest.mark.asyncio
async def test_sync_presets_skips_missing_content_item(service, real_mode):
    """Preset element without <ContentItem> is skipped."""
    root = ET.Element("presets")
    ET.SubElement(root, "preset", id="1")  # no ContentItem

    with patch.object(
        service, "_fetch_device_presets", AsyncMock(return_value=ET.tostring(root))
    ):
        count = await service.sync_presets_from_device("dev-001")

    assert count == 0


@pytest.mark.asyncio
async def test_sync_presets_skips_missing_id_attribute(service, real_mode):
    """Preset element without id attribute is skipped."""
    root = ET.Element("presets")
    ET.SubElement(root, "preset")  # no id

    with patch.object(
        service, "_fetch_device_presets", AsyncMock(return_value=ET.tostring(root))
    ):
        count = await service.sync_presets_from_device("dev-001")

    assert count == 0


@pytest.mark.asyncio
async def test_sync_presets_multiple_presets(service, real_mode):
    """Multiple valid presets → all saved, correct count returned."""
    xml = _build_presets_xml(
        {
            "id": 1,
            "source": "INTERNET_RADIO",
            "location": "http://a.com/s.mp3",
            "item_name": "A",
        },
        {"id": 2, "source": "TUNEIN", "location": "/v1/station/s999", "item_name": "B"},
        {
            "id": 3,
            "source": "INTERNET_RADIO",
            "location": "http://c.com/s.mp3",
            "item_name": "C",
        },
    )
    with patch.object(service, "_fetch_device_presets", AsyncMock(return_value=xml)):
        count = await service.sync_presets_from_device("dev-001")

    assert count == 3
    assert service.repository.set_preset.call_count == 3


# ---------------------------------------------------------------------------
# _fetch_device_presets
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_fetch_device_presets_returns_content(service, real_mode):
    """_fetch_device_presets returns response bytes on success."""
    expected = b"<presets/>"
    mock_response = MagicMock()
    mock_response.content = expected
    mock_response.raise_for_status = MagicMock()

    with patch("opencloudtouch.presets.service.httpx.AsyncClient") as mock_cls:
        instance = AsyncMock()
        instance.__aenter__ = AsyncMock(return_value=instance)
        instance.__aexit__ = AsyncMock(return_value=False)
        instance.get = AsyncMock(return_value=mock_response)
        mock_cls.return_value = instance

        result = await service._fetch_device_presets("192.168.1.100")

    assert result == expected
    instance.get.assert_called_once_with("http://192.168.1.100:8090/presets")


# ---------------------------------------------------------------------------
# set_preset
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_set_preset_saves_to_database(service, mock_device_repo):
    """set_preset saves preset to DB and returns it."""
    saved_preset = MagicMock()
    service.repository.set_preset = AsyncMock(return_value=saved_preset)

    with patch("opencloudtouch.presets.service.httpx.AsyncClient"):
        with patch(
            "opencloudtouch.devices.adapter.get_device_client"
        ) as mock_get_client:
            mock_client = AsyncMock()
            mock_client.store_preset = AsyncMock()
            mock_client.close = AsyncMock()
            mock_get_client.return_value = mock_client

            result = await service.set_preset(
                device_id="dev-001",
                preset_number=1,
                station_uuid="station-abc",
                station_name="Test FM",
                station_url="http://test.fm/stream.mp3",
            )

    assert result == saved_preset
    service.repository.set_preset.assert_called_once()
    called_preset: Preset = service.repository.set_preset.call_args[0][0]
    assert called_preset.device_id == "dev-001"
    assert called_preset.preset_number == 1
    assert called_preset.station_uuid == "station-abc"
    assert called_preset.source == "LOCAL_INTERNET_RADIO"


@pytest.mark.asyncio
async def test_set_preset_manual_stream_validates_before_saving(service):
    """Manual stream presets are validated before they are persisted."""
    saved_preset = MagicMock()
    service.repository.set_preset = AsyncMock(return_value=saved_preset)

    with patch.object(
        service,
        "_check_stream_reachable",
        AsyncMock(return_value=None),
    ) as mock_validate:
        with patch(
            "opencloudtouch.devices.adapter.get_device_client"
        ) as mock_get_client:
            mock_client = AsyncMock()
            mock_client.store_preset = AsyncMock()
            mock_client.close = AsyncMock()
            mock_get_client.return_value = mock_client

            result = await service.set_preset(
                device_id="dev-001",
                preset_number=1,
                station_uuid="manual-123",
                station_name="Manual Radio",
                station_url="https://example.com/live.mp3",
            )

    assert result == saved_preset
    mock_validate.assert_awaited_once_with("https://example.com/live.mp3")
    service.repository.set_preset.assert_called_once()


@pytest.mark.asyncio
async def test_set_preset_manual_unreachable_does_not_save(service):
    """An unreachable manual stream must not be persisted."""
    with patch.object(
        service,
        "_check_stream_reachable",
        AsyncMock(side_effect=ValueError("Stream URL is not reachable")),
    ) as mock_validate:
        with pytest.raises(ValueError, match="Stream URL is not reachable"):
            await service.set_preset(
                device_id="dev-001",
                preset_number=1,
                station_uuid="manual-123",
                station_name="Broken Radio",
                station_url="https://example.com/broken.mp3",
            )

    mock_validate.assert_awaited_once_with("https://example.com/broken.mp3")
    service.repository.set_preset.assert_not_called()


@pytest.mark.asyncio
async def test_set_preset_non_manual_skips_reachability_test(service):
    """Provider presets must not run the manual reachability probe."""
    saved_preset = MagicMock()
    service.repository.set_preset = AsyncMock(return_value=saved_preset)

    with patch.object(
        service,
        "_check_stream_reachable",
        AsyncMock(),
    ) as mock_validate:
        with patch(
            "opencloudtouch.devices.adapter.get_device_client"
        ) as mock_get_client:
            mock_client = AsyncMock()
            mock_client.store_preset = AsyncMock()
            mock_client.close = AsyncMock()
            mock_get_client.return_value = mock_client

            await service.set_preset(
                device_id="dev-001",
                preset_number=1,
                station_uuid="station-abc",
                station_name="Provider Radio",
                station_url="http://example.com/stream.mp3",
            )

    mock_validate.assert_not_awaited()
    service.repository.set_preset.assert_called_once()


@pytest.mark.asyncio
async def test_validate_stream_url_rejects_non_http_scheme(service):
    """Manual streams only accept HTTP and HTTPS URLs."""
    with pytest.raises(ValueError, match="HTTP or HTTPS"):
        await service._check_stream_reachable("file:///tmp/radio.mp3")


def _mock_stream_network(monkeypatch, dns_records, handler):
    """Replace DNS and HTTP transport without allowing real connections."""
    real_client = httpx.AsyncClient
    transport = httpx.MockTransport(handler)
    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **kwargs: real_client(transport=transport, **kwargs),
    )

    def resolve(host, port, **kwargs):
        if host not in dns_records:
            raise OSError("Host not found")
        return [
            (
                socket.AF_INET6 if ":" in ip else socket.AF_INET,
                socket.SOCK_STREAM,
                6,
                "",
                (ip, port),
            )
            for ip in dns_records[host]
        ]

    lookup = AsyncMock(side_effect=resolve)
    monkeypatch.setattr(asyncio.get_running_loop(), "getaddrinfo", lookup)
    return lookup


@pytest.mark.asyncio
async def test_stream_validation_pins_public_ip_with_https_hostname(
    service, monkeypatch
):
    """GET uses the verified IP but original Host and TLS certificate hostname."""
    requests = []
    lookup = _mock_stream_network(
        monkeypatch,
        {"radio.example.org": ["1.1.1.1"]},
        lambda req: (requests.append(req), httpx.Response(200))[1],
    )

    await service._check_stream_reachable("https://radio.example.org/live?quality=high")

    assert len(requests) == 1
    assert str(requests[0].url) == "https://1.1.1.1/live?quality=high"
    assert requests[0].headers["host"] == "radio.example.org"
    assert requests[0].extensions["sni_hostname"] == "radio.example.org"
    lookup.assert_awaited_once()


@pytest.mark.asyncio
async def test_stream_validation_falls_back_from_ipv6_to_ipv4(service, monkeypatch):
    """An unreachable public IPv6 must not reject a working IPv4 stream."""
    requests = []

    def respond(req):
        requests.append(req)
        if req.url.host == "2606:4700:4700::1111":
            raise httpx.ConnectTimeout("IPv6 unavailable", request=req)
        if req.url.host == "1.1.1.1":
            return httpx.Response(
                302, headers={"Location": "http://stream.example.org/live"}
            )
        return httpx.Response(200)

    lookup = _mock_stream_network(
        monkeypatch,
        {
            "radio.example.org": ["2606:4700:4700::1111", "1.1.1.1"],
            "stream.example.org": ["1.0.0.1"],
        },
        respond,
    )
    await service._check_stream_reachable("http://radio.example.org/start")

    assert [req.url.host for req in requests] == [
        "2606:4700:4700::1111",
        "1.1.1.1",
        "1.0.0.1",
    ]
    assert [req.headers["host"] for req in requests] == [
        "radio.example.org",
        "radio.example.org",
        "stream.example.org",
    ]
    assert lookup.await_count == 2


@pytest.mark.asyncio
async def test_stream_validation_does_not_retry_http_errors(service, monkeypatch):
    """A server's HTTP error is not an IP connectivity failure."""
    requests = []

    def respond(req):
        requests.append(req)
        return httpx.Response(403)

    _mock_stream_network(
        monkeypatch,
        {"radio.example.org": ["1.1.1.1", "1.0.0.1"]},
        respond,
    )
    with pytest.raises(ValueError, match="not reachable"):
        await service._check_stream_reachable("http://radio.example.org/live")
    assert [req.url.host for req in requests] == ["1.1.1.1"]


@pytest.mark.asyncio
async def test_stream_validation_fails_when_all_public_ips_unreachable(
    service, monkeypatch
):
    requests = []

    def respond(req):
        requests.append(req)
        raise httpx.ConnectTimeout("unreachable", request=req)

    _mock_stream_network(
        monkeypatch,
        {"radio.example.org": ["2606:4700:4700::1111", "1.1.1.1"]},
        respond,
    )
    with pytest.raises(ValueError, match="not reachable"):
        await service._check_stream_reachable("http://radio.example.org/live")
    assert len(requests) == 2


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "url",
    [
        "http://192.168.1.1:8000/live",
        "http://127.0.0.1/live",
        "http://169.254.169.254/latest/meta-data",
        "http://[::1]/live",
        "http://[fe80::1]/live",
        "http://224.0.0.1/live",
        "http://private.example.org/live",
        "http://mixed.example.org/live",
    ],
)
async def test_stream_validation_blocks_non_public_addresses(service, monkeypatch, url):
    """Reject unsafe literal IPs and DNS responses, including mixed records."""
    requests = []
    _mock_stream_network(
        monkeypatch,
        {
            "192.168.1.1": ["192.168.1.1"],
            "127.0.0.1": ["127.0.0.1"],
            "169.254.169.254": ["169.254.169.254"],
            "::1": ["::1"],
            "fe80::1": ["fe80::1"],
            "224.0.0.1": ["224.0.0.1"],
            "private.example.org": ["10.0.0.1"],
            "mixed.example.org": ["1.1.1.1", "10.0.0.1"],
        },
        lambda req: (requests.append(req), httpx.Response(200))[1],
    )

    with pytest.raises(ValueError, match="non-public"):
        await service._check_stream_reachable(url)
    assert not requests


@pytest.mark.asyncio
async def test_stream_validation_rejects_redirect_without_location(
    service, monkeypatch
):
    _mock_stream_network(
        monkeypatch,
        {"radio.example.org": ["1.1.1.1"]},
        lambda req: httpx.Response(302),
    )

    with pytest.raises(ValueError, match="not reachable"):
        await service._check_stream_reachable("http://radio.example.org/live")


@pytest.mark.asyncio
async def test_stream_validation_rechecks_and_pins_public_redirect(
    service, monkeypatch
):
    requests = []

    def respond(req):
        requests.append(req)
        if len(requests) == 1:
            return httpx.Response(
                302, headers={"Location": "https://next.example.org/live"}
            )
        return httpx.Response(200)

    lookup = _mock_stream_network(
        monkeypatch,
        {
            "radio.example.org": ["1.1.1.1"],
            "next.example.org": ["2606:4700:4700::1111"],
        },
        respond,
    )

    await service._check_stream_reachable("https://radio.example.org/start")

    assert len(requests) == 2
    assert lookup.await_count == 2
    assert requests[1].url.host == "2606:4700:4700::1111"
    assert requests[1].headers["host"] == "next.example.org"
    assert requests[1].extensions["sni_hostname"] == "next.example.org"


@pytest.mark.asyncio
async def test_stream_validation_rejects_private_redirect(service, monkeypatch):
    requests = []
    _mock_stream_network(
        monkeypatch,
        {
            "radio.example.org": ["1.1.1.1"],
            "169.254.169.254": ["169.254.169.254"],
        },
        lambda req: (
            requests.append(req),
            httpx.Response(
                302, headers={"Location": "http://169.254.169.254/latest/meta-data"}
            ),
        )[1],
    )

    with pytest.raises(ValueError, match="non-public"):
        await service._check_stream_reachable("http://radio.example.org/start")
    assert len(requests) == 1


@pytest.mark.asyncio
async def test_stream_validation_limits_redirects(service, monkeypatch):
    requests = []
    _mock_stream_network(
        monkeypatch,
        {"radio.example.org": ["1.1.1.1"]},
        lambda req: (
            requests.append(req),
            httpx.Response(302, headers={"Location": "/again"}),
        )[1],
    )

    with pytest.raises(ValueError, match="Too many"):
        await service._check_stream_reachable("http://radio.example.org/start")
    assert len(requests) == 6


@pytest.mark.asyncio
async def test_common_url_validation_does_not_open_http_connection(
    service, monkeypatch
):
    """Preset playback and descriptors only resolve/check the URL."""
    lookup = _mock_stream_network(
        monkeypatch,
        {"radio.example.org": ["1.1.1.1"]},
        lambda request: (_ for _ in ()).throw(AssertionError("Unexpected HTTP GET")),
    )
    with patch("opencloudtouch.presets.service.httpx.AsyncClient") as client:
        await service._validate_stream_url("https://radio.example.org/live")
    client.assert_not_called()
    lookup.assert_awaited_once()


@pytest.mark.asyncio
async def test_set_preset_offline_speaker_saves_nothing(service, mock_repo):
    """Speaker unreachable -> DeviceConnectionError and no OCT row (stay in sync)."""
    with patch("opencloudtouch.devices.adapter.get_device_client") as mock_get_client:
        mock_client = AsyncMock()
        mock_client.store_preset = AsyncMock(
            side_effect=DeviceConnectionError("192.168.1.100", "offline")
        )
        mock_get_client.return_value = mock_client

        with pytest.raises(DeviceConnectionError):
            await service.set_preset(
                device_id="dev-001",
                preset_number=2,
                station_uuid="uuid-xyz",
                station_name="Fails Station",
                station_url="http://fails.station/stream.mp3",
            )

    mock_repo.set_preset.assert_not_awaited()


@pytest.mark.asyncio
async def test_set_preset_unknown_device_raises_not_found(
    service, mock_device_repo, mock_repo
):
    mock_device_repo.get_by_device_id = AsyncMock(return_value=None)

    with pytest.raises(DeviceNotFoundError):
        await service.set_preset(
            device_id="missing-dev",
            preset_number=3,
            station_uuid="uuid-zzz",
            station_name="Ghost Station",
            station_url="http://ghost/stream.mp3",
        )

    mock_repo.set_preset.assert_not_awaited()


# ---------------------------------------------------------------------------
# get_preset / get_all_presets
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_get_preset_delegates_to_repository(service, mock_repo):
    expected = MagicMock()
    mock_repo.get_preset = AsyncMock(return_value=expected)

    result = await service.get_preset("dev-001", 1)

    assert result == expected
    mock_repo.get_preset.assert_called_once_with("dev-001", 1)


@pytest.mark.asyncio
async def test_get_all_presets_delegates_to_repository(service, mock_repo):
    expected = [MagicMock(), MagicMock()]
    mock_repo.get_all_presets = AsyncMock(return_value=expected)

    result = await service.get_all_presets("dev-001")

    assert result == expected
    mock_repo.get_all_presets.assert_called_once_with("dev-001")


@pytest.mark.asyncio
async def test_get_all_presets_internal_read_skips_speaker(service, real_mode):
    """Enrichment/matching callers read stored rows, never the speaker (I-2)."""
    fetch = AsyncMock()
    with patch.object(service, "_fetch_device_presets", fetch):
        await service.get_all_presets("dev-001")

    fetch.assert_not_awaited()


@pytest.mark.asyncio
async def test_refresh_runs_one_sync_per_device_at_a_time(service, real_mode):
    gate = asyncio.Event()
    calls = 0

    async def _sync(_device_id):
        nonlocal calls
        calls += 1
        await gate.wait()
        return 0

    with patch.object(service, "_sync_from_device", _sync):
        first = asyncio.create_task(service.refresh_from_device("dev-001", []))
        await asyncio.sleep(0)
        await service.refresh_from_device("dev-001", [])  # returns at once
        gate.set()
        await first

    assert calls == 1


@pytest.mark.asyncio
async def test_refresh_failure_is_logged_not_raised(service, real_mode, caplog):
    service.on_presets_changed = AsyncMock()
    failing = AsyncMock(side_effect=RuntimeError("boom"))
    with patch.object(service, "_sync_from_device", failing):
        await service.refresh_from_device("dev-001", [])

    assert "speaker presets unreadable" in caplog.text.lower()
    service.on_presets_changed.assert_not_awaited()


# ---------------------------------------------------------------------------
# clear_preset / clear_all_presets
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_clear_preset_returns_true_when_deleted(service, mock_repo):
    mock_repo.clear_preset = AsyncMock(return_value=1)

    result = await service.clear_preset("dev-001", 1)

    assert result is True
    mock_repo.clear_preset.assert_called_once_with("dev-001", 1)


@pytest.mark.asyncio
async def test_clear_preset_returns_false_when_not_found(service, mock_repo):
    mock_repo.clear_preset = AsyncMock(return_value=0)

    result = await service.clear_preset("dev-001", 5)

    assert result is False


@pytest.mark.asyncio
async def test_clear_all_presets_returns_count(service, mock_repo):
    mock_repo.clear_all_presets = AsyncMock(return_value=4)

    count = await service.clear_all_presets("dev-001")

    assert count == 4
    mock_repo.clear_all_presets.assert_called_once_with("dev-001")


# ---------------------------------------------------------------------------
# The device is the source of truth (regression: stale OCT rows, speaker kept presets)
# ---------------------------------------------------------------------------


class TestDeviceIsSourceOfTruth:
    @pytest.mark.asyncio
    async def test_sync_drops_oct_slots_the_device_does_not_have(
        self, service, real_mode, mock_repo
    ):
        xml = _build_presets_xml({"id": 1}, {"id": 3})
        with patch.object(
            service, "_fetch_device_presets", AsyncMock(return_value=xml)
        ):
            await service.sync_presets_from_device("dev-001")

        cleared = {c.args[1] for c in mock_repo.clear_preset.await_args_list}
        assert cleared == {2, 4, 5, 6}

    @pytest.mark.asyncio
    async def test_sync_of_an_empty_device_empties_oct(
        self, service, real_mode, mock_repo
    ):
        with patch.object(
            service, "_fetch_device_presets", AsyncMock(return_value=b"<presets/>")
        ):
            assert await service.sync_presets_from_device("dev-001") == 0

        assert mock_repo.clear_preset.await_count == 6

    @pytest.mark.asyncio
    async def test_clear_preset_also_clears_the_speaker(self, service, mock_repo):
        client = AsyncMock()
        with patch(
            "opencloudtouch.devices.adapter.get_device_client", return_value=client
        ):
            assert await service.clear_preset("dev-001", 4) is True

        client.remove_preset.assert_awaited_once_with(4)
        mock_repo.clear_preset.assert_awaited_once_with("dev-001", 4)

    @pytest.mark.asyncio
    async def test_offline_speaker_aborts_the_delete_and_keeps_the_oct_row(
        self, service, mock_repo
    ):
        from opencloudtouch.core.exceptions import DeviceConnectionError

        client = AsyncMock()
        client.remove_preset.side_effect = DeviceConnectionError(
            "192.168.1.100", "offline"
        )
        with patch(
            "opencloudtouch.devices.adapter.get_device_client", return_value=client
        ):
            with pytest.raises(DeviceConnectionError):
                await service.clear_preset("dev-001", 4)

        mock_repo.clear_preset.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_clear_all_clears_every_stored_slot_on_the_speaker(
        self, service, mock_repo
    ):
        mock_repo.get_all_presets.return_value = [
            MagicMock(preset_number=1),
            MagicMock(preset_number=5),
        ]
        client = AsyncMock()
        with patch(
            "opencloudtouch.devices.adapter.get_device_client", return_value=client
        ):
            await service.clear_all_presets("dev-001")

        assert [c.args[0] for c in client.remove_preset.await_args_list] == [1, 5]


# ---------------------------------------------------------------------------
# Speaker is the truth, OCT keeps metadata (decisions 6, 9, 27; L3, L5, N2)
# ---------------------------------------------------------------------------


def _oct_radio_row(**overrides) -> Preset:
    values: dict = dict(
        device_id="dev-001",
        preset_number=1,
        station_uuid="rb-uuid-1",
        station_name="Example FM",
        station_url="https://stream.example.org/live",
        station_homepage="https://example.org",
        station_favicon="https://example.org/logo.png",
        source="LOCAL_INTERNET_RADIO",
    )
    values.update(overrides)
    return Preset(**values)


class TestSyncKeepsMetadata:
    @pytest.mark.asyncio
    async def test_sync_keeps_favicon_when_speaker_has_none(
        self, service, real_mode, mock_repo
    ):
        mock_repo.get_preset = AsyncMock(return_value=_oct_radio_row())
        xml = _build_presets_xml(
            {
                "id": 1,
                "source": "LOCAL_INTERNET_RADIO",
                "location": _build_bmx_location("https://stream.example.org/live"),
                "item_name": "Example FM",
            }
        )
        with patch.object(
            service, "_fetch_device_presets", AsyncMock(return_value=xml)
        ):
            await service.sync_presets_from_device("dev-001")

        stored = mock_repo.set_preset.await_args.args[0]
        assert stored.station_favicon == "https://example.org/logo.png"
        # N2: an OCT radio preset keeps its type and identity when loaded back
        assert (stored.source, stored.station_uuid, stored.station_homepage) == (
            "LOCAL_INTERNET_RADIO",
            "rb-uuid-1",
            "https://example.org",
        )

    @pytest.mark.asyncio
    async def test_sync_keeps_a_tunein_preset_saved_by_oct(
        self, service, real_mode, mock_repo
    ):
        """OCT stores TuneIn stations without a stream URL; the speaker reports its Orion
        location. That is the same item: logo, source tab and empty URL stay."""
        existing = _oct_radio_row(
            station_uuid="s12345",
            station_name="Exclusively ABBA",
            station_url="",
            station_favicon="https://cdn.example.org/abba.png",
            source_tab="tunein",
        )
        mock_repo.get_preset = AsyncMock(return_value=existing)
        payload = {"streamUrl": "", "name": "Exclusively ABBA", "tuneinId": "s12345"}
        data = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode()
        location = (
            "http://192.168.1.2:7778/core02/svc-bmx-adapter-orion/prod/orion/station"
            f"?data={data}"
        )
        xml = _build_presets_xml(
            {
                "id": 1,
                "source": "LOCAL_INTERNET_RADIO",
                "location": location,
                "item_name": "Exclusively ABBA",
            }
        )
        with patch.object(
            service, "_fetch_device_presets", AsyncMock(return_value=xml)
        ):
            await service.sync_presets_from_device("dev-001")

        stored = mock_repo.set_preset.await_args.args[0]
        assert stored.station_uuid == "s12345"
        assert stored.station_url == ""
        assert stored.station_favicon == "https://cdn.example.org/abba.png"
        assert stored.source_tab == "tunein"

    @pytest.mark.asyncio
    async def test_sync_tells_same_named_radiobrowser_and_tunein_presets_apart(
        self, service, real_mode, mock_repo
    ):
        """A RadioBrowser preset with the same name as the TuneIn item reported for its
        slot is a different item: it is not merged and keeps nothing of the old row."""
        existing = _oct_radio_row(
            station_uuid="rb-uuid-1",
            station_name="Exclusively ABBA",
            station_url="https://stream.example.org/abba.mp3",
            source_tab="radiobrowser",
        )
        mock_repo.get_preset = AsyncMock(return_value=existing)
        payload = {"streamUrl": "", "name": "Exclusively ABBA", "tuneinId": "s12345"}
        data = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode()
        location = (
            "http://192.168.1.2:7778/core02/svc-bmx-adapter-orion/prod/orion/station"
            f"?data={data}"
        )
        xml = _build_presets_xml(
            {
                "id": 1,
                "source": "LOCAL_INTERNET_RADIO",
                "location": location,
                "item_name": "Exclusively ABBA",
            }
        )
        with patch.object(
            service, "_fetch_device_presets", AsyncMock(return_value=xml)
        ):
            await service.sync_presets_from_device("dev-001")

        stored = mock_repo.set_preset.await_args.args[0]
        assert stored.station_uuid == "tunein_s12345"
        assert stored.source_tab is None

    @pytest.mark.asyncio
    async def test_sync_keeps_unreadable_slot(self, service, real_mode, mock_repo):
        """L3: a slot the speaker has but OCT cannot read keeps its OCT row."""
        bmx_without_data = "http://content.api.bose.io/bmx-adapter/orion/station"
        xml = _build_presets_xml(
            {"id": 2, "source": "LOCAL_INTERNET_RADIO", "location": bmx_without_data}
        )
        with patch.object(
            service, "_fetch_device_presets", AsyncMock(return_value=xml)
        ):
            assert await service.sync_presets_from_device("dev-001") == 0

        cleared = {c.args[1] for c in mock_repo.clear_preset.await_args_list}
        assert cleared == {1, 3, 4, 5, 6}

    @pytest.mark.asyncio
    async def test_refresh_mock_mode_never_reads_the_speaker(self, service):
        """Mock speakers keep presets only in OCT (mock store_preset is a no-op)."""
        fetch = AsyncMock()
        service.on_presets_changed = AsyncMock()
        with patch.object(service, "_fetch_device_presets", fetch):
            await service.refresh_from_device("dev-001", [])

        fetch.assert_not_awaited()
        service.on_presets_changed.assert_not_awaited()


# ---------------------------------------------------------------------------
# sync_presets_from_device — STORED_MUSIC account lost by an OCT /full (T22 5c)
# ---------------------------------------------------------------------------


def _dlna_row(location: str = "129901") -> Preset:
    return Preset(
        device_id="dev-001",
        preset_number=5,
        station_uuid="STORED_MUSIC_5",
        station_name="Album",
        station_url=location,
        source="STORED_MUSIC",
        source_account="Udn-1/0",
    )


def _stored_music_xml(account: str, location: str = "129901") -> bytes:
    return (
        f'<presets><preset id="5"><ContentItem source="STORED_MUSIC" '
        f'location="{location}" sourceAccount="{account}" isPresetable="true">'
        "<itemName>Album</itemName></ContentItem></preset></presets>"
    ).encode()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("account", "location", "expected"),
    [
        ("", "129901", "Udn-1/0"),  # empty account, same location: OCT account kept
        ("Other/0", "129901", "Other/0"),  # a speaker account always wins
        ("", "777", None),  # another item: nothing to repair
    ],
    ids=["repaired", "speaker-wins", "other-location"],
)
async def test_sync_keeps_oct_account_for_empty_stored_music_account(
    service, real_mode, mock_repo, account, location, expected
):
    mock_repo.get_preset = AsyncMock(return_value=_dlna_row())
    xml = _stored_music_xml(account, location)
    with patch.object(service, "_fetch_device_presets", AsyncMock(return_value=xml)):
        await service.sync_presets_from_device("dev-001")

    saved: Preset = mock_repo.set_preset.call_args[0][0]
    assert saved.source_account == expected
    assert saved.is_dlna is (expected is not None)


# ---------------------------------------------------------------------------
# apply_presets_event — the speaker's presetsUpdated websocket event (T2)
# ---------------------------------------------------------------------------

_PRESETS_EVENT = (
    '<updates deviceID="dev-001"><presetsUpdated><presets>'
    '<preset id="2"><ContentItem source="TUNEIN" location="/v1/playback/station/s1">'
    "<itemName>New Station</itemName></ContentItem></preset>"
    "</presets></presetsUpdated></updates>"
)


@pytest.mark.asyncio
async def test_presets_event_imports_the_list_and_publishes_it(service, mock_repo):
    stored = Preset(
        device_id="dev-001",
        preset_number=2,
        station_uuid="tunein_/v1/playback/station/s1",
        station_name="New Station",
        station_url="/v1/playback/station/s1",
        source="TUNEIN",
    )
    mock_repo.get_all_presets = AsyncMock(return_value=[stored])
    service.on_presets_changed = AsyncMock()
    fetch = AsyncMock()

    with patch.object(service, "_fetch_device_presets", fetch):
        await service.apply_presets_event("dev-001", _PRESETS_EVENT)

    saved = mock_repo.set_preset.await_args.args[0]
    assert (saved.preset_number, saved.station_name) == (2, "New Station")
    cleared = {c.args[1] for c in mock_repo.clear_preset.await_args_list}
    assert cleared == {1, 3, 4, 5, 6}
    fetch.assert_not_awaited()
    device_id, payload = service.on_presets_changed.await_args.args
    assert device_id == "dev-001"
    assert payload == [{**stored.to_dict(), "dlna": False}]


@pytest.mark.asyncio
async def test_unreadable_presets_event_syncs_and_always_publishes(
    service, real_mode, mock_repo, caplog
):
    """The fallback sync finds the DB unchanged (OCT saved first): still publish."""
    row = _oct_radio_row()
    mock_repo.get_all_presets = AsyncMock(return_value=[row])
    service.on_presets_changed = AsyncMock()
    sync = AsyncMock(return_value=1)
    with caplog.at_level("INFO"), patch.object(service, "_sync_from_device", sync):
        await service.apply_presets_event(
            "dev-001", '<updates deviceID="dev-001"><presetsUpdated/></updates>'
        )

    sync.assert_awaited_once_with("dev-001")
    service.on_presets_changed.assert_awaited_once_with(
        "dev-001", [{**row.to_dict(), "dlna": False}]
    )
    events = [r.message for r in caplog.records if "presetsUpdated" in r.message]
    assert events == ["presetsUpdated for dev-001 unreadable: syncing from speaker"]


@pytest.mark.asyncio
async def test_failed_fallback_sync_still_publishes_the_oct_rows(
    service, real_mode, mock_repo
):
    service.on_presets_changed = AsyncMock()
    failing = AsyncMock(side_effect=DeviceConnectionError("192.0.2.1", "down"))
    with patch.object(service, "_sync_from_device", failing):
        await service.apply_presets_event("dev-001", "not xml")

    service.on_presets_changed.assert_awaited_once_with("dev-001", [])


@pytest.mark.asyncio
async def test_parsed_presets_event_logs_once_without_xml(service, mock_repo, caplog):
    service.on_presets_changed = AsyncMock()
    with caplog.at_level("INFO"):
        await service.apply_presets_event("dev-001", _PRESETS_EVENT)

    events = [r.message for r in caplog.records if "presetsUpdated" in r.message]
    assert events == ["presetsUpdated for dev-001 parsed from the event"]
    assert all("<" not in r.message for r in caplog.records)


# ---------------------------------------------------------------------------
# OCT's own preset writes publish the full list (second browser tab, R1)
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_set_preset_publishes_the_full_list(service, mock_repo):
    row = _oct_radio_row()
    mock_repo.get_all_presets = AsyncMock(return_value=[row])
    service.on_presets_changed = AsyncMock()

    await service.set_preset("dev-001", 1, "s-1", "Radio", "http://r.example/s")

    service.on_presets_changed.assert_awaited_once_with(
        "dev-001", [{**row.to_dict(), "dlna": False}]
    )


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "call",
    [
        lambda s: s.clear_preset("dev-001", 1),
        lambda s: s.clear_all_presets("dev-001"),
        lambda s: s.sync_presets_from_device("dev-001"),
    ],
)
async def test_other_oct_writes_publish_the_full_list(service, call):
    service.on_presets_changed = AsyncMock()

    await call(service)

    service.on_presets_changed.assert_awaited_once_with("dev-001", [])


@pytest.mark.asyncio
async def test_background_refresh_does_not_publish_an_unchanged_list(service):
    service.on_presets_changed = AsyncMock()

    await service.refresh_from_device("dev-001", [])

    service.on_presets_changed.assert_not_awaited()


@pytest.mark.asyncio
async def test_import_keeps_the_artist_of_an_unchanged_item(service, mock_repo):
    existing = _dlna_row()
    existing.station_artist = "Some Artist"
    mock_repo.get_preset = AsyncMock(return_value=existing)
    root = ET.fromstring(_stored_music_xml(existing.source_account))

    await service._import_presets("dev-001", root)

    assert mock_repo.set_preset.await_args.args[0].station_artist == "Some Artist"


@pytest.mark.asyncio
async def test_import_drops_the_artist_of_a_changed_item(service, mock_repo):
    existing = _dlna_row(location="other")
    existing.station_artist = "Some Artist"
    mock_repo.get_preset = AsyncMock(return_value=existing)
    root = ET.fromstring(_stored_music_xml(existing.source_account))

    await service._import_presets("dev-001", root)

    assert mock_repo.set_preset.await_args.args[0].station_artist is None


@pytest.mark.asyncio
async def test_import_keeps_the_source_tab_of_an_unchanged_item(service, mock_repo):
    existing = _dlna_row()
    existing.source_tab = "dlna"
    mock_repo.get_preset = AsyncMock(return_value=existing)
    root = ET.fromstring(_stored_music_xml(existing.source_account))

    await service._import_presets("dev-001", root)

    assert mock_repo.set_preset.await_args.args[0].source_tab == "dlna"


@pytest.mark.asyncio
async def test_import_drops_the_source_tab_of_a_changed_station(service, mock_repo):
    existing = Preset(
        device_id="dev-001",
        preset_number=1,
        station_uuid="u",
        station_name="Old",
        station_url="http://old.example.com/s.mp3",
        source="LOCAL_INTERNET_RADIO",
        source_tab="tunein",
    )
    mock_repo.get_preset = AsyncMock(return_value=existing)
    root = ET.fromstring(_build_presets_xml({"id": 1, "source": "INTERNET_RADIO"}))

    await service._import_presets("dev-001", root)

    saved = mock_repo.set_preset.await_args.args[0]
    assert saved.source_tab is None
    assert saved.to_dict()["source_tab"] == "stream"


@pytest.mark.asyncio
@pytest.mark.parametrize("tab", ["radiobrowser", None])
async def test_set_preset_stores_the_source_tab(service, tab):
    service.repository.set_preset = AsyncMock(side_effect=lambda p: p)
    with patch("opencloudtouch.devices.adapter.get_device_client") as get_client:
        get_client.return_value = AsyncMock()
        saved = await service.set_preset(
            device_id="dev-001",
            preset_number=1,
            station_uuid="station-abc",
            station_name="Test FM",
            station_url="http://test.fm/stream.mp3",
            source_tab=tab,
        )
    assert saved.source_tab == tab


# ---------------------------------------------------------------------------
# Import gate: only a speaker that uses this OCT as its Marge server is imported
# (regression: a speaker of another Marge server with 1 preset wiped 5 OCT presets)
# ---------------------------------------------------------------------------

_FOREIGN_MARGE = "http://192.0.2.10:7777"  # TEST-NET address, never this OCT


class TestImportGate:
    @staticmethod
    def _speaker_reports(service, monkeypatch, marge):
        fetch = AsyncMock(return_value=marge)
        if isinstance(marge, BaseException):
            fetch = AsyncMock(side_effect=marge)
        monkeypatch.setattr(service, "_fetch_marge_url", fetch)

    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        "marge",
        [
            _FOREIGN_MARGE,
            "http://content.api.bose.io:1",  # same host name, other OCT port
            "https://streaming.bose.com",  # Bose's own server
            None,  # /info without margeURL
            DeviceConnectionError("192.168.1.100", "offline"),  # /info unreachable
            httpx.ReadTimeout("timeout"),  # /info too slow
        ],
    )
    async def test_sync_keeps_stored_presets(
        self, service, real_mode, mock_repo, monkeypatch, marge
    ):
        self._speaker_reports(service, monkeypatch, marge)
        xml = _build_presets_xml({"id": 1})
        with patch.object(
            service, "_fetch_device_presets", AsyncMock(return_value=xml)
        ):
            # None (not 0): the route tells the user the stored presets were kept
            assert await service.sync_presets_from_device("dev-001") is None

        mock_repo.set_preset.assert_not_awaited()
        mock_repo.clear_preset.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_gate_logs_one_line_with_the_device_id_only(
        self, service, real_mode, monkeypatch, caplog
    ):
        self._speaker_reports(service, monkeypatch, _FOREIGN_MARGE + "/?token=s3cret")
        with (
            caplog.at_level("INFO"),
            patch.object(
                service, "_fetch_device_presets", AsyncMock(return_value=b"<presets/>")
            ),
        ):
            await service.sync_presets_from_device("dev-001")

        gate = [r.message for r in caplog.records if "Marge" in r.message]
        assert len(gate) == 1
        assert "dev-001" in gate[0]
        assert all("192.0.2.10" not in r.message for r in caplog.records)
        assert all("s3cret" not in r.message for r in caplog.records)

    @pytest.mark.asyncio
    async def test_presets_event_from_a_foreign_speaker_keeps_stored_presets(
        self, service, real_mode, mock_repo, monkeypatch
    ):
        self._speaker_reports(service, monkeypatch, _FOREIGN_MARGE)
        service.on_presets_changed = AsyncMock()

        await service.apply_presets_event("dev-001", _PRESETS_EVENT)

        mock_repo.set_preset.assert_not_awaited()
        mock_repo.clear_preset.assert_not_awaited()
        service.on_presets_changed.assert_awaited_once()  # the OCT rows, unchanged

    @pytest.mark.asyncio
    async def test_background_refresh_of_a_foreign_speaker_keeps_stored_presets(
        self, service, real_mode, mock_repo, monkeypatch
    ):
        self._speaker_reports(service, monkeypatch, _FOREIGN_MARGE)
        with patch.object(
            service, "_fetch_device_presets", AsyncMock(return_value=b"<presets/>")
        ):
            await service.refresh_from_device("dev-001", [])

        mock_repo.clear_preset.assert_not_awaited()

    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        "template",
        [
            "http://{ip}:{port}",
            "http://{ip}:{port}/",  # trailing slash
            "HTTP://{ip}:{port}",  # scheme case
        ],
    )
    async def test_this_oct_by_its_lan_address_is_imported(
        self, service, real_mode, mock_repo, monkeypatch, template
    ):
        monkeypatch.setattr(
            "opencloudtouch.devices.marge_url._detect_host_ip", lambda: "192.0.2.77"
        )
        marge = template.format(ip="192.0.2.77", port=get_config().port)
        self._speaker_reports(service, monkeypatch, marge)
        xml = _build_presets_xml({"id": 1})
        with patch.object(
            service, "_fetch_device_presets", AsyncMock(return_value=xml)
        ):
            assert await service.sync_presets_from_device("dev-001") == 1

    @pytest.mark.asyncio
    async def test_mock_mode_imports_without_reading_info(
        self, service, mock_repo, monkeypatch
    ):
        info = AsyncMock()
        monkeypatch.setattr(service, "_fetch_marge_url", info)
        service.on_presets_changed = AsyncMock()

        await service.apply_presets_event("dev-001", _PRESETS_EVENT)

        mock_repo.set_preset.assert_awaited_once()
        info.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_fetch_marge_url_reads_info(self):
        response = MagicMock(text="<info><margeURL> http://oct:7777 </margeURL></info>")
        response.raise_for_status = MagicMock()
        with patch("opencloudtouch.devices.marge_url.httpx.AsyncClient") as mock_cls:
            instance = AsyncMock()
            instance.__aenter__ = AsyncMock(return_value=instance)
            instance.__aexit__ = AsyncMock(return_value=False)
            instance.get = AsyncMock(return_value=response)
            mock_cls.return_value = instance

            assert (
                await PresetService._fetch_marge_url("192.0.2.5") == "http://oct:7777"
            )

        instance.get.assert_called_once_with("http://192.0.2.5:8090/info")


# ---------------------------------------------------------------------------
# adopt_speaker_presets — the setup wizard takes a moving speaker's presets over
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_adopt_imports_a_speaker_of_another_marge_server(service, monkeypatch):
    """The gate keeps a foreign speaker's presets out of OCT, but the wizard is moving this
    speaker to OCT: its presets must be in OCT before it fetches /full (finding 2026-12-09).
    """
    monkeypatch.delenv("OCT_MOCK_MODE", raising=False)
    monkeypatch.setattr(
        service, "_fetch_marge_url", AsyncMock(return_value="http://other-oct:7778")
    )
    xml = _build_presets_xml(
        {"id": 1, "source": "STORED_MUSIC", "location": "129901", "item_name": "Album"},
        {"id": 2, "source": "INTERNET_RADIO", "item_name": "Radio"},
    )
    with patch.object(service, "_fetch_device_presets", AsyncMock(return_value=xml)):
        assert await service.sync_presets_from_device("dev-001") is None  # gate holds
        service.repository.set_preset.assert_not_called()
        count = await service.adopt_speaker_presets("dev-001")

    assert count == 2
    assert {
        c.args[0].preset_number for c in service.repository.set_preset.await_args_list
    } == {1, 2}


@pytest.mark.asyncio
async def test_adopt_raises_when_the_speaker_cannot_be_read(service, monkeypatch):
    monkeypatch.delenv("OCT_MOCK_MODE", raising=False)
    with patch.object(
        service, "_fetch_device_presets", AsyncMock(side_effect=httpx.ConnectError("x"))
    ):
        with pytest.raises(httpx.HTTPError):
            await service.adopt_speaker_presets("dev-001")
