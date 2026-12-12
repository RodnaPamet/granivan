"""Pinned tool definitions (Step 1a, item 4).

A pins file (``{format, domain, tools: [{name, kind, status, definition_id, definition}]}``)
names every tool a client may call and a server may serve. ``definition_id`` is
``content_id(domain, definition)``; both sides recompute it, so a definition that changed
in transit or on disk is drift. Only a pin whose ``status`` is ``APPROVED`` lets a client or
a server start (OD-96: gate on the status, not on a refusal flag; there is no
trust-on-first-use pin).

``PinTable.check_remote`` is the client gate of the wire spec, in its order: a name the
table does not hold is BROKER_TOOL_UNCLASSIFIED; a classification that differs from the
table's kind, a definition whose content id differs from its pin, or a pin that is not
APPROVED is BROKER_TOOL_DRIFT; a needed tool the remote does not list is BROKER_TOOL_DRIFT.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Final, cast

from granivan_core.canonical_json import CanonicalJsonError, parse_json
from granivan_core.content_id import content_id
from granivan_core.mcp.classify import ToolKind, classify
from granivan_core.mcp.errors import BrokerContractError

APPROVED: Final = "APPROVED"


@dataclass(frozen=True)
class ToolPin:
    name: str
    kind: ToolKind
    status: str
    definition_id: str
    definition: Mapping[str, object]


@dataclass(frozen=True)
class PinTable:
    format: str
    domain: str
    pins: Mapping[str, ToolPin]

    def pin(self, name: str) -> ToolPin:
        found = self.pins.get(name)
        if found is None:
            raise BrokerContractError(
                "BROKER_TOOL_UNCLASSIFIED", f"tool {name} is not in the table"
            )
        return found

    def check_pin(self, name: str) -> ToolPin:
        """The pin of a tool this side serves or calls: present, APPROVED, its id recomputed."""
        p = self.pin(name)
        if p.status != APPROVED:
            raise BrokerContractError("BROKER_TOOL_DRIFT", f"the pin of {name} is not APPROVED")
        if classify(p.definition) != p.kind:
            raise BrokerContractError("BROKER_TOOL_DRIFT", f"the pinned kind of {name} differs")
        if content_id(self.domain, dict(p.definition)) != p.definition_id:
            raise BrokerContractError(
                "BROKER_TOOL_DRIFT", f"the pinned definition of {name} changed"
            )
        return p

    def check_remote(self, tools: object, needed: Iterable[str]) -> dict[str, ToolPin]:
        """The client gate over a tools/list result's ``tools``. The checked pins, by name."""
        if not isinstance(tools, list):
            raise BrokerContractError("BROKER_RESPONSE_INVALID", "tools/list did not answer a list")
        seen: dict[str, ToolPin] = {}
        for raw in cast(list[object], tools):
            if not isinstance(raw, dict):
                raise BrokerContractError(
                    "BROKER_RESPONSE_INVALID", "a listed tool is not an object"
                )
            definition = cast(dict[str, object], raw)
            name = definition.get("name")
            if type(name) is not str:
                raise BrokerContractError("BROKER_RESPONSE_INVALID", "a listed tool has no name")
            if name in seen:
                raise BrokerContractError("BROKER_RESPONSE_INVALID", f"tool {name} is listed twice")
            p = self.pin(name)  # BROKER_TOOL_UNCLASSIFIED for a name the table does not hold
            if classify(definition) != p.kind:
                raise BrokerContractError(
                    "BROKER_TOOL_DRIFT", f"the classification of {name} changed"
                )
            if p.status != APPROVED:
                raise BrokerContractError("BROKER_TOOL_DRIFT", f"the pin of {name} is not APPROVED")
            try:
                remote_id = content_id(self.domain, definition)
            except CanonicalJsonError as e:
                raise BrokerContractError(
                    "BROKER_TOOL_DRIFT", f"the definition of {name} has no canonical form"
                ) from e
            if remote_id != p.definition_id:
                raise BrokerContractError("BROKER_TOOL_DRIFT", f"the definition of {name} changed")
            seen[name] = p
        for name in needed:
            if name not in seen:
                raise BrokerContractError("BROKER_TOOL_DRIFT", f"the remote does not list {name}")
        return seen


def _str(value: object, what: str) -> str:
    if type(value) is not str:
        raise BrokerContractError("BROKER_TOOL_DRIFT", f"pins file: {what} is not a string")
    return value


def load_pins(text: str, *, expected_format: str, table: Sequence[tuple[str, str]]) -> PinTable:
    """Read a pins file and hold it to the classification table, name for name and kind
    for kind. Every pin's id is recomputed (``PinTable.check_pin``) before it is used."""
    try:
        doc = parse_json(text)
    except CanonicalJsonError as e:
        raise BrokerContractError("BROKER_TOOL_DRIFT", "pins file is not canonical-readable") from e
    if not isinstance(doc, dict):
        raise BrokerContractError("BROKER_TOOL_DRIFT", "pins file is not an object")
    root = cast(dict[str, object], doc)
    fmt = _str(root.get("format"), "format")
    if fmt != expected_format:
        raise BrokerContractError("BROKER_TOOL_DRIFT", "pins file has another format")
    domain = _str(root.get("domain"), "domain")
    tools = root.get("tools")
    if not isinstance(tools, list):
        raise BrokerContractError("BROKER_TOOL_DRIFT", "pins file has no tool list")
    pins: dict[str, ToolPin] = {}
    for raw in cast(list[object], tools):
        if not isinstance(raw, dict):
            raise BrokerContractError("BROKER_TOOL_DRIFT", "a pin is not an object")
        entry = cast(dict[str, object], raw)
        definition = entry.get("definition")
        if not isinstance(definition, dict):
            raise BrokerContractError("BROKER_TOOL_DRIFT", "a pin has no definition")
        kind = _str(entry.get("kind"), "kind")
        if kind not in ("read", "write"):
            raise BrokerContractError("BROKER_TOOL_DRIFT", "a pin has an unknown kind")
        name = _str(entry.get("name"), "name")
        pins[name] = ToolPin(
            name=name,
            kind="read" if kind == "read" else "write",
            status=_str(entry.get("status"), "status"),
            definition_id=_str(entry.get("definition_id"), "definition_id"),
            definition=cast(dict[str, object], definition),
        )
    expected = dict(table)
    if set(pins) != set(expected):
        raise BrokerContractError("BROKER_TOOL_UNCLASSIFIED", "pins and table name other tools")
    for name, p in pins.items():
        if p.kind != expected[name]:
            raise BrokerContractError("BROKER_TOOL_DRIFT", f"the pin of {name} has another kind")
    return PinTable(format=fmt, domain=domain, pins=pins)
