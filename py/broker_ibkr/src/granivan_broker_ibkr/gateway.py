"""One ib_async connection to IB Gateway, on its own event loop (Step 1b0 items 4 and 6).

ib_async is asyncio; the MCP server answers one line at a time on its own thread. A
``GatewaySession`` runs one event loop on one daemon thread, and every call into ib_async
is a coroutine submitted to it with a deadline (``run``). A call that misses its deadline
is cancelled and raises ``ReadTimeoutError``: a failed read, never an empty answer (G18),
and never sent again (G7).

``open`` connects with the role's clientId (read-only for ibkr-read; ibkr-orders, Step
1b2, connects with ``readonly`` false, the only session that may place), and asks for
nothing at start (``StartupFetchNONE``: no positions, orders or account updates the
service did not ask for), then runs the health check (``health.check``). A connect that
fails is "not started" when TCP never came up and "unhealthy" when it did
(``TrackingConnection`` records which). The session is opened again, with its health
check, on the first call after the connection drops (item 4: "on every reconnect").

``ib.RaiseRequestErrors`` is set, so an IBKR refusal of a request raises ``RequestError``
in the caller rather than answering an empty list.

The connection object is a constructor argument: the service passes ``TrackingConnection``
(a socket), the tests a cassette's ``FakeConnection`` (no socket).
"""

from __future__ import annotations

import asyncio
import concurrent.futures
import contextlib
import threading
from collections.abc import Awaitable, Callable, Coroutine
from typing import Any, Final, Protocol, cast

from ib_async import IB, StartupFetchNONE
from ib_async.connection import Connection

from granivan_broker_ibkr import health
from granivan_broker_ibkr.health import Health

_MS_PER_S: Final = 1_000
_SETTLE_TURNS: Final = 3


class ReadTimeoutError(TimeoutError):
    """A call into ib_async that missed its deadline; it was cancelled, not resent. For a
    write (Step 1b2) the request may have reached the gateway: its outcome is unknown."""


class GatewayConnection(Protocol):
    """What the session needs of a connection besides ib_async's own use of it: whether
    TCP ever came up. ib_async uses the rest (``connectAsync``, ``sendMsg``, ``disconnect``,
    ``isConnected``, ``reset`` and the ``hasData`` and ``disconnected`` events)."""

    @property
    def established(self) -> bool: ...


class TrackingConnection(Connection):
    """ib_async's socket connection, which also records whether TCP ever came up."""

    def __init__(self) -> None:
        self.established = False
        super().__init__()

    def connection_made(self, transport: asyncio.BaseTransport) -> None:
        self.established = True
        super().connection_made(transport)


type ConnectionFactory = Callable[[], GatewayConnection]


class _LoopThread:
    def __init__(self) -> None:
        self.loop = asyncio.new_event_loop()
        self._thread = threading.Thread(target=self._run, name="ibkr-gateway-loop", daemon=True)
        self._thread.start()

    def _run(self) -> None:
        asyncio.set_event_loop(self.loop)
        self.loop.run_forever()

    def submit[T](self, coro: Coroutine[Any, Any, T], timeout_s: float) -> T:
        future = asyncio.run_coroutine_threadsafe(coro, self.loop)
        try:
            return future.result(timeout=timeout_s)
        except concurrent.futures.TimeoutError:
            future.cancel()
            self._settle()
            raise ReadTimeoutError("the call missed its deadline") from None
        except concurrent.futures.CancelledError:
            raise ReadTimeoutError("the call was cancelled") from None

    def _settle(self) -> None:
        """Let a cancelled call run its cleanup (a cancel IBKR is owed) before answering."""

        async def turns() -> None:
            for _ in range(_SETTLE_TURNS):
                await asyncio.sleep(0)

        with contextlib.suppress(concurrent.futures.TimeoutError):
            asyncio.run_coroutine_threadsafe(turns(), self.loop).result(timeout=1.0)

    def close(self) -> None:
        self.loop.call_soon_threadsafe(self.loop.stop)
        self._thread.join(timeout=5)


class GatewaySession:
    """One clientId's connection to IB Gateway."""

    def __init__(
        self,
        *,
        host: str,
        port: int,
        client_id: int,
        expected_account: str,
        connect_timeout_ms: int,
        health_deadline_ms: int,
        connection_factory: ConnectionFactory = TrackingConnection,
        readonly: bool = True,
    ) -> None:
        self._host = host
        self._port = port
        self._client_id = client_id
        self._expected = expected_account
        self._connect_s = connect_timeout_ms / _MS_PER_S
        self._health_s = health_deadline_ms / _MS_PER_S
        self._factory = connection_factory
        self._readonly = readonly
        self._thread = _LoopThread()
        self._ib: IB | None = None
        self.opens = 0

    @property
    def ready(self) -> bool:
        return self._ib is not None and self._ib.isConnected()

    def open(self) -> Health:
        """Connect and check health; a session that is not healthy is left closed."""
        self.opens += 1
        budget = self._connect_s + self._health_s + 1.0
        try:
            return self._thread.submit(self._open(), budget)
        except ReadTimeoutError:
            return Health("unhealthy", "open_timeout")

    async def _open(self) -> Health:
        self._drop()
        ib = IB()
        ib.RaiseRequestErrors = True
        conn = self._factory()
        # The client listens on its own connection's events (eventkit ships no type stubs,
        # so they are moved as attributes): the new connection takes them.
        events, target = vars(ib.client.conn), vars(conn)
        target["hasData"] = events["hasData"]
        target["disconnected"] = events["disconnected"]
        ib.client.conn = cast(Connection, conn)
        try:
            await ib.connectAsync(
                self._host,
                self._port,
                clientId=self._client_id,
                timeout=self._connect_s,
                readonly=self._readonly,
                fetchFields=StartupFetchNONE,
            )
        except (TimeoutError, ConnectionError, OSError, ValueError, RuntimeError):
            ib.disconnect()
            return health.classify_connect_failure(
                tcp_established=conn.established, reason="connect_failed"
            )
        result = await health.check(ib, expected_account=self._expected, deadline_s=self._health_s)
        if not result.healthy:
            ib.disconnect()
            return result
        self._ib = ib
        return result

    def _drop(self) -> None:
        ib, self._ib = self._ib, None
        if ib is not None:
            ib.disconnect()

    def run[T](self, call: Callable[[IB], Awaitable[T]], deadline_ms: int) -> T:
        """``call`` on the open connection, within ``deadline_ms``; raises on a timeout."""
        ib = self._ib
        if ib is None or not ib.isConnected():
            raise ConnectionError("the gateway session is not open")

        async def go() -> T:
            return await call(ib)

        return self._thread.submit(go(), deadline_ms / _MS_PER_S)

    def close(self) -> None:
        async def drop() -> None:
            self._drop()

        try:
            self._thread.submit(drop(), 5.0)
        finally:
            self._thread.close()
