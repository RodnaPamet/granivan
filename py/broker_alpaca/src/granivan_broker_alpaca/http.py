"""The one HTTP session alpaca-read sends through (Step 1b item 2; G7, G18, G29).

alpaca-py sends with a ``requests.Session`` of its own, with no timeout, and its
``RESTClient`` resends a request that answered 429 or 504 (``alpaca/common/rest.py``,
DEFAULT_RETRY_ATTEMPTS 3). ``rest.AlpacaRest`` turns that loop off, and swaps the
library's session for this one, which holds four rules on every request, before any byte
is sent:

1. Reach: a GET to an endpoint of ``endpoints.ENDPOINTS`` over https on port 443, with no
   user info; anything else is ``EgressRefusedError`` (the live host, an order path, a
   redirect target included: redirects are never followed).
2. No request twice: inside one call, a request identical to one already sent (method,
   URL with its query, body) is ``RepeatRefusedError``. A retry is exactly that, so no
   library retry can reach the network, whatever the library's settings. A next page is
   a different URL (its page token) and passes.
3. A budget of requests per call (``max_requests``): a chain read that pages without end
   is stopped.
4. A deadline per call, from the injected clock's monotonic time (G3 allows durations):
   each request's connect and read timeout is what is left of it, and a request with
   nothing left is ``CallDeadlineError``. A timeout is a failed read, never an empty
   answer (G18): the caller turns every error here into BROKER_CALL_FAILED.

A request outside a call is refused. The session reads no environment (``trust_env`` is
off: no proxy, netrc or CA bundle from variables; Step 7b's egress proxy is configured, not
inherited). Every response's ``json()`` keeps numbers as their own text
(``exact_json``), so no float is made from a price.
"""

from __future__ import annotations

from collections.abc import Generator
from contextlib import contextmanager
from dataclasses import dataclass, field
from typing import Any, Final, override
from urllib.parse import urlsplit

from requests import PreparedRequest, Response, Session

from granivan_broker_alpaca.endpoints import HTTPS_PORT, Endpoint, endpoint_for
from granivan_broker_alpaca.exact_json import loads_exact
from granivan_core.clock import Clock

_NS_PER_SECOND: Final = 1_000_000_000


class EgressRefusedError(ConnectionError):
    """A request alpaca-read may not send; nothing was sent."""


class RepeatRefusedError(ConnectionError):
    """The same request a second time inside one call: a retry; nothing was sent."""


class RequestBudgetError(ConnectionError):
    """More requests than the call allows; nothing more was sent."""


class CallDeadlineError(TimeoutError):
    """The call's deadline has passed; nothing more was sent."""


class ExactJsonResponse(Response):
    """A response whose ``json()`` keeps every number as its text (G1)."""

    @override
    def json(self, **kwargs: Any) -> Any:
        del kwargs
        return loads_exact(self.content.decode("utf-8"))


@dataclass
class _Call:
    deadline_ns: int
    max_requests: int
    sent: list[tuple[str, str, bytes]] = field(default_factory=list[tuple[str, str, bytes]])


@dataclass(frozen=True)
class SentRequest:
    """What the session sent, for tests and the probes: method, URL and endpoint name."""

    method: str
    url: str
    endpoint: str


class GuardedSession(Session):
    """A requests session that sends only what ``endpoints`` allows, once, in time."""

    def __init__(self, clock: Clock) -> None:
        super().__init__()
        self.trust_env = False
        self._clock = clock
        self._call: _Call | None = None
        self.sent: list[SentRequest] = []

    @contextmanager
    def call(self, *, deadline_ms: int, max_requests: int) -> Generator[None]:
        """One tool call's requests: its deadline and its budget. Calls do not nest."""
        if self._call is not None:
            raise RuntimeError("calls do not nest")
        if deadline_ms < 1 or max_requests < 1:
            raise ValueError("a call has a positive deadline and budget")
        start = self._clock.monotonic_ns()
        self._call = _Call(start + deadline_ms * 1_000_000, max_requests)
        try:
            yield
        finally:
            self._call = None

    def check(self, request: PreparedRequest) -> Endpoint:
        """The endpoint ``request`` is for; EgressRefusedError if it has none."""
        method = request.method or ""
        url = request.url or ""
        parts = urlsplit(url)
        if (
            parts.scheme != "https"
            or parts.username is not None
            or parts.password is not None
            or (parts.port is not None and parts.port != HTTPS_PORT)
            or parts.fragment != ""
        ):
            raise EgressRefusedError("only https to an allowed host on port 443")
        endpoint = endpoint_for(method, parts.hostname or "", parts.path)
        if endpoint is None:
            raise EgressRefusedError("a request outside alpaca-read's endpoints")
        return endpoint

    @override
    def send(self, request: PreparedRequest, **kwargs: Any) -> Response:
        call = self._call
        if call is None:
            raise EgressRefusedError("a request outside a call")
        endpoint = self.check(request)
        raw = request.body
        if raw is None:
            body = b""
        elif isinstance(raw, bytes):
            body = raw
        elif isinstance(raw, str):
            body = raw.encode("utf-8")
        else:
            raise EgressRefusedError("a streamed body")
        signature = (request.method or "", request.url or "", body)
        if signature in call.sent:
            raise RepeatRefusedError("the same request twice in one call")
        if len(call.sent) >= call.max_requests:
            raise RequestBudgetError("the call's request budget is spent")
        left_ns = call.deadline_ns - self._clock.monotonic_ns()
        if left_ns <= 0:
            raise CallDeadlineError("the call's deadline has passed")
        call.sent.append(signature)
        self.sent.append(SentRequest(signature[0], signature[1], endpoint.name))
        seconds = left_ns / _NS_PER_SECOND
        kwargs["timeout"] = (seconds, seconds)
        kwargs["allow_redirects"] = False
        response = super().send(request, **kwargs)
        exact = ExactJsonResponse()
        exact.__dict__.update(response.__dict__)
        return exact
