"""JSON-RPC 2.0 framing for MCP over stdio (Step 1a, the wire spec "Transport").

One message per line: a JSON object, UTF-8, ended by ``\\n``. A message is written as
canonical JSON (granivan_core.canonical_json), which escapes every control character, so a
newline never occurs inside one. A line is read with the canonical reader, which refuses
a float, a duplicate key and anything else canonical JSON refuses: such a line, a line that
is not an object, and a line over MAX_LINE_BYTES are protocol errors (-32700, id null).

Request ids are integers chosen by the requester. Hand-written, with no MCP library: the
contract is small, and a library would be a dependency on the order path (G33).
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Final, cast

from granivan_core.canonical_json import CanonicalJsonError, canonical_json_text, parse_json

PROTOCOL_VERSION: Final = "2025-06-18"
MAX_LINE_BYTES: Final = 4 * 1024 * 1024

JsonObject = dict[str, object]


class FramingError(ValueError):
    """A line that is not one JSON-RPC message."""


def encode_message(message: Mapping[str, object]) -> bytes:
    """One message as one line: canonical JSON and a newline."""
    text = canonical_json_text(dict(message))
    data = text.encode("utf-8") + b"\n"
    if len(data) > MAX_LINE_BYTES:
        raise FramingError("message over the line limit")
    return data


def decode_line(line: bytes) -> JsonObject:
    """One line (with or without its newline) as a JSON object, or FramingError."""
    if len(line) > MAX_LINE_BYTES:
        raise FramingError("line over the limit")
    body = line[:-1] if line.endswith(b"\n") else line
    try:
        text = body.decode("utf-8")
        value = parse_json(text)
    except (UnicodeDecodeError, CanonicalJsonError) as e:
        raise FramingError("line is not canonical-readable JSON") from e
    if not isinstance(value, dict):
        raise FramingError("message is not a JSON object")
    return cast(JsonObject, value)


def request(request_id: int, method: str, params: Mapping[str, object]) -> JsonObject:
    return {"jsonrpc": "2.0", "id": request_id, "method": method, "params": dict(params)}


def notification(method: str, params: Mapping[str, object] | None = None) -> JsonObject:
    out: JsonObject = {"jsonrpc": "2.0", "method": method}
    if params is not None:
        out["params"] = dict(params)
    return out


def result(request_id: int | None, value: Mapping[str, object]) -> JsonObject:
    return {"jsonrpc": "2.0", "id": request_id, "result": dict(value)}


def error(request_id: int | None, code: int, message: str) -> JsonObject:
    return {"jsonrpc": "2.0", "id": request_id, "error": {"code": code, "message": message}}


def request_id_of(message: Mapping[str, object]) -> int | None:
    """The message's id when it is an integer (bool is not one), else None."""
    rid = message.get("id")
    return rid if type(rid) is int else None
