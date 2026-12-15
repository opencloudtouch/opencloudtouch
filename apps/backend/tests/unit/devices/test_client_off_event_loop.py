"""Opening a speaker client does blocking HTTP (up to 12 s for a speaker that accepts no
connection). On the event loop that stops all of OCT, so it must go through asyncio.to_thread.
"""

import ast
from pathlib import Path

import opencloudtouch

SRC = Path(opencloudtouch.__file__).parent
BLOCKING = {"get_device_client", "_client_factory", "SoundTouchDevice"}
# Plain functions that are themselves only handed to asyncio.to_thread
ALLOWED = {("client_adapter.py", "__init__"), ("native_service.py", "_default_client")}


def _direct_calls(path: Path) -> list[str]:
    found = []

    def visit(node: ast.AST, function: str) -> None:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            function = node.name
        if isinstance(node, ast.Call):
            name = getattr(node.func, "attr", getattr(node.func, "id", ""))
            if name in BLOCKING and (path.name, function) not in ALLOWED:
                found.append(f"{path.relative_to(SRC)}:{node.lineno} {name}()")
        for child in ast.iter_child_nodes(node):
            visit(child, function)

    visit(ast.parse(path.read_text(encoding="utf-8-sig")), "")
    return found


def test_speaker_clients_are_never_opened_on_the_event_loop():
    direct = [
        call for path in sorted(SRC.rglob("*.py")) for call in _direct_calls(path)
    ]

    assert direct == []
