"""Unit tests for marge account sync endpoints."""

from unittest.mock import MagicMock

import pytest



class TestMargeXMLBuilder:
    """Unit tests for XML building functions."""

    def test_build_preset_xml(self):
        """Test building preset XML from model."""
        from opencloudtouch.marge.xml_builder import build_preset_xml

        # Arrange
        mock_preset = MagicMock()
        mock_preset.slot = 1
        mock_preset.source = "TUNEIN"
        mock_preset.location = "/v1/playback/station/s33828"
        mock_preset.name = "Test Station"
        mock_preset.image_url = "https://example.com/logo.png"
        mock_preset.created_at.timestamp.return_value = 1234567890
        mock_preset.updated_at.timestamp.return_value = 1234567890

        # Act
        xml_elem = build_preset_xml(mock_preset)

        # Assert
        assert xml_elem.tag == "preset"
        assert xml_elem.get("id") == "1"

        content_item = xml_elem.find("ContentItem")
        assert content_item.get("source") == "TUNEIN"
        assert content_item.get("location") == "/v1/playback/station/s33828"

    def test_build_sources_xml(self):
        """Test building sources XML."""
        from opencloudtouch.marge.xml_builder import build_sources_xml

        # Act
        xml_elem = build_sources_xml()

        # Assert
        assert xml_elem.tag == "sources"
        sources = list(xml_elem.findall("source"))
        assert len(sources) > 0

        # Should have TUNEIN
        tunein = next((s for s in sources if s.get("source") == "TUNEIN"), None)
        assert tunein is not None


class TestResolveByClientIp:
    """Several devices share one account; the caller is matched by IP."""

    @staticmethod
    def _service(devices):
        from unittest.mock import AsyncMock, MagicMock

        from opencloudtouch.marge.service import MargeService

        repo = MagicMock()
        repo.get_all_by_account_uuid = AsyncMock(return_value=devices)
        return MargeService(MagicMock(), MagicMock(), device_repo=repo)

    @pytest.mark.asyncio
    async def test_matches_only_the_calling_ip(self):
        from types import SimpleNamespace as D

        svc = self._service(
            [D(device_id="A", ip="192.0.2.1"), D(device_id="B", ip="192.0.2.2")]
        )
        assert await svc.resolve_device_id_for_account("acc", "192.0.2.2") == "B"

    @pytest.mark.asyncio
    async def test_unknown_ip_or_empty_account_matches_nothing(self):
        from types import SimpleNamespace as D

        svc = self._service([D(device_id="A", ip="192.0.2.1")])
        assert await svc.resolve_device_id_for_account("acc", "192.0.2.9") is None
        assert await self._service([]).resolve_device_id_for_account("acc", "x") is None
