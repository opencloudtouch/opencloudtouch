"""DeviceIdentity: the speaker's deviceID is the stable identity (pkg-02, verified on 15 units).

It equals /info deviceID, mDNS TXT MAC, UPnP serialNumber and the UDN suffix; it is not the
Wi-Fi MAC, not the product serial, not the IP and not the (user-renamable) name.
"""

import ast
from pathlib import Path

import pytest

from opencloudtouch.oct_core.identity import DeviceIdentity

DEVICE_ID = "A0B1C2D3E4F5"


@pytest.mark.parametrize(
    "raw",
    [
        "A0B1C2D3E4F5",
        "a0b1c2d3e4f5",
        "A0:B1:C2:D3:E4:F5",
        "a0-b1-c2-d3-e4-f5",
        " A0B1C2D3E4F5 ",
    ],
)
def test_parse_normalizes_to_upper_hex_without_separators(raw: str) -> None:
    assert DeviceIdentity.parse(raw).device_id == DEVICE_ID


@pytest.mark.parametrize(
    "raw", ["", "A0B1C2D3E4", "A0B1C2D3E4F5A6", "G0B1C2D3E4F5", "A0B1:C2D3E4F5:"]
)
def test_parse_rejects_values_that_are_not_twelve_hex_digits(raw: str) -> None:
    with pytest.raises(ValueError):
        DeviceIdentity.parse(raw)


@pytest.mark.parametrize("prefix", ["BO5EBO5E-F00D", "FEEDBO5E-5AFE"])
def test_from_udn_takes_the_firmware_suffix(prefix: str) -> None:
    udn = f"uuid:{prefix}-F00D-FEED-{DEVICE_ID}"
    assert DeviceIdentity.from_udn(udn).device_id == DEVICE_ID


@pytest.mark.parametrize(
    "udn", ["", "uuid:", "not-a-udn", f"uuid:12345678-0000-0000-0000-{DEVICE_ID}X"]
)
def test_from_udn_rejects_unexpected_shapes(udn: str) -> None:
    with pytest.raises(ValueError):
        DeviceIdentity.from_udn(udn)


def test_all_sources_reconcile_to_one_identity() -> None:
    """mDNS TXT MAC, UPnP serialNumber, UDN and /info deviceID name the same speaker."""
    sources = {
        DeviceIdentity.parse("a0b1c2d3e4f5"),  # mDNS TXT MAC
        DeviceIdentity.parse(DEVICE_ID),  # UPnP serialNumber / /info deviceID
        DeviceIdentity.from_udn(f"uuid:BO5EBO5E-F00D-F00D-FEED-{DEVICE_ID}"),
    }
    assert sources == {DeviceIdentity(DEVICE_ID)}


def test_identity_is_immutable_and_hashable() -> None:
    identity = DeviceIdentity.parse(DEVICE_ID)
    with pytest.raises(AttributeError):
        identity.device_id = "000000000000"  # type: ignore[misc]
    assert {identity: "ok"}[DeviceIdentity(DEVICE_ID)] == "ok"


def test_direct_construction_is_validated() -> None:
    with pytest.raises(ValueError):
        DeviceIdentity("a0:b1:c2:d3:e4:f5")


def test_oct_core_stays_framework_free() -> None:
    """ADR-010: OCT Core holds no routes, UI or web framework."""
    package = Path(__file__).parents[3] / "src" / "opencloudtouch" / "oct_core"
    forbidden = {"fastapi", "starlette", "uvicorn", "pydantic"}
    for source in package.rglob("*.py"):
        for node in ast.walk(ast.parse(source.read_text(encoding="utf-8"))):
            if isinstance(node, ast.Import):
                names = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom) and node.module:
                names = [node.module]
            else:
                continue
            for name in names:
                assert (
                    name.split(".")[0] not in forbidden
                ), f"{source.name} imports {name}"
