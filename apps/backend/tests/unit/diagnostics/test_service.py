"""Read-only device diagnosis (Milestone 2, task 11)."""

from __future__ import annotations

import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
import respx

from opencloudtouch.devices.state import DeviceStateManager
from opencloudtouch.devices.websocket.connection import ConnectionState
from opencloudtouch.diagnostics.service import (
    MAX_EXPORT_BYTES,
    DiagnosticsService,
    redact_report,
)

_IP = "192.168.1.79"
_INFO_URL = f"http://{_IP}:8090/info"
_OCT = "http://192.168.1.10:7777"


def _info(device_id="689E194F7D2F", marge=_OCT, account="7345043") -> str:
    return (
        f'<info deviceID="{device_id}"><name>Kitchen</name><type>SoundTouch 10</type>'
        f"<margeAccountUUID>{account}</margeAccountUUID><components><component>"
        "<componentCategory>SCM</componentCategory>"
        "<softwareVersion>27.0.6.46330.5043500 epdbuild</softwareVersion>"
        f"</component></components><margeURL>{marge}</margeURL></info>"
    )


def _device(**overrides):
    row = {
        "device_id": "689E194F7D2F",
        "ip": _IP,
        "name": "Kitchen",
        "model": "SoundTouch 10",
        "marge_account_uuid": "7345043",
        "capabilities": {"device_id": "689E194F7D2F", "listed_sources": ["AUX"]},
    }
    row.update(overrides)
    return SimpleNamespace(**row)


async def _service(device=None, connection=ConnectionState.CONNECTED):
    repo = AsyncMock()
    repo.get_by_device_id = AsyncMock(return_value=device or _device())
    states = DeviceStateManager()
    if connection is not None:
        await states.set_connection_state("689E194F7D2F", connection)
    return DiagnosticsService(repo, states, oct_base_url=_OCT)


def _by_id(report) -> dict:
    return {f.id: f for f in report.findings}


@pytest.mark.asyncio
@respx.mock
async def test_healthy_speaker_reports_ok_everywhere():
    respx.get(_INFO_URL).mock(return_value=httpx.Response(200, text=_info()))
    _extras()

    report = await (await _service()).device_report("689E194F7D2F")

    statuses = {f.id: f.status for f in report.findings}
    assert statuses == {
        "speaker_reachable": "ok",
        "device_identity": "ok",
        "firmware": "ok",
        "marge_target": "ok",
        "account": "ok",
        "network": "ok",
        "services": "ok",
        "language": "ok",
        "live_connection": "ok",
        "capabilities": "ok",
    }
    assert _by_id(report)["firmware"].evidence["version"].startswith("27.0.6")
    assert all(f.next_step for f in report.findings)
    codes = [f.code for f in report.findings]
    assert len(set(codes)) == len(codes)
    assert all("." in c for c in codes)


@pytest.mark.asyncio
@respx.mock
async def test_unreachable_speaker_is_not_reported_as_a_defect():
    """One failed request is no proof of a broken speaker (no brick inference)."""
    respx.get(_INFO_URL).mock(side_effect=httpx.ConnectError("offline"))
    _extras()

    report = await (
        await _service(connection=ConnectionState.RECONNECTING)
    ).device_report("689E194F7D2F")

    by_id = _by_id(report)
    assert by_id["speaker_reachable"].status == "warning"
    for finding in ("device_identity", "firmware", "marge_target", "account"):
        assert by_id[finding].status == "unknown"
    assert all(f.status != "problem" for f in report.findings)


@pytest.mark.asyncio
@respx.mock
async def test_speaker_pointing_at_another_oct_host_is_a_warning_with_the_target():
    _extras()
    respx.get(_INFO_URL).mock(
        return_value=httpx.Response(200, text=_info(marge="http://192.168.1.11:7778"))
    )

    finding = _by_id(await (await _service()).device_report("689E194F7D2F"))[
        "marge_target"
    ]

    assert finding.status == "warning"
    assert finding.evidence["observed"] == "http://192.168.1.11:7778"
    assert finding.evidence["expected"] == _OCT


@pytest.mark.asyncio
@respx.mock
async def test_speaker_still_on_the_bose_cloud_is_a_problem():
    _extras()
    respx.get(_INFO_URL).mock(
        return_value=httpx.Response(
            200, text=_info(marge="https://streaming.bose.com", account="")
        )
    )

    by_id = _by_id(await (await _service()).device_report("689E194F7D2F"))

    assert by_id["marge_target"].status == "problem"
    assert by_id["account"].status == "warning"  # not paired


@pytest.mark.asyncio
@respx.mock
async def test_another_speaker_at_the_stored_ip_is_a_problem():
    _extras()
    respx.get(_INFO_URL).mock(
        return_value=httpx.Response(200, text=_info(device_id="112233445566"))
    )

    finding = _by_id(await (await _service()).device_report("689E194F7D2F"))[
        "device_identity"
    ]

    assert finding.status == "problem"
    assert finding.evidence["observed"] == "112233445566"


@pytest.mark.asyncio
@respx.mock
async def test_capabilities_from_an_older_release_are_unknown():
    respx.get(_INFO_URL).mock(return_value=httpx.Response(200, text=_info()))
    _extras()
    device = _device(capabilities={"device_id": "689E194F7D2F"})

    finding = _by_id(
        await (await _service(device=device)).device_report("689E194F7D2F")
    )["capabilities"]

    assert finding.status == "unknown"


@pytest.mark.asyncio
async def test_unknown_device_raises_lookup_error():
    service = await _service()
    service._device_repo.get_by_device_id = AsyncMock(return_value=None)

    with pytest.raises(LookupError):
        await service.device_report("NOPE")


@pytest.mark.asyncio
@respx.mock
async def test_export_is_redacted_and_bounded():
    _extras()
    respx.get(_INFO_URL).mock(
        return_value=httpx.Response(
            200, text=_info(marge="http://192.168.1.11:7778?token=SECRET")
        )
    )
    report = await (await _service()).device_report("689E194F7D2F")

    exported = redact_report(report)
    text = json.dumps(exported)

    assert _IP not in text
    assert "192.168.1.11" not in text
    assert "7345043" not in text
    assert "SECRET" not in text
    # The deviceID is the speaker's MAC address: only its last four characters remain
    assert "689E194F" not in text
    assert exported["device_id"] == "********7D2F"
    assert len(text.encode()) <= MAX_EXPORT_BYTES


class TestUnmatchedMargeCaller:
    """GAP-09: a speaker OCT cannot match on /full is reported, not silently retried."""

    @respx.mock
    async def test_unmatched_speaker_is_a_problem_finding(self):
        respx.get(_INFO_URL).mock(return_value=httpx.Response(200, text=_info()))
        _extras()
        service = await _service()
        marge = SimpleNamespace(
            unmatched_caller=lambda ip: (
                {"account": "999", "requests": 3, "last_at": "2026-12-06T19:52:39Z"}
                if ip == _IP
                else None
            )
        )
        service._marge = marge

        finding = _by_id(await service.device_report("689E194F7D2F"))["marge_sync"]

        assert finding.code == "marge_sync.unmatched"
        assert finding.status == "problem"
        assert finding.evidence["requests"] == 3

    @respx.mock
    async def test_no_finding_without_unmatched_calls(self):
        respx.get(_INFO_URL).mock(return_value=httpx.Response(200, text=_info()))
        _extras()
        service = await _service()
        service._marge = SimpleNamespace(unmatched_caller=lambda ip: None)

        assert "marge_sync" not in _by_id(await service.device_report("689E194F7D2F"))


_NET_URL = f"http://{_IP}:8090/networkInfo"
_SERVICES_URL = f"http://{_IP}:8090/serviceAvailability"


def _network(signal="EXCELLENT_SIGNAL", state="NETWORK_WIFI_CONNECTED") -> str:
    return (
        '<networkInfo wifiProfileCount="1"><interfaces><interface type="WIFI_INTERFACE" '
        'name="wlan0" macAddress="AABBCCDDEEFF" ipAddress="192.168.1.79" ssid="HomeNet" '
        f'frequencyKHz="5180000" state="{state}" signal="{signal}" mode="STATION" />'
        '<interface type="WIFI_INTERFACE" name="wlan1" state="NETWORK_WIFI_DISCONNECTED" />'
        "</interfaces></networkInfo>"
    )


def _extras() -> None:
    """The report also reads /networkInfo and /serviceAvailability (Milestone 10)."""
    respx.get(_NET_URL).mock(return_value=httpx.Response(200, text=_network()))
    respx.get(_SERVICES_URL).mock(return_value=httpx.Response(200, text=_services()))
    _language()


_LANGUAGE_URL = f"http://{_IP}:8090/language"
_SETUP_URL = f"http://{_IP}:8090/setup"


def _language(value="2", system_state="SETUP_INACTIVE") -> None:
    """The report reads /language and /setup too (Milestone 14, task 70)."""
    respx.get(_LANGUAGE_URL).mock(
        return_value=httpx.Response(200, text=f"<sysLanguage>{value}</sysLanguage>")
    )
    respx.get(_SETUP_URL).mock(
        return_value=httpx.Response(
            200,
            text=f'<setupStateResponse state="SETUP_INACTIVE" systemstate="{system_state}" />',
        )
    )


def _services(radio="true") -> str:
    return (
        '<serviceAvailability><services><service type="PANDORA" isAvailable="false" '
        'reason="PANDORA_GEO_RESTRICTION_ERROR" /><service type="LOCAL_INTERNET_RADIO" '
        f'isAvailable="{radio}" /></services></serviceAvailability>'
    )


class TestMilestone10Findings:
    """Findings from pkg-16 (read-only health check over :8090)."""

    @respx.mock
    async def test_empty_marge_url_is_a_problem_not_another_host(self):
        # GAP-01: an empty service address makes BoseApp exit at boot (reboot loop)
        respx.get(_INFO_URL).mock(
            return_value=httpx.Response(200, text=_info(marge=""))
        )
        respx.get(_NET_URL).mock(return_value=httpx.Response(200, text=_network()))
        respx.get(_SERVICES_URL).mock(
            return_value=httpx.Response(200, text=_services())
        )
        _language()
        finding = _by_id(await (await _service()).device_report("689E194F7D2F"))[
            "marge_target"
        ]
        assert (finding.code, finding.status) == ("marge.missing", "problem")

    @respx.mock
    async def test_malformed_marge_url_is_a_problem(self):
        respx.get(_INFO_URL).mock(
            return_value=httpx.Response(200, text=_info(marge="not a url"))
        )
        respx.get(_NET_URL).mock(return_value=httpx.Response(200, text=_network()))
        respx.get(_SERVICES_URL).mock(
            return_value=httpx.Response(200, text=_services())
        )
        _language()
        finding = _by_id(await (await _service()).device_report("689E194F7D2F"))[
            "marge_target"
        ]
        assert (finding.code, finding.status) == ("marge.missing", "problem")

    @respx.mock
    @pytest.mark.parametrize(
        ("signal", "status"),
        [
            ("EXCELLENT_SIGNAL", "ok"),
            ("GOOD_SIGNAL", "ok"),
            ("MARGINAL_SIGNAL", "warning"),
            ("POOR_SIGNAL", "warning"),
        ],
    )
    async def test_wifi_signal_finding_without_network_identifiers(
        self, signal, status
    ):
        respx.get(_INFO_URL).mock(return_value=httpx.Response(200, text=_info()))
        respx.get(_NET_URL).mock(
            return_value=httpx.Response(200, text=_network(signal))
        )
        respx.get(_SERVICES_URL).mock(
            return_value=httpx.Response(200, text=_services())
        )
        _language()
        finding = _by_id(await (await _service()).device_report("689E194F7D2F"))[
            "network"
        ]
        assert finding.status == status
        assert finding.evidence["signal"] == signal
        dumped = json.dumps(finding.evidence)
        assert "HomeNet" not in dumped
        assert "AABBCCDDEEFF" not in dumped

    @respx.mock
    async def test_unreadable_network_info_is_unknown(self):
        respx.get(_INFO_URL).mock(return_value=httpx.Response(200, text=_info()))
        respx.get(_NET_URL).mock(side_effect=httpx.ConnectError("x"))
        respx.get(_SERVICES_URL).mock(
            return_value=httpx.Response(200, text=_services())
        )
        _language()
        finding = _by_id(await (await _service()).device_report("689E194F7D2F"))[
            "network"
        ]
        assert finding.status == "unknown"

    @respx.mock
    @pytest.mark.parametrize(
        ("radio", "status"), [("true", "ok"), ("false", "warning")]
    )
    async def test_internet_radio_availability(self, radio, status):
        respx.get(_INFO_URL).mock(return_value=httpx.Response(200, text=_info()))
        respx.get(_NET_URL).mock(return_value=httpx.Response(200, text=_network()))
        respx.get(_SERVICES_URL).mock(
            return_value=httpx.Response(200, text=_services(radio))
        )
        _language()
        finding = _by_id(await (await _service()).device_report("689E194F7D2F"))[
            "services"
        ]
        assert finding.status == status
        assert finding.evidence["unavailable"] == (
            ["PANDORA"] if radio == "true" else ["PANDORA", "LOCAL_INTERNET_RADIO"]
        )

    @respx.mock
    async def test_last_device_error_is_reported(self):
        from opencloudtouch.devices.websocket.parser import DeviceEvent, EventType

        respx.get(_INFO_URL).mock(return_value=httpx.Response(200, text=_info()))
        _extras()
        service = await _service()
        await service._state_manager.on_event(
            DeviceEvent(
                device_id="689E194F7D2F",
                event_type=EventType.SOURCE_ERROR,
                error_code=1604,
                error_name="STORED_MUSIC_RENDERER_BAD_FORMAT",
                error_severity="Unrecoverable",
            )
        )
        finding = _by_id(await service.device_report("689E194F7D2F"))["device_error"]
        assert finding.status == "warning"
        assert finding.evidence["code"] == 1604

    @respx.mock
    async def test_no_device_error_finding_without_an_error(self):
        respx.get(_INFO_URL).mock(return_value=httpx.Response(200, text=_info()))
        _extras()
        report = await (await _service()).device_report("689E194F7D2F")
        assert "device_error" not in _by_id(report)


class TestLanguageFinding:
    """Milestone 14, task 70: language 0 makes the speaker wake into SETUP."""

    def _reads(self) -> None:
        respx.get(_INFO_URL).mock(return_value=httpx.Response(200, text=_info()))
        respx.get(_NET_URL).mock(return_value=httpx.Response(200, text=_network()))
        respx.get(_SERVICES_URL).mock(
            return_value=httpx.Response(200, text=_services())
        )

    @respx.mock
    async def test_language_0_is_a_problem_that_names_the_setup_wake(self):
        self._reads()
        _language("0", "SETUP_LANG_NOT_SET")

        finding = _by_id(await (await _service()).device_report("689E194F7D2F"))[
            "language"
        ]

        assert (finding.code, finding.status, finding.confidence) == (
            "language.not_set",
            "problem",
            "verified",
        )
        assert finding.evidence == {"language": 0, "system_state": "SETUP_LANG_NOT_SET"}
        assert "setup" in finding.impact.lower()

    @respx.mock
    async def test_the_setup_state_alone_also_reports_it(self):
        self._reads()
        _language("3", "SETUP_LANG_NOT_SET")

        finding = _by_id(await (await _service()).device_report("689E194F7D2F"))[
            "language"
        ]

        assert finding.code == "language.not_set"

    @respx.mock
    async def test_a_set_language_is_ok(self):
        self._reads()
        _language("2")

        finding = _by_id(await (await _service()).device_report("689E194F7D2F"))[
            "language"
        ]

        assert (finding.code, finding.status) == ("language.ok", "ok")
        assert finding.evidence == {"language": 2, "system_state": "SETUP_INACTIVE"}

    @respx.mock
    async def test_unreadable_language_is_unknown_not_a_problem(self):
        self._reads()
        respx.get(_LANGUAGE_URL).mock(side_effect=httpx.ConnectError("x"))
        respx.get(_SETUP_URL).mock(return_value=httpx.Response(500))

        finding = _by_id(await (await _service()).device_report("689E194F7D2F"))[
            "language"
        ]

        assert (finding.code, finding.status) == ("language.unknown", "unknown")


class TestSetLanguage:
    """Milestone 14, task 72: the only write of the diagnostics, same rules as the wizard."""

    async def test_sets_the_language_at_the_stored_address(self, monkeypatch):
        from opencloudtouch.setup.speaker_language import LanguageResult

        calls = []

        async def ensure(ip, ui_language):
            calls.append((ip, ui_language))
            return LanguageResult(2, changed=True)

        monkeypatch.setattr(
            "opencloudtouch.diagnostics.service.ensure_sys_language", ensure
        )

        result = await (await _service()).set_language("689E194F7D2F", "de")

        assert calls == [(_IP, "de")]
        assert (result.value, result.changed) == (2, True)

    async def test_unknown_device_raises_lookup_error(self):
        service = await _service()
        service._device_repo.get_by_device_id = AsyncMock(return_value=None)

        with pytest.raises(LookupError):
            await service.set_language("NOPE", "de")
