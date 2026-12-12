"""
SSDP Discovery for Bose SoundTouch devices.

Uses SSDP (Simple Service Discovery Protocol) over UPnP instead of mDNS/Zeroconf
to avoid port conflicts with system services like avahi-daemon.

Bose SoundTouch devices announce themselves via SSDP on port 1900.
"""

import asyncio
import logging
import socket
import time
from typing import Dict, Optional
from xml.etree.ElementTree import Element

import httpx
from defusedxml.ElementTree import fromstring as parse_xml_string

from opencloudtouch.discovery import SOUNDTOUCH_WEBSERVER_PORT
from opencloudtouch.oct_core.identity import DeviceIdentity

logger = logging.getLogger(__name__)


class SSDPDiscovery:
    """
    SSDP-based discovery for Bose SoundTouch devices.

    Uses M-SEARCH multicast to discover UPnP devices, then filters
    for Bose SoundTouch devices by parsing their description XML.
    """

    SSDP_MULTICAST_ADDR = "239.255.255.250"  # NOSONAR - UPnP SSDP multicast group
    SSDP_PORT = 1900
    # One reply per speaker (ssdp:all gives seven); other renderers are filtered later
    DEFAULT_SEARCH_TARGET = "urn:schemas-upnp-org:device:MediaRenderer:1"
    MX_DELAY = 2  # Max delay for device responses (seconds)
    SEND_AT = (0.0, 0.5, 1.0)  # repeated searches survive UDP loss (GAP-26)

    def __init__(
        self,
        timeout: int = 10,
        search_target: str = DEFAULT_SEARCH_TARGET,
        interface: str | None = None,
    ):
        """
        Initialize SSDP discovery.

        Args:
            timeout: Discovery timeout in seconds
            search_target: SSDP search target (defaults to MediaRenderer:1)
            interface: IPv4 address of the LAN interface to send from (GAP-39);
                ``None`` leaves the choice to the routing table
        """
        self.timeout = timeout
        self.search_target = search_target
        self.interface = interface

    async def discover(self) -> Dict[str, Dict[str, str]]:
        """
        Discover Bose SoundTouch devices on the network via SSDP.

        Returns:
            Dict mapping deviceIDs (not network MACs) to device info:
            {
                "DEVICE_ID": {
                    "ip": "192.168.1.100",
                    "device_id": "DEVICE_ID",
                    "name": "Living Room",
                    "model": "SoundTouch 20"
                }
            }
        """
        logger.info("Starting SSDP discovery (timeout: %ds)", self.timeout)

        try:
            # Run SSDP M-SEARCH in thread (blocking I/O)
            locations = await self.search_locations()

            # Fetch and parse device descriptions
            devices = await self._fetch_device_descriptions(locations)

            logger.info("SSDP discovery found %d Bose device(s)", len(devices))
            return devices

        except Exception:
            logger.exception("SSDP discovery failed")
            return {}

    async def search_locations(self) -> list[str]:
        """Return SSDP LOCATION URLs without device-specific filtering."""
        return await asyncio.to_thread(self._ssdp_msearch)

    def _ssdp_msearch(self) -> list[str]:
        """
        Send SSDP M-SEARCH multicast and collect device location URLs.

        Speakers answer by unicast to the sending port (pkg-02 C.1), so the search uses
        an ephemeral port and joins no group: it never competes for UDP 1900 (GAP-23).

        Returns:
            List of device description URLs (e.g., http://192.168.1.100:8090/device.xml)
        """
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
        if self.interface:
            sock.setsockopt(
                socket.IPPROTO_IP,
                socket.IP_MULTICAST_IF,
                socket.inet_aton(self.interface),
            )
        # No bind: the first sendto picks the ephemeral port the answers come back to

        # Wall-clock deadline: ensures loop exits after exactly self.timeout seconds
        # regardless of continuous data flow from many UPnP devices.
        # socket.settimeout alone is NOT sufficient: it only catches silence gaps,
        # but in networks with 40+ UPnP devices, data flows continuously and
        # the loop never exits.
        start = time.monotonic()
        deadline = start + self.timeout

        # M-SEARCH message
        msg = (
            f"M-SEARCH * HTTP/1.1\r\n"
            f"HOST: {self.SSDP_MULTICAST_ADDR}:{self.SSDP_PORT}\r\n"
            f'MAN: "ssdp:discover"\r\n'
            f"MX: {self.MX_DELAY}\r\n"
            f"ST: {self.search_target}\r\n"
            f"\r\n"
        ).encode("utf-8")

        locations = set()

        pending = list(self.SEND_AT)
        try:
            # Collect responses until wall-clock deadline, repeating the search on schedule
            # Short polling intervals (0.1s) so we check deadline frequently
            while time.monotonic() < deadline:
                if pending and time.monotonic() - start >= pending[0]:
                    pending.pop(0)
                    try:
                        sock.sendto(msg, (self.SSDP_MULTICAST_ADDR, self.SSDP_PORT))
                        logger.debug("Sent SSDP M-SEARCH multicast")
                    except OSError:
                        logger.exception("Failed to send SSDP M-SEARCH")
                        return []
                remaining = deadline - time.monotonic()
                sock.settimeout(min(remaining, 0.1))  # poll every 100ms max
                try:
                    data, _ = sock.recvfrom(8192)
                    response = data.decode("utf-8", errors="ignore")

                    # Extract LOCATION header
                    location = self._parse_location(response)
                    if location and location not in locations:
                        locations.add(location)
                        logger.debug("Found SSDP device at %s", location)

                except socket.timeout:
                    continue  # Check deadline again
                except Exception as e:
                    logger.debug("Error receiving SSDP response: %s", e)
                    break

        finally:
            sock.close()

        logger.info("SSDP M-SEARCH found %d device(s)", len(locations))
        return list(locations)

    def _parse_location(self, response: str) -> Optional[str]:
        """
        Parse LOCATION header from SSDP response.

        Args:
            response: Raw SSDP HTTP response

        Returns:
            Location URL or None
        """
        for line in response.split("\r\n"):
            if line.lower().startswith("location:"):
                return line.split(":", 1)[1].strip()
        return None

    async def _fetch_device_descriptions(
        self, locations: list[str]
    ) -> Dict[str, Dict[str, str]]:
        """
        Fetch and parse device description XMLs, filter for Bose devices.

        Args:
            locations: List of device description URLs

        Returns:
            Dict of Bose devices by MAC address
        """
        devices = {}

        # Pre-filter: Only fetch Bose SoundTouch device URLs
        # Bose devices use the WebServer port and have characteristic BO5EBO5E UUID pattern
        # This avoids fetching XMLs from non-Bose devices (routers, printers, etc.)
        bose_port = f":{SOUNDTOUCH_WEBSERVER_PORT}/"
        bose_locations = [
            loc for loc in locations if bose_port in loc and "BO5EBO5E" in loc
        ]

        if not bose_locations:
            logger.info(
                "No Bose device URLs found in %d SSDP response(s)",
                len(locations),
            )
            return {}

        logger.info(
            "Pre-filtered to %d Bose device(s) from %d total SSDP response(s)",
            len(bose_locations),
            len(locations),
        )

        # Use higher connection limit to parallelize more aggressively
        # Reduce timeout from 5s to 2s (non-Bose devices don't need to be slow)
        async with httpx.AsyncClient(
            timeout=2.0,
            limits=httpx.Limits(max_connections=200, max_keepalive_connections=50),
        ) as client:
            tasks = [
                self._fetch_and_parse_device(client, loc) for loc in bose_locations
            ]
            results = await asyncio.gather(*tasks, return_exceptions=True)

            for result in results:
                if isinstance(result, dict) and result:
                    devices[result["device_id"]] = result

        return devices

    async def _fetch_and_parse_device(
        self, client: httpx.AsyncClient, location: str
    ) -> Optional[Dict[str, str]]:
        """
        Fetch device description XML and parse Bose SoundTouch info.

        Args:
            client: HTTP client
            location: Device description URL

        Returns:
            Device info dict or None if not a Bose device
        """
        try:
            response = await client.get(location)
            response.raise_for_status()

            # Parse XML securely using defusedxml
            root = parse_xml_string(response.text)

            # Check if it's a Bose device
            manufacturer = self._find_xml_text(root, ".//manufacturer")
            if not manufacturer or "bose" not in manufacturer.lower():
                return None

            # Extract device info
            friendly_name = (
                self._find_xml_text(root, ".//friendlyName") or "Unknown Bose Device"
            )
            model_name = self._find_xml_text(root, ".//modelName") or "Unknown Model"
            serial = self._find_xml_text(root, ".//serialNumber") or ""

            # Extract IP from location URL
            ip = self._extract_ip_from_url(location)
            if not ip:
                return None

            # serialNumber is the deviceID, not the Wi-Fi MAC: never use it for ARP/WoL (GAP-24)
            try:
                identity = DeviceIdentity.parse(serial)
            except ValueError:
                logger.debug("Not a SoundTouch deviceID at %s", location)
                return None

            logger.info(
                "Found Bose device: %s (%s) at %s", friendly_name, model_name, ip
            )

            return {
                "ip": ip,
                "device_id": identity.device_id,
                "name": friendly_name,
                "model": model_name,
            }

        except Exception as e:
            logger.debug("Failed to parse device at %s: %s", location, e)
            return None

    def _find_xml_text(self, root: Element, path: str) -> Optional[str]:
        """
        Find XML element text with proper namespace handling.

        Extracts namespace from root element and uses it for XPath queries.
        Falls back to namespace-agnostic search if no namespace is found.

        Args:
            root: XML root element
            path: XPath to element (e.g., ".//manufacturer")

        Returns:
            Element text or None
        """
        # Extract namespace from root tag (e.g., {urn:schemas-upnp-org:device-1-0})
        namespace = None
        if root.tag.startswith("{"):
            namespace = root.tag[1 : root.tag.index("}")]

        # Build proper XPath with namespace
        if namespace and path.startswith(".//"):
            tag_name = path[3:]  # Remove ".//"
            # Use namespace map for proper XPath query
            namespaces = {"ns": namespace}
            elem = root.find(f".//ns:{tag_name}", namespaces)
            if elem is not None and elem.text:
                return elem.text.strip()

        # Fallback: Try without namespace (for non-namespaced XML)
        elem = root.find(path)
        if elem is not None and elem.text:
            return elem.text.strip()

        return None

    def _extract_ip_from_url(self, url: str) -> Optional[str]:
        """
        Extract IP address from URL.

        Args:
            url: URL like http://192.168.1.100:8090/device.xml

        Returns:
            IP address or None
        """
        try:
            # Parse URL: http://IP:PORT/path
            parts = url.split("://")[1].split(":")[0]
            return parts
        except Exception:
            return None
