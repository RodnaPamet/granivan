"""Transports for MCP over stdio (Step 1a).

A client talks to a server through a ``ClientTransport``: ``send`` one line, ``receive``
the next line or None when nothing arrives within the timeout. Two exist:

- ``InProcessTransport`` hands each line, as bytes, to a server's ``handle_line`` in the
  same process and queues what it answers. It still passes JSON text both ways, so a test
  over it exercises the same framing, validation and gates as one over a pipe; it is the
  fast path for tests. A request the server leaves unanswered is a timeout at once.
- ``SubprocessTransport`` starts a server process and speaks to its stdin and stdout.
  Its stderr is the child's log and is passed through; nothing but messages is read from
  stdout. A reader thread queues stdout lines so a receive can time out.

``serve_stdio`` is the server's loop over its own stdin and stdout.

Timeouts are integer milliseconds. The timeout is measured by ``queue.Queue.get``, which
uses the process's monotonic clock for a duration only (G3 allows durations; nothing here
stores or compares a wall-clock time).
"""

from __future__ import annotations

import queue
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
