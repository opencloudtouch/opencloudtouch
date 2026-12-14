"""Stable speaker identity.

The deviceID (12 upper-case hex digits, MAC-shaped) is the speaker's identity: it equals /info
``deviceID``, the mDNS TXT ``MAC``, the UPnP ``serialNumber`` and the UDN suffix (pkg-02,
verified on 15 units). It is NOT the Wi-Fi MAC, so it must never be used for ARP or
Wake-on-LAN (GAP-24). IP address and friendly name are attributes, not identity.
"""

import re
from dataclasses import dataclass

_DEVICE_ID = re.compile(r"[0-9A-F]{12}")
# Raw form as the speaker sends it, or the canonical MAC notation in pairs (user input).
_ACCEPTED = re.compile(r"[0-9A-Fa-f]{12}|(?:[0-9A-Fa-f]{2}[:\-]){5}[0-9A-Fa-f]{2}")
# The two prefixes by which the Bose app recognises a speaker, of any model (GAP-28).
# Firmware constants, not valid hex UUIDs (they contain the letter O).
SPEAKER_UUID = re.compile(
    r"(?:BO5EBO5E-F00D|FEEDBO5E-5AFE)-F00D-FEED-([0-9A-Fa-f]{12})(?![0-9A-Fa-f])"
)


@dataclass(frozen=True)
class DeviceIdentity:
    device_id: str

    def __post_init__(self) -> None:
        if not _DEVICE_ID.fullmatch(self.device_id):
            raise ValueError("device_id must be 12 upper-case hex digits")

    @classmethod
    def parse(cls, raw: str) -> "DeviceIdentity":
        """From /info deviceID, mDNS TXT MAC or UPnP serialNumber (separators/case tolerated)."""
        value = raw.strip()
        if not _ACCEPTED.fullmatch(value):
            raise ValueError("not a SoundTouch deviceID")
        return cls(value.replace(":", "").replace("-", "").upper())

    @classmethod
    def from_udn(cls, udn: str) -> "DeviceIdentity":
        match = SPEAKER_UUID.fullmatch(udn.removeprefix("uuid:"))
        if not match:
            raise ValueError("UDN does not carry the SoundTouch device prefix")
        return cls.parse(match.group(1))
