"""Hardware check for the ONE test speaker: OCT's mDNS discovery finds it (GAP-22, re-test T44).

Sends OCT's mDNS query on the LAN interface (OCT_DISCOVERY_INTERFACE, optional) and only reads
the answers; no request goes to any speaker but the test speaker's own /info (OCT_HW_SPEAKER_IP,
no default). Prints the number of answering speakers and the test speaker's entry only.
Never used by OCT itself, never in CI. Run from apps/backend:

  python scripts/hw_mdns.py
"""

import asyncio
import os
import pathlib
import re
import sys
import urllib.request

# Import OCT from this checkout, never from another installed copy
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from opencloudtouch.devices.discovery.mdns import MdnsDiscovery  # noqa: E402


def main() -> int:
    ip = os.environ["OCT_HW_SPEAKER_IP"]
    info = (
        urllib.request.urlopen(f"http://{ip}:8090/info", timeout=5).read().decode()
    )  # noqa: S310
    device_id = re.search(r'deviceID="([0-9A-F]{12})"', info).group(1)
    found = asyncio.run(
        MdnsDiscovery(
            timeout=3, interface=os.environ.get("OCT_DISCOVERY_INTERFACE")
        ).discover()
    )
    entry = found.get(device_id)
    print(f"speakers answering: {len(found)}; test speaker {device_id}: {entry}")
    if entry is None or entry["ip"] != ip:
        print("FAIL: the test speaker is missing or has another address")
        return 1
    print("OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
