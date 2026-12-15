"""Wizard route tests never reach a speaker: the language step is stubbed for all of them."""

from unittest.mock import AsyncMock, patch

import pytest

from opencloudtouch.setup.speaker_language import LanguageResult


@pytest.fixture(autouse=True)
def speaker_language():
    """The finalize step's language call; a test sets its result or reads its calls."""
    with patch(
        "opencloudtouch.setup.wizard.step8_finalize_verify.ensure_sys_language",
        new_callable=AsyncMock,
        return_value=LanguageResult(3),
    ) as mock:
        yield mock
