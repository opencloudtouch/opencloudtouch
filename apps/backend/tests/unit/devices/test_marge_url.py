"""speaker_not_set_up: a refused play reads the speaker's margeURL once."""

import httpx
import pytest
import respx

from opencloudtouch.core.config import get_config
from opencloudtouch.devices.marge_url import speaker_not_set_up
from opencloudtouch.discovery import SOUNDTOUCH_HTTP_PORT

IP = "192.0.2.50"
INFO = f"http://{IP}:{SOUNDTOUCH_HTTP_PORT}/info"


def _info(marge: str | None) -> str:
    inner = f"<margeURL>{marge}</margeURL>" if marge is not None else ""
    return f'<info deviceID="AABBCC112233">{inner}</info>'


@pytest.fixture
def real_mode(monkeypatch):
    monkeypatch.delenv("OCT_MOCK_MODE", raising=False)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("marge", "expected"),
    [
        ("https://streaming.bose.com", True),
        (None, True),
        (f"http://content.api.bose.io:{get_config().port}", False),
    ],
)
async def test_reads_the_margeurl(real_mode, marge, expected):
    with respx.mock:
        respx.get(INFO).respond(200, text=_info(marge))
        assert await speaker_not_set_up(IP) is expected


@pytest.mark.asyncio
async def test_unreachable_info_is_not_flagged(real_mode):
    with respx.mock:
        respx.get(INFO).mock(side_effect=httpx.ConnectError("down"))
        assert await speaker_not_set_up(IP) is False


@pytest.mark.asyncio
async def test_mock_mode_never_reads_the_speaker(monkeypatch):
    monkeypatch.setenv("OCT_MOCK_MODE", "true")
    with respx.mock:
        route = respx.get(INFO)
        assert await speaker_not_set_up(IP) is False
        assert not route.called
