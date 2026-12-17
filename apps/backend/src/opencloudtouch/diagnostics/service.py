"""Read-only device diagnosis: explainable findings from what OCT can observe.

Every finding comes from a read (the speaker's ``/info``, OCT's database, the live
WebSocket state). Nothing is repaired automatically; the one write is the user's
"set language" action on the language finding, which only replaces language 0.
A read that fails yields ``unknown`` findings, never a defect: one failed request
does not prove a broken speaker.
"""

from __future__ import annotations

import json
import logging
import re
from datetime import UTC, datetime
from typing import Any, Literal
from urllib.parse import urlsplit

import httpx
from defusedxml import ElementTree as ET
from pydantic import BaseModel

from opencloudtouch.devices.marge_url import points_at_this_oct
from opencloudtouch.discovery import SOUNDTOUCH_HTTP_PORT
from opencloudtouch.devices.state import DeviceStateManager
from opencloudtouch.devices.websocket.connection import ConnectionState
from opencloudtouch.setup.speaker_language import LanguageResult, ensure_sys_language

logger = logging.getLogger(__name__)

Status = Literal["ok", "warning", "problem", "unknown"]
Confidence = Literal["verified", "inferred", "unknown"]

MAX_EXPORT_BYTES = 64 * 1024
_MAX_EVIDENCE_CHARS = 300
_INFO_TIMEOUT = 3.0
_BOSE_CLOUD_HOSTS = ("bose.com", "bose.io", "bosecm.com")
_UNKNOWN_STEP = "Check again when the speaker is reachable."
_NO_IMPACT = "None."
_NOTHING_TO_DO = "Nothing to do."
_NOT_KNOWN = "Not known."


class Finding(BaseModel):
    """One observation about a device with its meaning and the safe next step.

    ``code`` names the exact message (``<area>.<variant>``) so clients can translate
    ``title``, ``impact`` and ``next_step``; the English texts are the fallback.
    """

    id: str
    code: str
    title: str
    status: Status
    confidence: Confidence
    evidence: dict[str, Any]
    scope: str
    impact: str
    next_step: str


class DeviceDiagnosticReport(BaseModel):
    """GET /api/diagnostics/devices/{device_id}."""

    device_id: str
    collected_at: datetime
    findings: list[Finding]


def _f(
    id: str,
    title: str,
    code: str,
    status: Status,
    confidence: Confidence,
    evidence: dict[str, Any],
    impact: str,
    next_step: str,
    scope: str = "this speaker",
) -> Finding:
    return Finding(
        id=id,
        code=code,
        title=title,
        status=status,
        confidence=confidence,
        evidence=evidence,
        scope=scope,
        impact=impact,
        next_step=next_step,
    )


def _origin(url: str) -> str:
    """scheme://host:port of *url* (lower-case) for comparing service targets."""
    parts = urlsplit(url.strip())
    port = parts.port or (443 if parts.scheme == "https" else 80)
    return f"{parts.scheme}://{(parts.hostname or '').lower()}:{port}"


def _parse_info(root: Any) -> dict[str, str]:
    version = ""
    for component in root.iter("component"):
        if component.findtext("componentCategory") == "SCM":
            version = (component.findtext("softwareVersion") or "").split(" ")[0]
    return {
        "device_id": root.get("deviceID", ""),
        "firmware": version,
        "marge_url": (root.findtext("margeURL") or "").strip(),
        "account": (root.findtext("margeAccountUUID") or "").strip(),
    }


class DiagnosticsService:
    """Builds a device's diagnostic report from reads only."""

    def __init__(
        self,
        device_repo,
        state_manager: DeviceStateManager,
        oct_base_url: str,
        timeout: float = _INFO_TIMEOUT,
        marge=None,
    ) -> None:
        self._device_repo = device_repo
        self._marge = marge  # MargeService: /full callers OCT could not match (GAP-09)
        self._state_manager = state_manager
        self._oct_base_url = oct_base_url
        self._timeout = timeout

    async def _read(self, ip: str, path: str) -> tuple[Any | None, str]:
        """Parsed XML root of a speaker read, or ``(None, reason)``."""
        url = f"http://{ip}:{SOUNDTOUCH_HTTP_PORT}{path}"  # NOSONAR - speakers serve HTTP only
        try:
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                response = await client.get(url)
            if response.status_code != 200:
                return None, f"HTTP {response.status_code}"
            return ET.fromstring(response.text), ""
        except (httpx.HTTPError, ET.ParseError) as exc:
            return None, type(exc).__name__

    async def _read_info(self, ip: str) -> tuple[dict[str, str] | None, str]:
        root, error = await self._read(ip, "/info")
        return (_parse_info(root) if root is not None else None), error

    async def device_report(self, device_id: str) -> DeviceDiagnosticReport:
        """Diagnose *device_id*; raises ``LookupError`` for an unknown device."""
        device = await self._device_repo.get_by_device_id(device_id)
        if device is None:
            raise LookupError(device_id)

        info, error = await self._read_info(device.ip)
        findings = [self._reachability(device, info, error)]
        marge_url = info["marge_url"] if info else ""
        points_here = bool(marge_url) and await points_at_this_oct(marge_url)
        findings += self._from_info(device, info, points_here)
        if info is not None:
            findings += [
                self._network((await self._read(device.ip, "/networkInfo"))[0]),
                self._services(
                    (await self._read(device.ip, "/serviceAvailability"))[0]
                ),
                self._language(
                    (await self._read(device.ip, "/language"))[0],
                    (await self._read(device.ip, "/setup"))[0],
                ),
            ]
        findings.append(self._live_connection(device_id))
        findings.append(self._capabilities(device))
        last_error = self._state_manager.last_error(device_id)
        if last_error is not None:
            findings.append(self._device_error(last_error))
        unmatched = self._marge.unmatched_caller(device.ip) if self._marge else None
        if unmatched:
            findings.append(self._unmatched_sync(unmatched))
        return DeviceDiagnosticReport(
            device_id=device_id, collected_at=datetime.now(UTC), findings=findings
        )

    async def set_language(
        self, device_id: str, ui_language: str | None
    ) -> LanguageResult:
        """Give a speaker without a language (0) the UI language; a set one is kept.

        Raises ``LookupError`` for an unknown device.
        """
        device = await self._device_repo.get_by_device_id(device_id)
        if device is None:
            raise LookupError(device_id)
        return await ensure_sys_language(device.ip, ui_language)

    def _reachability(self, device, info, error: str) -> Finding:
        if info is not None:
            return _f(
                "speaker_reachable",
                "The speaker answers",
                "reachable.ok",
                "ok",
                "verified",
                {"ip": device.ip},
                _NO_IMPACT,
                _NOTHING_TO_DO,
            )
        return _f(
            "speaker_reachable",
            "The speaker does not answer right now",
            "reachable.no_answer",
            "warning",
            "verified",
            {"ip": device.ip, "error": error},
            "Controls and status for this speaker are unavailable until it answers.",
            "Check that the speaker has power and is on the network; a speaker in "
            "standby still answers. If its address changed, run discovery again.",
        )

    def _from_info(
        self, device, info: dict[str, str] | None, points_here: bool
    ) -> list[Finding]:
        if info is None:
            return [
                _f(
                    fid,
                    title,
                    code,
                    "unknown",
                    "unknown",
                    {},
                    _NOT_KNOWN,
                    _UNKNOWN_STEP,
                )
                for fid, title, code in (
                    (
                        "device_identity",
                        "Speaker identity not checked",
                        "identity.unknown",
                    ),
                    ("firmware", "Firmware version not read", "firmware.unknown"),
                    ("marge_target", "Service target not read", "marge.unknown"),
                    ("account", "Account not read", "account.unknown"),
                )
            ]
        return [
            self._identity(device, info),
            self._firmware(info),
            self._marge_target(info, points_here),
            self._account(device, info),
        ]

    def _identity(self, device, info) -> Finding:
        observed = info["device_id"]
        if observed == device.device_id:
            return _f(
                "device_identity",
                "The speaker at this address is the expected one",
                "identity.ok",
                "ok",
                "verified",
                {"observed": observed},
                _NO_IMPACT,
                _NOTHING_TO_DO,
            )
        return _f(
            "device_identity",
            "Another speaker answers at this address",
            "identity.other_speaker",
            "problem",
            "verified",
            {"expected": device.device_id, "observed": observed},
            "Commands for this speaker would reach a different speaker.",
            "Run discovery again so OCT learns the current addresses.",
        )

    def _firmware(self, info) -> Finding:
        return _f(
            "firmware",
            "Firmware version",
            "firmware.ok",
            "ok",
            "verified",
            {"version": info["firmware"]},
            _NO_IMPACT,
            "Nothing to do; OCT never installs firmware on its own.",
        )

    def _marge_target(self, info, points_here: bool) -> Finding:
        observed, expected = info["marge_url"], self._oct_base_url
        evidence = {"observed": observed, "expected": expected}
        host = (urlsplit(observed).hostname or "").lower()
        if not host:
            # GAP-01: BoseApp exits at boot without a usable service address (reboot loop)
            return _f(
                "marge_target",
                "The speaker has no usable service address",
                "marge.missing",
                "problem",
                "verified",
                evidence,
                "After its next restart the speaker may restart again and again.",
                "Do not restart the speaker; run the restore or the setup wizard first.",
            )
        if any(host == h or host.endswith("." + h) for h in _BOSE_CLOUD_HOSTS):
            return _f(
                "marge_target",
                "The speaker still uses the Bose cloud",
                "marge.bose_cloud",
                "problem",
                "verified",
                evidence,
                "Presets, recents and the account are not served by OCT.",
                "Run the setup wizard for this speaker.",
            )
        if observed and (points_here or _origin(observed) == _origin(expected)):
            return _f(
                "marge_target",
                "The speaker uses this OCT",
                "marge.ok",
                "ok",
                "verified",
                evidence,
                _NO_IMPACT,
                _NOTHING_TO_DO,
            )
        return _f(
            "marge_target",
            "The speaker uses a different OCT address",
            "marge.other_host",
            "warning",
            "inferred",
            evidence,
            "If that address is not this OCT, presets and recents go elsewhere.",
            "If OCT moved, run the setup wizard again; if the address is another name "
            "for this OCT, nothing needs to be done.",
        )

    def _account(self, device, info) -> Finding:
        observed, stored = info["account"], device.marge_account_uuid or ""
        evidence = {"observed": observed, "stored": stored}
        if not observed:
            return _f(
                "account",
                "The speaker is not paired with an account",
                "account.not_paired",
                "warning",
                "verified",
                evidence,
                "Presets and recents are not kept by OCT for this speaker.",
                "Finish the setup wizard (account pairing step).",
            )
        if stored and observed != stored:
            return _f(
                "account",
                "The speaker reports a different account than OCT stored",
                "account.mismatch",
                "warning",
                "verified",
                evidence,
                "OCT may serve another account's presets to this speaker.",
                "Run the setup wizard again so speaker and OCT agree.",
            )
        return _f(
            "account",
            "The speaker is paired",
            "account.ok",
            "ok",
            "verified",
            evidence,
            _NO_IMPACT,
            _NOTHING_TO_DO,
        )

    def _unmatched_sync(self, record: dict[str, Any]) -> Finding:
        return _f(
            "marge_sync",
            "OCT cannot match this speaker's account sync",
            "marge_sync.unmatched",
            "problem",
            "verified",
            dict(record),
            "The speaker cannot load its presets and recents from OCT and retries "
            "every minute.",
            "Run the setup wizard again for this speaker so OCT knows its account.",
        )

    def _network(self, root: Any | None) -> Finding:
        """Link and Wi-Fi signal of the connected interface (no SSID, MAC or IP)."""
        connected = None
        if root is not None:
            connected = next(
                (
                    i
                    for i in root.iter("interface")
                    if i.get("state", "").endswith("_CONNECTED")
                ),
                None,
            )
        if connected is None:
            return _f(
                "network",
                "Network link not read",
                "network.unknown",
                "unknown",
                "unknown",
                {},
                _NOT_KNOWN,
                _UNKNOWN_STEP,
            )
        evidence = {
            "state": connected.get("state", ""),
            "signal": connected.get("signal", ""),
        }
        if evidence["signal"] in ("POOR_SIGNAL", "MARGINAL_SIGNAL"):
            return _f(
                "network",
                "The speaker's Wi-Fi signal is weak",
                "network.weak",
                "warning",
                "verified",
                evidence,
                "Playback may stutter or the speaker may drop off the network.",
                "Move the speaker or the router closer, or add a repeater.",
            )
        return _f(
            "network",
            "The speaker's network link is fine",
            "network.ok",
            "ok",
            "verified",
            evidence,
            _NO_IMPACT,
            _NOTHING_TO_DO,
        )

    def _services(self, root: Any | None) -> Finding:
        """Services the speaker reports unavailable; internet radio is what OCT relies on."""
        if root is None:
            return _f(
                "services",
                "Service availability not read",
                "services.unknown",
                "unknown",
                "unknown",
                {},
                _NOT_KNOWN,
                _UNKNOWN_STEP,
            )
        unavailable = [
            s.get("type", "")
            for s in root.iter("service")
            if s.get("isAvailable") == "false"
        ]
        evidence = {"unavailable": unavailable}
        if "LOCAL_INTERNET_RADIO" in unavailable:
            return _f(
                "services",
                "The speaker reports internet radio as unavailable",
                "services.radio_unavailable",
                "warning",
                "verified",
                evidence,
                "Radio presets served by OCT cannot play.",
                "Check the speaker's internet connection, then restart it.",
            )
        return _f(
            "services",
            "Internet radio is available on the speaker",
            "services.ok",
            "ok",
            "verified",
            evidence,
            _NO_IMPACT,
            _NOTHING_TO_DO,
        )

    def _language(self, language: Any | None, setup: Any | None) -> Finding:
        """sysLanguage 0 (systemstate SETUP_LANG_NOT_SET): the firmware treats the speaker as
        not set up and wakes it into the SETUP source (Milestone 14)."""
        value = (language.text or "").strip() if language is not None else ""
        system_state = setup.get("systemstate", "") if setup is not None else ""
        if not value.isdigit() and not system_state:
            return _f(
                "language",
                "Speaker language not read",
                "language.unknown",
                "unknown",
                "unknown",
                {},
                _NOT_KNOWN,
                _UNKNOWN_STEP,
            )
        evidence = {
            "language": int(value) if value.isdigit() else None,
            "system_state": system_state,
        }
        if value == "0" or system_state == "SETUP_LANG_NOT_SET":
            return _f(
                "language",
                "The speaker's language is not set",
                "language.not_set",
                "problem",
                "verified",
                evidence,
                "The speaker counts as not set up: after standby it wakes into setup mode "
                "instead of its last source.",
                "Set the speaker's language here; OCT never changes a language that is set.",
            )
        return _f(
            "language",
            "The speaker's language is set",
            "language.ok",
            "ok",
            "verified",
            evidence,
            _NO_IMPACT,
            _NOTHING_TO_DO,
        )

    def _device_error(self, event: Any) -> Finding:
        return _f(
            "device_error",
            "The speaker reported an error",
            "device_error.reported",
            "warning",
            "verified",
            {
                "code": event.error_code,
                "name": event.error_name,
                "severity": event.error_severity,
                "at": event.timestamp.isoformat(),
            },
            "The last playback or source action may have failed.",
            "Try the action again; if the same error repeats, export this report.",
        )

    def _live_connection(self, device_id: str) -> Finding:
        state = self._state_manager.get_state(device_id)
        value = state.connection_state if state else ConnectionState.DISCONNECTED
        evidence = {"connection_state": value.value}
        if value == ConnectionState.CONNECTED:
            return _f(
                "live_connection",
                "Live updates are connected",
                "live.ok",
                "ok",
                "verified",
                evidence,
                _NO_IMPACT,
                _NOTHING_TO_DO,
            )
        if value in (ConnectionState.RECONNECTING, ConnectionState.FAILED):
            return _f(
                "live_connection",
                "Live updates are interrupted",
                "live.interrupted",
                "warning",
                "verified",
                evidence,
                "Changes made on the speaker appear in OCT only after it reconnects.",
                "OCT reconnects by itself; check the speaker's network if it persists.",
            )
        return _f(
            "live_connection",
            "No live connection yet",
            "live.none",
            "unknown",
            "unknown",
            evidence,
            _NOT_KNOWN,
            "OCT connects after the next discovery or restart.",
        )

    def _capabilities(self, device) -> Finding:
        listed = (device.capabilities or {}).get("listed_sources")
        if listed is None:
            return _f(
                "capabilities",
                "Source list not recorded yet",
                "capabilities.unrecorded",
                "unknown",
                "unknown",
                {},
                "Every source key is shown, also ones this speaker may not have.",
                "Run discovery again to record the speaker's sources.",
            )
        return _f(
            "capabilities",
            "Source list recorded",
            "capabilities.ok",
            "ok",
            "verified",
            {"listed_sources": list(listed)},
            _NO_IMPACT,
            _NOTHING_TO_DO,
        )


_IPV4 = re.compile(r"\b(\d{1,3})\.\d{1,3}\.\d{1,3}\.(\d{1,3})\b")
# A speaker's deviceID is its MAC address: keep the last four characters to tell speakers apart
_MAC = re.compile(r"\b[0-9A-Fa-f]{8}([0-9A-Fa-f]{4})\b")
_SECRET_KEYS = ("token", "password", "secret", "key", "ssid", "psk", "credential")


def _redact_text(value: str) -> str:
    value = value.split("?", 1)[0]  # query strings may carry tokens
    value = _IPV4.sub(r"\1.x.x.\2", value)
    value = _MAC.sub(r"********\1", value)
    return value[:_MAX_EVIDENCE_CHARS]


def _redact(value: Any, key: str = "") -> Any:
    if any(word in key.lower() for word in _SECRET_KEYS):
        return "[redacted]"
    if key in ("observed", "stored") and isinstance(value, str) and value.isdigit():
        return "[account]"
    if isinstance(value, dict):
        return {k: _redact(v, k) for k, v in value.items()}
    if isinstance(value, list):
        return [_redact(v, key) for v in value]
    if isinstance(value, str):
        return _redact_text(value)
    return value


def redact_report(report: DeviceDiagnosticReport) -> dict[str, Any]:
    """The report for sharing: addresses masked, accounts and secrets removed, bounded."""
    data = _redact(report.model_dump(mode="json"))
    while len(json.dumps(data).encode()) > MAX_EXPORT_BYTES and data["findings"]:
        data["findings"].pop()  # shortcut: drops the last findings; reports are ~3 KB
    return data
