"""IBKR cassettes: recorded TWS API conversations replayed into ib_async with no socket
(Step 1b0 item 14; Phase 5's "Cassettes" paragraph; G49).

A cassette is a JSON file under py/broker_ibkr/tests/cassettes/. ``FakeConnection`` stands
where ib_async's socket ``Connection`` stands: every frame ib_async sends is decoded and
held to the cassette's next ``expect`` step, and the ``reply`` steps after it are fed back
as the frames IB Gateway would have sent. Nothing is reached over the network.

The format, ``granivan.ibkr-cassette/1``::

    {
      "header": {"format": "granivan.ibkr-cassette/1", "values": "synthetic",
                 "note": "what the conversation shows"},
      "server_version": 228,
      "connect": "accept" | "refuse" | "hang",
      "steps": [
        {"expect": "handshake"},
        {"reply": "handshake"},
        {"expect": "StartApiRequest", "match": {"clientId": 11}},
        {"reply": "NextValidId", "body": {"orderId": 1}},
        {"reply": "ManagedAccounts", "body": {"accountsList": "@fake-paper"}},
        {"expect": "CurrentTimeRequest"},
        {"reply": "CurrentTime", "body": {"currentTime": "1798041600"}},
        {"close": "the gateway went away"}
      ]
    }

- ``connect``: ``accept`` opens the connection; ``refuse`` is a refused TCP connect (no
  gateway listening: "not started"); ``hang`` never completes the connect.
- ``expect`` names the protobuf message ib_async must send next (``handshake`` is the
  API greeting); ``match`` is a part of its body, as protobuf's JSON form writes it, that
  must be equal. A frame that is not the next step's, or that comes after the last step,
  is a problem: ``FakeConnection.problems`` lists it and the frame is never answered. A
  request sent twice is therefore always seen (G7).
- ``reply`` is a message the gateway sends, with its body in protobuf's JSON form. The
  string ``"$reqId"`` anywhere in a body is the ``reqId`` of the last matched request.
  The replies after an expect are delivered, in order, once the expected frame is sent.
- ``close`` drops the connection, as a gateway restart or a network fault does.

Values (D39, DT-26): a cassette is a tracked file and GitHub is a third party, so it never
holds a price, size or account value IBKR delivered, nor an account id. The header carries
``"values": "synthetic"``: every number in it is hand-written on the tick grid. Every
account field (any field whose name holds ``account`` or ``acct``, such as ``account``,
``acctNumber`` and ``accountsList``) holds only names from ``FAKE_ACCOUNTS`` (comma-joined
where IBKR joins several), which the harness replaces with fake ids in IBKR's shape at
replay. A fake id in the file itself would be an account number in the repository's eyes
(the ``ibkr-account-number`` rule of .secret-patterns, MK-29), and the secret scan has no
carve-out for cassettes; the names keep the file clean and the replay real-shaped.
``cassette_problems`` is the check; the guard
tests/py/test_ibkr_cassettes_hold_only_synthetic_values_and_fake_accounts.py runs it over
every committed cassette.
"""

from __future__ import annotations

import asyncio
import importlib
import json
import re
import struct
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Final, Protocol, cast

from google.protobuf import json_format
from google.protobuf.message import Message

CASSETTE_FORMAT: Final = "granivan.ibkr-cassette/1"
SYNTHETIC: Final = "synthetic"
CONNECT_MODES: Final = ("accept", "refuse", "hang")

# The fake account ids, by the name a cassette writes. Each has IBKR's shape (MK-29: one to
# four capital letters, then five to twelve digits; DU is a paper account, U a live one).
FAKE_ACCOUNTS: Final[Mapping[str, str]] = {
    "@fake-paper": "DU1234567",
    "@fake-paper-other": "DU7654321",
    "@fake-live": "U1234567",
}

# A field that carries an account id, by its name in IBKR's protobuf messages.
ACCOUNT_FIELD: Final = re.compile(r"acc(?:oun)?t", re.IGNORECASE)

# The messages ib_async sends that ibkr-read's and ibkr-orders' conversations hold, by
# IBKR's canonical id. No global cancel (58) is here: a frame of one fails every replay.
OUTGOING: Final[Mapping[int, str]] = {
    1: "MarketDataRequest",
    2: "CancelMarketData",
    3: "PlaceOrderRequest",
    4: "CancelOrderRequest",
    7: "ExecutionRequest",
    9: "ContractDataRequest",
    16: "AllOpenOrdersRequest",
    49: "CurrentTimeRequest",
    59: "MarketDataTypeRequest",
    61: "PositionsRequest",
    62: "AccountSummaryRequest",
    63: "CancelAccountSummary",
    64: "CancelPositions",
    71: "StartApiRequest",
    99: "CompletedOrdersRequest",
}

# The messages a cassette may reply with, by name, and IBKR's canonical id for each
# (ib_async's decoder table; tests/test_cassette.py holds the two together).
INCOMING: Final[Mapping[str, int]] = {
    "TickPrice": 1,
    "TickSize": 2,
    "OrderStatus": 3,
    "ErrorMessage": 4,
    "OpenOrder": 5,
    "NextValidId": 9,
    "ContractData": 10,
    "ExecutionDetails": 11,
    "ManagedAccounts": 15,
    "CurrentTime": 49,
    "ContractDataEnd": 52,
    "OpenOrdersEnd": 53,
    "ExecutionDetailsEnd": 55,
    "TickSnapshotEnd": 57,
    "MarketDataType": 58,
    "CommissionAndFeesReport": 59,
    "Position": 61,
    "PositionEnd": 62,
    "AccountSummary": 63,
    "AccountSummaryEnd": 64,
    "CompletedOrder": 101,
    "CompletedOrdersEnd": 102,
}

PROTOBUF_MSG_ID: Final = 200
_API_GREETING: Final = b"API\0"
_REQ_ID: Final = "$reqId"


class CassetteError(ValueError):
    """A cassette that is not in the format."""


class _Emitter(Protocol):
    def emit(self, *args: object) -> None: ...


class _Unwired:
    """An event the gateway session replaces with the client's own before any use."""

    def emit(self, *args: object) -> None:
        del args
        raise RuntimeError("a FakeConnection used outside a GatewaySession")


class _ProtoClass(Protocol):
    def __call__(self) -> Message: ...


def _message_class(name: str) -> _ProtoClass:
    module = importlib.import_module(f"ib_async._pb.{name}_pb2")
    return cast(_ProtoClass, getattr(module, name))


def _frame(body: bytes) -> bytes:
    return struct.pack(">I", len(body)) + body


def _as_obj(value: object, where: str) -> dict[str, object]:
    if not isinstance(value, dict):
        raise CassetteError(f"{where} is not an object")
    return cast(dict[str, object], value)


def _account_values(value: object) -> list[str]:
    if not isinstance(value, str):
        return ["<not a string>"]
    return [] if value == "" else value.split(",")


def _walk_account_fields(value: object, where: str, problems: list[str]) -> None:
    if isinstance(value, dict):
        for k, v in cast(dict[str, object], value).items():
            nested = isinstance(v, (dict, list))
            if ACCOUNT_FIELD.search(k) and not nested:
                bad = [a for a in _account_values(v) if a not in FAKE_ACCOUNTS]
                if bad:
                    problems.append(f"{where}.{k} holds a value that is not a fake account name")
            _walk_account_fields(v, f"{where}.{k}", problems)
    elif isinstance(value, list):
        for i, v in enumerate(cast(list[object], value)):
            _walk_account_fields(v, f"{where}[{i}]", problems)


def cassette_problems(doc: object) -> list[str]:
    """What keeps ``doc`` from being a committable cassette; ``[]`` when it is one."""
    problems: list[str] = []
    if not isinstance(doc, dict):
        return ["the cassette is not an object"]
    d = cast(dict[str, object], doc)
    header = d.get("header")
    if not isinstance(header, dict):
        problems.append("the cassette has no header")
    else:
        h = cast(dict[str, object], header)
        if h.get("format") != CASSETTE_FORMAT:
            problems.append(f"the header's format is not {CASSETTE_FORMAT}")
        if h.get("values") != SYNTHETIC:
            problems.append("the header lacks values: synthetic")
    if d.get("connect") not in CONNECT_MODES:
        problems.append("connect is not accept, refuse or hang")
    steps = d.get("steps")
    if not isinstance(steps, list):
        problems.append("the cassette has no steps")
        steps = []
    for i, raw in enumerate(cast(list[object], steps)):
        if not isinstance(raw, dict):
            problems.append(f"step {i} is not an object")
            continue
        step = cast(dict[str, object], raw)
        kinds = [k for k in ("expect", "reply", "close") if k in step]
        if len(kinds) != 1:
            problems.append(f"step {i} is not exactly one of expect, reply and close")
            continue
        name = step.get(kinds[0])
        if kinds[0] == "expect" and name != "handshake" and name not in OUTGOING.values():
            problems.append(f"step {i} expects a message the harness does not decode")
        if kinds[0] == "reply" and name != "handshake" and name not in INCOMING:
            problems.append(f"step {i} replies with a message the harness does not encode")
    _walk_account_fields(d, "$", problems)
    return problems


@dataclass(frozen=True)
class Cassette:
    name: str
    server_version: int
    connect: str
    steps: tuple[dict[str, object], ...]

    @staticmethod
    def parse(name: str, doc: object) -> Cassette:
        problems = cassette_problems(doc)
        if problems:
            raise CassetteError(f"{name}: {problems[0]}")
        d = _as_obj(doc, name)
        version = d.get("server_version")
        if not isinstance(version, int) or isinstance(version, bool):
            raise CassetteError(f"{name}: server_version is not an integer")
        steps = tuple(_as_obj(s, name) for s in cast(list[object], d["steps"]))
        return Cassette(name, version, cast(str, d["connect"]), steps)

    @staticmethod
    def load(path: Path) -> Cassette:
        return Cassette.parse(path.name, json.loads(path.read_text(encoding="utf-8")))


def _substitute(value: object, req_id: int | None) -> object:
    if isinstance(value, dict):
        return {k: _substitute(v, req_id) for k, v in cast(dict[str, object], value).items()}
    if isinstance(value, list):
        return [_substitute(v, req_id) for v in cast(list[object], value)]
    if value == _REQ_ID:
        if req_id is None:
            raise CassetteError("$reqId before any request that carries one")
        return req_id
    if isinstance(value, str) and value.startswith("@"):
        parts = value.split(",")
        if all(p in FAKE_ACCOUNTS for p in parts):
            return ",".join(FAKE_ACCOUNTS[p] for p in parts)
    return value


def _contains(whole: object, part: object) -> bool:
    if isinstance(part, dict):
        if not isinstance(whole, dict):
            return False
        w = cast(dict[str, object], whole)
        return all(k in w and _contains(w[k], v) for k, v in cast(dict[str, object], part).items())
    return whole == part


@dataclass
class _Sent:
    name: str
    body: dict[str, object] = field(default_factory=lambda: {})


class FakeConnection:
    """ib_async's ``Connection``, replaying one cassette: no socket is opened."""

    def __init__(self, cassette: Cassette, *, on_connect: Callable[[], None] | None = None) -> None:
        self.hasData: _Emitter = _Unwired()
        self.disconnected: _Emitter = _Unwired()
        self.cassette = cassette
        self.problems: list[str] = []
        self.sent: list[str] = []
        self.connects = 0
        self.established = False
        self._on_connect = on_connect
        self._open = False
        self._pos = 0
        self._req_id: int | None = None
        self.transport: object | None = None
        self.numBytesSent = 0
        self.numMsgSent = 0

    # ---- ib_async's Connection --------------------------------------------------------

    def reset(self) -> None:
        self.transport = None
        self.numBytesSent = 0
        self.numMsgSent = 0

    async def connectAsync(self, host: str, port: int) -> None:  # noqa: N802 - ib_async's name
        del host, port
        self.connects += 1
        if self._on_connect is not None:
            self._on_connect()
        if self.cassette.connect == "refuse":
            raise ConnectionRefusedError("no gateway is listening (cassette)")
        if self.cassette.connect == "hang":
            await asyncio.Event().wait()
        self.established = True
        self._open = True
        self.transport = self

    def isConnected(self) -> bool:  # noqa: N802 - ib_async's name
        return self._open

    def disconnect(self) -> None:
        if self._open:
            self._drop("")

    def sendMsg(self, msg: bytes) -> None:  # noqa: N802 - ib_async's name
        if not self._open:
            self.problems.append("a frame was sent on a closed connection")
            return
        self.numBytesSent += len(msg)
        self.numMsgSent += 1
        try:
            sent = self._decode(msg)
        except (CassetteError, ValueError) as e:
            self.problems.append(f"an undecodable frame: {e}")
            return
        self.sent.append(sent.name)
        step = self.cassette.steps[self._pos] if self._pos < len(self.cassette.steps) else None
        if step is None or step.get("expect") != sent.name:
            self.problems.append(f"unexpected {sent.name} at step {self._pos}")
            return
        match = _substitute(step.get("match", {}), self._req_id)
        if not _contains(sent.body, match):
            self.problems.append(f"{sent.name} at step {self._pos} does not match")
            return
        req = sent.body.get("reqId")
        if isinstance(req, int):
            self._req_id = req
        self._pos += 1
        self._play_replies()

    # ---- the harness ------------------------------------------------------------------

    @property
    def finished(self) -> bool:
        """Every step of the cassette was played."""
        return self._pos == len(self.cassette.steps)

    def _drop(self, reason: str) -> None:
        self._open = False
        self.transport = None
        asyncio.get_running_loop().call_soon(self.disconnected.emit, reason)

    def _decode(self, msg: bytes) -> _Sent:
        if msg.startswith(_API_GREETING):
            return _Sent("handshake")
        if len(msg) < 8:
            raise CassetteError("a frame shorter than its header")
        (length,) = struct.unpack(">I", msg[:4])
        if length != len(msg) - 4:
            raise CassetteError("a frame whose length is not its own")
        (wire_id,) = struct.unpack(">I", msg[4:8])
        name = OUTGOING.get(wire_id - PROTOBUF_MSG_ID)
        if name is None:
            raise CassetteError(f"an outgoing message id the harness does not know ({wire_id})")
        message = _message_class(name)()
        message.ParseFromString(msg[8:])
        body = json_format.MessageToDict(message)
        return _Sent(name, cast(dict[str, object], body))

    def _encode(self, step: dict[str, object]) -> bytes:
        name = cast(str, step["reply"])
        if name == "handshake":
            return _frame(b"%d\0%s\0" % (self.cassette.server_version, b"20261221 15:00:00 UTC"))
        message = _message_class(name)()
        body = _substitute(step.get("body", {}), self._req_id)
        json_format.ParseDict(cast(dict[str, object], body), message)
        payload = struct.pack(">I", INCOMING[name] + PROTOBUF_MSG_ID) + message.SerializeToString()
        return _frame(payload)

    def _play_replies(self) -> None:
        loop = asyncio.get_running_loop()
        while self._pos < len(self.cassette.steps):
            step = self.cassette.steps[self._pos]
            if "expect" in step:
                return
            self._pos += 1
            if "close" in step:
                self._open = False
                self.transport = None
                loop.call_soon(self.disconnected.emit, str(step["close"]))
                return
            loop.call_soon(self.hasData.emit, self._encode(step))
