"""Turn a ws_recorder.py recording into anonymised websocket test fixtures.

Usage:
    python scripts/ws_fixtures.py .out/state-sync-recordings/run.jsonl \
        --model-map ST10=ST10 --model-map ST20=ST20 [--out-dir apps/backend/tests/fixtures/websocket]

Writes the first message of each distinct (root tag, first child tag) per model to
``<out-dir>/<model>/<root>__<child>.xml`` (``<root>.xml`` without a child); the model comes
from the speaker label via ``--model-map LABEL=MODEL``, unmapped labels are skipped.
The raw XML text is rewritten with regexes, so everything else stays byte-identical:

- Device ids (``deviceID`` values, 12-hex-digit ids with at least one letter, colon/dash MACs):
  a recorded speaker's own id (the root ``deviceID``) becomes ``<MODEL>-<letter>`` (``ST10-A``),
  any other id ``DEVICE-<letter>``; the same id always gets the same placeholder.
- IPv4 addresses: ``192.0.2.<n>`` (documentation range), one per distinct address.
- ``sourceAccount``, ``username``, ``*AccountUUID`` and ``serialNumber`` attribute values and
  element texts: emptied.
- URL query values (``http(s)://...?k=v``): ``REDACTED``.
- Device and home names (``<name>`` text, every ``name="..."`` attribute; ``itemName`` stays):
  ``Speaker``; ``<sourceItem>`` display texts (may name a home media server): ``Source``.

Output is deterministic: running the script twice on the same recording gives the same files.
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

DEFAULT_OUT = (
    Path(__file__).resolve().parents[1]
    / "apps"
    / "backend"
    / "tests"
    / "fixtures"
    / "websocket"
)

TAG_RE = re.compile(r"<([A-Za-z_][\w.-]*)")
PROLOG_RE = re.compile(r"<\?.*?\?>|<!--.*?-->", re.DOTALL)
ROOT_ID_RE = re.compile(
    r'^\s*(?:<\?.*?\?>\s*)?<[\w.-]+[^>]*?\sdeviceID="([^"]+)"', re.DOTALL
)
DEVICE_ATTR_RE = re.compile(r'(deviceID=")([^"]*)(")|(<deviceID>)([^<]*)(</deviceID>)')
# shortcut: a 12-hex id must contain a letter so plain 12-digit numbers survive; ids without a letter leak
ID_RE = re.compile(
    r"(?<![0-9A-Za-z])(?:(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}|(?=[0-9A-Fa-f]*[A-Fa-f])[0-9A-Fa-f]{12})(?![0-9A-Za-z])"
)
IP_RE = re.compile(r"(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])")
SECRET = r"(?:sourceAccount|username|\w*AccountUUID|serialNumber)"
SECRET_ATTR_RE = re.compile(rf'(\b{SECRET}=")[^"]*(")', re.IGNORECASE)
SECRET_ELEM_RE = re.compile(rf"(<({SECRET})\b[^>/]*>)[^<]*(</\2>)", re.IGNORECASE)
QUERY_RE = re.compile(r"(https?://[^\s\"'<>?]*\?)([^\s\"'<>]*)")
NAME_ELEM_RE = re.compile(r"(<name\b[^>/]*>)[^<]*(</name>)")
NAME_ATTR_RE = re.compile(r'((?<=\s)name=")[^"]*(")')
SOURCE_ITEM_RE = re.compile(r"(<sourceItem\b[^>/]*>)[^<]+(</sourceItem>)")


def _key(device_id: str) -> str:
    """Normalise MAC-like ids so ``AA:BB:..`` and ``AABB..`` share one placeholder."""
    return (
        re.sub(r"[:-]", "", device_id).upper()
        if ID_RE.fullmatch(device_id)
        else device_id
    )


def _letter(i: int) -> str:
    return chr(ord("A") + i) if i < 26 else str(i + 1)


def tags(raw: str) -> tuple[str, str | None] | None:
    """Return (root tag, first child tag) of an XML message, or None if it has no tag."""
    found = TAG_RE.findall(PROLOG_RE.sub("", raw))[:2]
    if not found:
        return None
    return found[0], found[1] if len(found) > 1 else None


class Anonymiser:
    """Stateful so one id/IP keeps one placeholder across all messages of a recording."""

    def __init__(self, own_ids: dict[str, str]) -> None:
        self.own_ids = own_ids  # normalised id -> model of the speaker that owns it
        self.ids: dict[str, str] = {}
        self.ips: dict[str, str] = {}

    def _id(self, value: str) -> str:
        key = _key(value)
        if key not in self.ids:
            prefix = self.own_ids.get(key, "DEVICE")
            used = sum(1 for p in self.ids.values() if p.rsplit("-", 1)[0] == prefix)
            self.ids[key] = f"{prefix}-{_letter(used)}"
        return self.ids[key]

    def _ip(self, match: re.Match[str]) -> str:
        ip = match.group(0)
        if any(int(octet) > 255 for octet in ip.split(".")):
            return ip
        return self.ips.setdefault(ip, f"192.0.2.{len(self.ips) + 1}")

    def __call__(self, raw: str) -> str:
        text = SECRET_ATTR_RE.sub(r"\1\2", raw)
        text = SECRET_ELEM_RE.sub(r"\1\3", text)
        text = QUERY_RE.sub(
            lambda m: m.group(1) + re.sub(r"=[^&]*", "=REDACTED", m.group(2)), text
        )
        text = NAME_ELEM_RE.sub(r"\1Speaker\2", text)
        text = NAME_ATTR_RE.sub(r"\1Speaker\2", text)
        text = SOURCE_ITEM_RE.sub(r"\1Source\2", text)
        text = DEVICE_ATTR_RE.sub(
            lambda m: (
                m.group(1) + self._id(m.group(2)) + m.group(3)
                if m.group(1)
                else m.group(4) + self._id(m.group(5)) + m.group(6)
            ),
            text,
        )
        text = ID_RE.sub(lambda m: self._id(m.group(0)), text)
        return IP_RE.sub(self._ip, text)


def write_fixtures(
    recording: Path, model_map: dict[str, str], out_dir: Path
) -> list[Path]:
    """Write one anonymised fixture per (model, root, first child); return the written paths."""
    messages = []
    for line in recording.read_text(encoding="utf-8").splitlines():
        entry = json.loads(line) if line.strip() else {}
        if "raw" in entry and entry.get("speaker") in model_map:
            messages.append((model_map[entry["speaker"]], entry["raw"]))

    own_ids: dict[str, str] = {}
    for model, raw in messages:
        if m := ROOT_ID_RE.match(raw):
            own_ids.setdefault(_key(m.group(1)), model)
    anonymise = Anonymiser(own_ids)

    written: dict[tuple[str, str, str | None], Path] = {}
    for model, raw in messages:
        text = anonymise(
            raw
        )  # every message, so placeholders do not depend on which ones are kept
        key = tags(raw)
        if key is None or (model, *key) in written:
            continue
        root, child = key
        path = out_dir / model / (f"{root}__{child}.xml" if child else f"{root}.xml")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text.strip() + "\n", encoding="utf-8", newline="\n")
        written[(model, root, child)] = path
    return list(written.values())


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("recording", type=Path)
    parser.add_argument(
        "--model-map", action="append", required=True, metavar="LABEL=MODEL"
    )
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args(argv)
    model_map = {}
    for spec in args.model_map:
        label, sep, model = spec.partition("=")
        if not sep or not label or not re.fullmatch(r"[\w.-]+", model):
            parser.error(f"--model-map expects LABEL=MODEL, got {spec!r}")
        model_map[label] = model
    for path in write_fixtures(args.recording, model_map, args.out_dir):
        print(path)


if __name__ == "__main__":
    main()
