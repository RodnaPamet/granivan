"""Transports for MCP over stdio (Step 1a) and over TCP (Step 1a2).

A client talks to a server through a ``ClientTransport``: ``send`` one line, ``receive``
the next line or None when nothing arrives within the timeout. Two exist:

- ``InProcessTransport`` hands each line, as bytes, to a server's ``handle_line`` in the
  same process and queues what it answers. It still passes JSON text both ways, so a test
  over it exercises the same framing, validation and gates as one over a pipe; it is the
  fast path for tests. A request the server leaves unanswered is a timeout at once.
- ``SubprocessTransport`` starts a server process and speaks to its stdin and stdout.
  Its stderr is the child's log and is passed through; nothing but messages is read from
  stdout. A reader thread queues stdout lines so a receive can time out.

- ``TcpTransport`` connects to a server that ``serve_tcp`` runs, with the same framing:
  one JSON-RPC message per line. The dev stack (Step 1a2) reaches its fake brokers this way,
  and the broker services of Steps 1b and 1b2 serve it too.

``serve_stdio`` is the server's loop over its own stdin and stdout. ``serve_tcp`` accepts
exactly one client at a time and closes a second connection at once, unanswered (§3.5:
an order service has exactly one client, its Executor), and tells ``on_refused`` so the
service can log it. When the client goes, the next connection is served.

An order service (Step 1b2) also authenticates its one client: its line handler raises
``DropConnectionError`` to close the connection unanswered (a first line without the
client token), and ``first_line_timeout_ms`` closes a connection that sends no first line
in time, so a silent connection cannot hold the one client slot.

Timeouts are integer milliseconds. The timeout is measured by ``queue.Queue.get``, which
uses the process's monotonic clock for a duration only (G3 allows durations; nothing here
stores or compares a wall-clock time).
"""

from __future__ import annotations

import queue
import socket
import subprocess
import threading
from collections import deque
from collections.abc import Callable, Mapping, Sequence
from typing import BinaryIO, Final, Protocol

from granivan_core.mcp import jsonrpc

LineHandler = Callable[[bytes], list[bytes]]

_EOF: Final = b""


class TransportClosedError(ConnectionError):
    """The other end is gone: end of file, a broken pipe, or a closed transport."""


class DropConnectionError(ConnectionError):
    """Raised by a ``serve_tcp`` line handler: close this client's connection unanswered."""


class ClientTransport(Protocol):
    def send(self, line: bytes) -> None:
        """Send one encoded message (ending in a newline). TransportClosedError if gone."""
        ...

    def receive(self, timeout_ms: int) -> bytes | None:
        """The next line, or None if none arrives in time. TransportClosedError at EOF."""
        ...

    def close(self) -> object:
        """Close this end; what it answers (a child's exit code) is the transport's own."""
        ...


class InProcessTransport:
    """A client end wired straight to a server's line handler in this process."""

    def __init__(self, handler: LineHandler) -> None:
        self._handler = handler
        self._inbox: deque[bytes] = deque()
        self._closed = False
        self.sent: list[bytes] = []

    def send(self, line: bytes) -> None:
        if self._closed:
            raise TransportClosedError("transport closed")
        self.sent.append(line)
        self._inbox.extend(self._handler(line))

    def receive(self, timeout_ms: int) -> bytes | None:
        del timeout_ms  # nothing more can arrive later: the server answered synchronously
        if self._closed:
            raise TransportClosedError("transport closed")
        return self._inbox.popleft() if self._inbox else None

    def close(self) -> None:
        self._closed = True


class SubprocessTransport:
    """A client end over a child process's stdin and stdout."""

    def __init__(
        self,
        argv: Sequence[str],
        *,
        env: Mapping[str, str] | None = None,
        cwd: str | None = None,
    ) -> None:
        self._proc = subprocess.Popen(  # noqa: S603 (argv is the caller's, never a shell)
            list(argv),
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            env=None if env is None else dict(env),
            cwd=cwd,
        )
        self._lines: queue.Queue[bytes] = queue.Queue()
        self._closed = False
        self._reader = threading.Thread(target=self._read, daemon=True)
        self._reader.start()

    @property
    def process(self) -> subprocess.Popen[bytes]:
        return self._proc

    def _read(self) -> None:
        out = self._proc.stdout
        if out is None:
            self._lines.put(_EOF)
            return
        while True:
            line = out.readline(jsonrpc.MAX_LINE_BYTES + 1)
            if not line:
                self._lines.put(_EOF)
                return
            self._lines.put(line)

    def send(self, line: bytes) -> None:
        stdin = self._proc.stdin
        if self._closed or stdin is None:
            raise TransportClosedError("transport closed")
        try:
            stdin.write(line)
            stdin.flush()
        except (BrokenPipeError, ValueError, OSError) as e:
            raise TransportClosedError("the server's stdin is closed") from e

    def receive(self, timeout_ms: int) -> bytes | None:
        if self._closed:
            raise TransportClosedError("transport closed")
        try:
            line = self._lines.get(timeout=timeout_ms / 1000)
        except queue.Empty:
            return None
        if line == _EOF:
            self._lines.put(_EOF)  # every later receive sees the end too
            raise TransportClosedError("the server closed its stdout")
        return line

    def close(self, wait_ms: int = 5000) -> int:
        """Close stdin, wait for the child, kill it if it does not exit. Its exit code."""
        self._closed = True
        if self._proc.stdin is not None:
            try:
                self._proc.stdin.close()
            except OSError:
                pass
        try:
            return self._proc.wait(timeout=wait_ms / 1000)
        except subprocess.TimeoutExpired:
            self._proc.kill()
            return self._proc.wait()
        finally:
            if self._proc.stdout is not None:
                self._proc.stdout.close()


class TcpTransport:
    """A client end over one TCP connection to a ``serve_tcp`` server."""

    def __init__(self, host: str, port: int, *, connect_timeout_ms: int) -> None:
        try:
            self._sock = socket.create_connection((host, port), timeout=connect_timeout_ms / 1000)
        except OSError as e:
            raise TransportClosedError("could not connect") from e
        self._sock.settimeout(None)
        self._reader_file = self._sock.makefile("rb")
        self._lines: queue.Queue[bytes] = queue.Queue()
        self._closed = False
        self._reader = threading.Thread(target=self._read, daemon=True)
        self._reader.start()

    def _read(self) -> None:
        try:
            while True:
                line = self._reader_file.readline(jsonrpc.MAX_LINE_BYTES + 1)
                if not line:
                    break
                self._lines.put(line)
        except (OSError, ValueError):
            pass
        self._lines.put(_EOF)

    def send(self, line: bytes) -> None:
        if self._closed:
            raise TransportClosedError("transport closed")
        try:
            self._sock.sendall(line)
        except OSError as e:
            raise TransportClosedError("the connection is closed") from e

    def receive(self, timeout_ms: int) -> bytes | None:
        if self._closed:
            raise TransportClosedError("transport closed")
        try:
            line = self._lines.get(timeout=timeout_ms / 1000)
        except queue.Empty:
            return None
        if line == _EOF:
            self._lines.put(_EOF)
            raise TransportClosedError("the server closed the connection")
        return line

    def close(self) -> None:
        self._closed = True
        try:
            self._sock.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass
        self._sock.close()


class TcpServer:
    """``serve_tcp``'s listening socket: its bound port, and ``close`` to stop serving."""

    def __init__(self, host: str, port: int) -> None:
        self._listener = socket.create_server((host, port), reuse_port=False)
        self.port: int = self._listener.getsockname()[1]
        self._closed = threading.Event()
        self.refused = 0
        """Connections closed at once because a client was already connected."""

    def close(self) -> None:
        self._closed.set()
        try:
            self._listener.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass
        self._listener.close()

    def serve(
        self,
        handle: LineHandler,
        on_session: Callable[[], None] | None = None,
        *,
        on_refused: Callable[[], None] | None = None,
        first_line_timeout_ms: int | None = None,
    ) -> None:
        """Accept until closed. One client at a time; a second is closed unanswered.

        The one client slot is held from the accept until the served connection is done,
        and is freed before that connection is closed: a client that has seen the server
        close its connection (a dropped first line, a silent connection, the end of its
        session) finds the slot free when it connects again, however late the serving
        thread itself ends. Freeing it after the close, or on the thread's end, refused
        such a reconnect as a second connection when the thread had not ended yet.
        """
        busy = threading.Event()
        while not self._closed.is_set():
            try:
                conn, _ = self._listener.accept()
            except OSError:
                return
            if busy.is_set():
                self.refused += 1
                conn.close()
                if on_refused is not None:
                    on_refused()
                continue
            busy.set()
            if on_session is not None:
                on_session()
            threading.Thread(
                target=_serve_connection,
                args=(handle, conn, first_line_timeout_ms, busy.clear),
                daemon=True,
            ).start()


def _serve_connection(
    handle: LineHandler,
    conn: socket.socket,
    first_line_timeout_ms: int | None,
    release: Callable[[], None],
) -> None:
    """Serve one connection; ``release`` frees the client slot before the socket closes."""
    with conn, conn.makefile("rb") as reader, conn.makefile("wb") as writer:
        try:
            if first_line_timeout_ms is not None:
                # The first line must come in time; a silent connection is closed (OSError).
                conn.settimeout(first_line_timeout_ms / 1000)
                first = reader.readline(jsonrpc.MAX_LINE_BYTES + 1)
                conn.settimeout(None)
                if not first:
                    return
                for answer in handle(first):
                    writer.write(answer)
                writer.flush()
            serve_stdio(handle, reader, writer)
        except (OSError, ValueError):  # DropConnectionError is an OSError: closed unanswered
            return
        finally:
            # Runs before the ``with`` closes the socket: the slot is free before the
            # client can see the close.
            release()


def serve_tcp(
    handle: LineHandler,
    host: str,
    port: int,
    *,
    on_session: Callable[[], None] | None = None,
    ready: Callable[[TcpServer], None] | None = None,
    on_refused: Callable[[], None] | None = None,
    first_line_timeout_ms: int | None = None,
) -> None:
    """Serve ``handle`` on host:port until the server is closed (one client at a time)."""
    server = TcpServer(host, port)
    if ready is not None:
        ready(server)
    server.serve(
        handle, on_session, on_refused=on_refused, first_line_timeout_ms=first_line_timeout_ms
    )


def serve_stdio(handle: LineHandler, stdin: BinaryIO, stdout: BinaryIO) -> None:
    """Read lines from stdin until end of file; write each answer line to stdout.

    A line over the limit is read to its end and answered with a parse error (-32700, id
    null) without being decoded.
    """
    while True:
        line = stdin.readline(jsonrpc.MAX_LINE_BYTES + 1)
        if not line:
            return
        if len(line) > jsonrpc.MAX_LINE_BYTES and not line.endswith(b"\n"):
            while True:  # discard the rest of the oversized line
                rest = stdin.readline(jsonrpc.MAX_LINE_BYTES)
                if not rest or rest.endswith(b"\n"):
                    break
            answers = [jsonrpc.encode_message(jsonrpc.error(None, -32700, "line over the limit"))]
        else:
            answers = handle(line)
        for answer in answers:
            stdout.write(answer)
        stdout.flush()
