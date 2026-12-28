"""Registry of machine-readable API error codes.

Codes are public contract: they are never renamed or removed after release
(enforced by ``tests/unit/core/test_error_codes.py``). Format:
``^[a-z][a-z0-9_]*$``, unique across the API, prefixed by domain when
feature-specific (for example ``mqtt_invalid_host``). Feature specs add their
constants here.
"""

import re

CODE_PATTERN = re.compile(r"^[a-z][a-z0-9_]*$")

DEVICE_NOT_FOUND = "device_not_found"
DEVICE_UNREACHABLE = "device_unreachable"
INTERNAL_ERROR = "internal_error"
NOT_FOUND = "not_found"
VALIDATION_ERROR = "validation_error"


def validate_code(code: str) -> str:
    """Return *code* unchanged or raise ``ValueError`` if it violates the code format."""
    if not CODE_PATTERN.match(code):
        raise ValueError(
            f"invalid error code {code!r}: must match {CODE_PATTERN.pattern}"
        )
    return code


# Stereo pairs
STEREO_PAIR_DEVICE_NOT_CAPABLE = "stereo_pair_device_not_capable"
STEREO_PAIR_DEVICE_NOT_PROVISIONED = "stereo_pair_device_not_provisioned"
STEREO_PAIR_DEVICE_IN_ZONE = "stereo_pair_device_in_zone"
STEREO_PAIR_DEVICE_IN_PAIR = "stereo_pair_device_in_pair"
STEREO_PAIR_DEVICE_UNREACHABLE = "stereo_pair_device_unreachable"
STEREO_PAIR_MARGE_FAILED = "stereo_pair_marge_failed"
STEREO_PAIR_VERIFICATION_FAILED = "stereo_pair_verification_failed"
STEREO_PAIR_DEGRADED = "stereo_pair_degraded"
STEREO_PAIR_NOT_FOUND = "stereo_pair_not_found"
STEREO_PAIR_INVALID_REQUEST = "stereo_pair_invalid_request"
STEREO_PAIR_OPERATION_NOT_FOUND = "stereo_pair_operation_not_found"

# Zones
# Master plays its own source (Wave console: CD, DAB+, AM/FM, AUX); no member hears it
ZONE_MASTER_PLAYS_LOCAL = "zone_master_plays_local"

# Operations that change or restart a speaker (core/speaker_lock.py); nothing was started
# A restore of this speaker runs: every other one of these operations is refused
RESTORE_ALREADY_RUNNING = "restore_already_running"
# Another of these operations runs, or the speaker was just restarted: a restore is refused
SPEAKER_CHANGE_RUNNING = "speaker_change_running"

# DLNA
DLNA_SERVER_NOT_FOUND = "dlna_server_not_found"
DLNA_SERVER_TIMEOUT = "dlna_server_timeout"
DLNA_OBJECT_NOT_FOUND = "dlna_object_not_found"
DLNA_UPSTREAM_ERROR = "dlna_upstream_error"
DLNA_NATIVE_SLOTS_AFFECTED = "dlna_native_slots_affected"
DLNA_NATIVE_UNAVAILABLE = "dlna_native_unavailable"
DLNA_FOLDER_NO_AUDIO_FIRST = "dlna_folder_no_audio_first"
DLNA_PRESET_NOT_STREAMABLE = "dlna_preset_not_streamable"
DLNA_MIGRATION_FAILED = "dlna_migration_failed"
DLNA_SPEAKER_NO_ACCOUNT = "dlna_speaker_no_account"
RECENT_NOT_SAVEABLE = "recent_not_saveable"
DLNA_SEARCH_UNSUPPORTED = "dlna_search_unsupported"

# Play now / play recent
PLAY_FAILED = "play_failed"
# A refused play on a speaker whose margeURL does not point at this OCT
SPEAKER_NOT_SET_UP = "speaker_not_set_up"
NO_RECENT_ITEM = "no_recent_item"

# Speaker settings
SPEAKER_SETTING_UNSUPPORTED = "speaker_setting_unsupported"
SPEAKER_SETTING_NOT_APPLIED = "speaker_setting_not_applied"
