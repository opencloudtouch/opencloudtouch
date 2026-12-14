"""The speaker's system language: OCT sets it only when it is 0 (not set up)."""

import httpx
import pytest
import respx

from opencloudtouch.setup.speaker_language import (
    ensure_sys_language,
    sys_language_for,
)

_IP = "192.168.1.10"
_URL = f"http://{_IP}:8090/language"


def _lang(value: int) -> httpx.Response:
    return httpx.Response(
        200,
        text=f'<?xml version="1.0" encoding="UTF-8" ?><sysLanguage>{value}</sysLanguage>',
    )


@pytest.mark.parametrize(
    ("ui", "expected"),
    [
        ("de", 2),
        ("en", 3),
        ("es", 4),
        ("fr", 5),
        ("it", 6),
        ("nl", 7),
        ("sv", 8),
        ("ja", 9),
        ("pl", 19),
        ("pt", 20),
        ("de-AT", 2),
        ("PT-br", 20),
        ("zh", 3),
        ("", 3),
        (None, 3),
    ],
)
def test_ui_language_maps_to_the_firmware_code_with_english_as_fallback(ui, expected):
    assert sys_language_for(ui) == expected


@pytest.mark.asyncio
@respx.mock
async def test_a_set_language_is_never_overwritten():
    respx.get(_URL).mock(return_value=_lang(5))
    write = respx.post(_URL)

    result = await ensure_sys_language(_IP, "de")

    assert (result.value, result.changed, result.error) == (5, False, None)
    assert not write.called


@pytest.mark.asyncio
@respx.mock
async def test_language_0_is_set_to_the_ui_language_and_read_back():
    respx.get(_URL).mock(side_effect=[_lang(0), _lang(2)])
    write = respx.post(_URL).mock(
        return_value=httpx.Response(200, text="<status>/language</status>")
    )

    result = await ensure_sys_language(_IP, "de")

    assert (result.value, result.changed, result.error) == (2, True, None)
    assert write.calls.last.request.content == b"<sysLanguage>2</sysLanguage>"


@pytest.mark.asyncio
@respx.mock
async def test_a_write_the_speaker_did_not_keep_is_an_error():
    respx.get(_URL).mock(side_effect=[_lang(0), _lang(0)])
    respx.post(_URL).mock(return_value=httpx.Response(200))

    result = await ensure_sys_language(_IP, "en")

    assert result.changed is False
    assert result.value == 0
    assert "0" in result.error
    assert "3" in result.error


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "failure",
    [
        httpx.ConnectError("offline"),
        httpx.Response(500),
        httpx.Response(200, text="<broken"),
    ],
)
@respx.mock
async def test_an_unreadable_speaker_gives_an_error_and_no_write(failure):
    route = respx.get(_URL)
    if isinstance(failure, Exception):
        route.mock(side_effect=failure)
    else:
        route.mock(return_value=failure)
    write = respx.post(_URL)

    result = await ensure_sys_language(_IP, "de")

    assert (result.value, result.changed) == (None, False)
    assert result.error
    assert not write.called


@pytest.mark.asyncio
@respx.mock
async def test_a_refused_write_is_an_error():
    respx.get(_URL).mock(return_value=_lang(0))
    respx.post(_URL).mock(return_value=httpx.Response(400))

    result = await ensure_sys_language(_IP, "de")

    assert (result.value, result.changed) == (0, False)
    assert result.error
