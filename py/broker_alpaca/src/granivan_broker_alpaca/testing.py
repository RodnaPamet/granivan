"""Cassettes for alpaca-read's tests: Alpaca's answers replayed with no network (G49).

A cassette is a JSON file under py/broker_alpaca/tests/cassettes/: a header that says where
its values come from, then interactions, each a request (method, URL path, query) and what
answered it (a status, headers and a body, or an ``error``: ``timeout`` or ``connect``).
``CassetteAdapter`` is mounted on a ``GuardedSession`` in place of the network: the
session's checks run first, as they do in production, and the adapter records every
request that reached it, so a test counts what would have gone out.

Numbers in a cassette body are kept as their text both ways (``exact_json``), so a price
replays exactly as it was written.

``AlpacaReadHarness`` is the contract suite's harness over the service, in process.
"""

from __future__ import annotations

import json
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Final, cast, override
from urllib.parse import parse_qsl, urlsplit

from requests import PreparedRequest, Response
from requests.adapters import BaseAdapter
from requests.exceptions import ConnectionError as RequestsConnectionError
from requests.exceptions import ReadTimeout
from requests.structures import CaseInsensitiveDict

from granivan_broker_alpaca.exact_json import JsonNumber
from granivan_broker_alpaca.http import GuardedSession
from granivan_broker_alpaca.service import AlpacaKeys, AlpacaReadService
from granivan_core.clock import Clock
from granivan_core.mcp.server import JsonObject
from granivan_core.mcp.transport import ClientTransport, InProcessTransport
from granivan_core.testing.broker_contract import FakeControl

CASSETTE_FORMAT: Final = "granivan.alpaca-cassette/1"
# The key pair every cassette test uses: made up, long enough to be a known log value.
TEST_KEYS: Final = AlpacaKeys(
    key_id="TESTKEYID0000000",
    secret_key="test-secret-key-0000",  # noqa: S106 - a made-up value, never a key
)


class CassetteMismatchError(AssertionError):
    """A request the cassette does not hold: the test fails, nothing is answered."""


@dataclass(frozen=True)
class Interaction:
    method: str
    host: str
    path: str
    query: tuple[tuple[str, str], ...]
    status: int
    headers: Mapping[str, str]
    body: str
    error: str | None


@dataclass
class SeenRequest:
    method: str
    url: str
    headers: Mapping[str, str]
    timeout: object


def _write_exact(value: object) -> str:
    """JSON text with every JsonNumber written as its own text."""
    if isinstance(value, JsonNumber):
        return str(value)
    if isinstance(value, dict):
        items = cast(dict[str, object], value).items()
        return "{" + ",".join(f"{json.dumps(k)}:{_write_exact(v)}" for k, v in items) + "}"
    if isinstance(value, list):
        return "[" + ",".join(_write_exact(v) for v in cast(list[object], value)) + "]"
    return json.dumps(value)


def _load(path: Path) -> object:
    return json.loads(path.read_text("utf-8"), parse_float=JsonNumber, parse_int=JsonNumber)


def load_cassette(path: Path) -> list[Interaction]:
    doc = cast(dict[str, object], _load(path))
    if doc.get("format") != CASSETTE_FORMAT or doc.get("values") != "synthetic":
        raise ValueError(f"{path.name}: not a synthetic cassette of {CASSETTE_FORMAT}")
    out: list[Interaction] = []
    for raw in cast(list[dict[str, object]], doc["interactions"]):
        req = cast(dict[str, object], raw["request"])
        resp = cast(dict[str, object], raw.get("response", {}))
        query = cast(dict[str, str], req.get("query", {}))
        body = resp.get("body")
        out.append(
            Interaction(
                method=cast(str, req["method"]),
                host=cast(str, req["host"]),
                path=cast(str, req["path"]),
                query=tuple(sorted(query.items())),
                status=int(cast(str, resp.get("status", "200"))),
                headers=cast(dict[str, str], resp.get("headers", {})),
                body="" if body is None else _write_exact(body),
                error=cast(str | None, raw.get("error")),
            )
        )
    return out


@dataclass
class CassetteAdapter(BaseAdapter):
    """Answers from a cassette. ``strict``: each interaction once, in order; otherwise any
    interaction answers every request that matches it (the contract suite's replay)."""

    interactions: list[Interaction]
    strict: bool = True
    seen: list[SeenRequest] = field(default_factory=list[SeenRequest])
    _next: int = 0

    def __post_init__(self) -> None:
        super().__init__()

    def _match(
        self, method: str, host: str, path: str, query: tuple[tuple[str, str], ...]
    ) -> Interaction:
        def same(i: Interaction) -> bool:
            return (i.method, i.host, i.path, i.query) == (method, host, path, query)

        if self.strict:
            if self._next >= len(self.interactions) or not same(self.interactions[self._next]):
                raise CassetteMismatchError(f"unexpected request {method} {host}{path} {query}")
            self._next += 1
            return self.interactions[self._next - 1]
        for i in self.interactions:
            if same(i):
                return i
        raise CassetteMismatchError(f"unexpected request {method} {host}{path} {query}")

    @override
    def send(  # pyright: ignore[reportIncompatibleMethodOverride]
        self,
        request: PreparedRequest,
        stream: object = False,
        timeout: object = None,
        verify: object = True,
        cert: object = None,
        proxies: object = None,
    ) -> Response:
        del stream, verify, cert, proxies
        url = request.url or ""
        parts = urlsplit(url)
        query = tuple(sorted(parse_qsl(parts.query, keep_blank_values=True)))
        headers = {
            k: v if isinstance(v, str) else v.decode("latin-1") for k, v in request.headers.items()
        }
        self.seen.append(SeenRequest(request.method or "", url, headers, timeout))
        i = self._match(request.method or "", parts.hostname or "", parts.path, query)
        if i.error == "timeout":
            raise ReadTimeout("the cassette timed out")
        if i.error == "connect":
            raise RequestsConnectionError("the cassette refused the connection")
        response = Response()
        response.status_code = i.status
        response.headers = CaseInsensitiveDict(dict(i.headers))
        response._content = i.body.encode("utf-8")  # pyright: ignore[reportPrivateUsage]
        response.encoding = "utf-8"
        response.url = url
        response.request = request
        response.reason = "cassette"
        return response

    @override
    def close(self) -> None:
        return None

    @property
    def unused(self) -> int:
        return len(self.interactions) - self._next if self.strict else 0


def cassette_session(
    clock: Clock, interactions: Iterable[Interaction], *, strict: bool = True
) -> tuple[GuardedSession, CassetteAdapter]:
    session = GuardedSession(clock)
    adapter = CassetteAdapter(list(interactions), strict=strict)
    session.mount("https://", adapter)
    session.mount("http://", adapter)
    return session, adapter


def cassette_service(
    clock: Clock,
    interactions: Iterable[Interaction],
    *,
    strict: bool = True,
    deadline_ms: int = 2_000,
) -> tuple[AlpacaReadService, CassetteAdapter]:
    session, adapter = cassette_session(clock, interactions, strict=strict)
    service = AlpacaReadService(
        keys=TEST_KEYS, clock=clock, session=session, deadline_ms=deadline_ms
    )
    return service, adapter


class AlpacaReadHarness:
    """The contract suite's harness over alpaca-read, replaying one cassette in process."""

    def __init__(
        self, clock: Clock, interactions: Iterable[Interaction], spy_contract: JsonObject
    ) -> None:
        self.service, self.adapter = cassette_service(clock, interactions, strict=False)
        self.server = self.service.server()
        self._contract = spy_contract

    @property
    def personality(self) -> str:
        return "alpaca"

    @property
    def account_ref(self) -> str:
        raise NotImplementedError("alpaca-read serves no account")

    def contract(self, strike: int, right: str = "PUT") -> JsonObject:
        if (strike, right) != (600, "PUT"):
            raise NotImplementedError("the cassette holds the SPY 600 put only")
        return dict(self._contract)

    def transport(self) -> ClientTransport:
        self.server.new_session()
        return InProcessTransport(self.server.handle_line)

    def control(self) -> FakeControl | None:
        return None
