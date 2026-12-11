"""start_sealer_child (Step 0d2, OD-86; the twin of packages/ledger/src/sealer/child-handle.ts):
the parent's side of a sealer run as a child process, so a stopped sealer (SIGSTOP) never
freezes the writer in its parent.

Python has no Node-style IPC channel, so the channel is the child's stdin and stdout (spec
2.1.7, T5):

- The child is ``[sys.executable, "-I", "-m", "granivan_core.ledger.sealer.child_main"]``,
  started with the environment exactly ``{"LANG": "C.UTF-8"}``: the interpreter path is
  absolute, ``-I`` ignores every PYTHON* variable, and connect_role passes every connection
  argument, so no PG* variable is wanted.
- The options go as one canonical JSON line on stdin. The password never goes in argv, the
  environment or stdin: only its file path does (OD-91). The owner's start token goes with
  them; the owner's pid is never sent, because the child's owner is its parent (os.getppid()).
- Then stdin is the control channel: ``w`` (wake) and ``h OK`` / ``h UNWRITABLE`` (spool
  health), one per line. ``wake()`` and ``report_spool_health()`` only set flags; one task
  writes the latest health, then a pending wake, only when the pipe's write buffer is empty,
  so a stopped child cannot make the parent buffer without bound and the writer never waits.
- The child writes one canonical JSON line per message on stdout, the shapes of TS's
  ChildMessage: ``{"type": "started"}``, ``{"type": "start-failed", "code", "message"}``,
  ``{"type": "event", "event"}`` and ``{"type": "halted", "code"}``.
- Exit codes: 0 stopped (SIGTERM or stdin EOF), 3 halted, 1 a refused start, anything else a
  crash (0d2 does not restart it).
"""

from __future__ import annotations

import asyncio
import os
import signal
import sys
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Final, Literal, Protocol, cast

from granivan_core.canonical_json import canonical_json_text, parse_json
from granivan_core.ledger.chain import is_chain_id
from granivan_core.ledger.codes import LedgerError
from granivan_core.ledger.config import (
    Binding,
    absolute_path_option,
    binding_option,
    config_invalid,
    database_option,
    int_option,
    lock_timeout_option,
    process_name_option,
)
from granivan_core.ledger.sealer.sealer import SealerEvent
from granivan_core.ledger.spool.process_info import ProcessInfo, default_process_info
from granivan_core.ledger.spool.writer import SpoolHealth

CHILD_MODULE: Final = "granivan_core.ledger.sealer.child_main"
#: The child's lock wait plus five seconds bounds how long a stalled child can hold a chain lock.
SEALER_TRANSACTION_SLACK_MS: Final = 5000
CHILD_ENV: Final[Mapping[str, str]] = {"LANG": "C.UTF-8"}


@dataclass(frozen=True, slots=True, kw_only=True)
class SealerChildDb:
    """The arguments of connect_role, but the binding (the sealer's own)."""

    host: str
    port: int
    database: str
    role_base: str
    password_file: str
    ssl: bool
    connect_timeout_ms: int
    lock_wait_timeout_ms: int
    transaction_timeout_ms: int


@dataclass(frozen=True, slots=True, kw_only=True)
class SealerChildOptions:
    spool_root: str
    binding: Binding
    database: str
    process_name: str
    lock_timeout_ms: int
    pass_interval_ms: int
    chains: Sequence[str]
    db: SealerChildDb


@dataclass(frozen=True, slots=True)
class SealerChildExit:
    code: int | None
    #: The signal's name (SIGKILL), as TS reports it.
    signal: str | None
    halt_code: str | None


def _db_object(db: object) -> dict[str, object]:
    if isinstance(db, SealerChildDb):
        return {
            "connect_timeout_ms": db.connect_timeout_ms,
            "database": db.database,
            "host": db.host,
            "lock_wait_timeout_ms": db.lock_wait_timeout_ms,
            "password_file": db.password_file,
            "port": db.port,
            "role_base": db.role_base,
            "ssl": db.ssl,
            "transaction_timeout_ms": db.transaction_timeout_ms,
        }
    if isinstance(db, dict):
        return cast("dict[str, object]", db)
    config_invalid("db", "is required")


def validate_sealer_child_options(o: Mapping[str, object]) -> Mapping[str, object]:
    """The options as one JSON object (the line the child reads), each key checked; the
    password file is named, never read here."""
    absolute_path_option("spool_root", o.get("spool_root"))
    binding = binding_option(o.get("binding"))
    database = database_option(o.get("database"), binding)
    process_name_option(o.get("process_name"))
    lock_timeout_ms = lock_timeout_option(o.get("lock_timeout_ms"))
    int_option("pass_interval_ms", o.get("pass_interval_ms"), 10, 60_000)
    chains = o.get("chains")
    if chains is None:
        config_invalid("chains", "is required")
    if not isinstance(chains, list) or not all(
        is_chain_id(c) for c in cast("list[object]", chains)
    ):
        config_invalid("chains", "must be an array of chain ids")
    db = _db_object(o.get("db"))
    for key in ("host", "role_base"):
        v = db.get(key)
        if not isinstance(v, str) or v == "":
            config_invalid(f"db.{key}", "must be a non-empty string")
    absolute_path_option("db.password_file", db.get("password_file"))
    if not isinstance(db.get("ssl"), bool):
        config_invalid("db.ssl", "must be true or false")
    int_option("db.port", db.get("port"), 1, 65_535)
    int_option("db.connect_timeout_ms", db.get("connect_timeout_ms"), 100, 60_000)
    lock_wait = int_option("db.lock_wait_timeout_ms", db.get("lock_wait_timeout_ms"), 1, 60_000)
    tx = int_option("db.transaction_timeout_ms", db.get("transaction_timeout_ms"), 100, 300_000)
    if lock_wait >= tx:
        config_invalid("db.lock_wait_timeout_ms", "must be below db.transaction_timeout_ms")
    if db.get("database") != database:
        config_invalid("db", "must name the sealer's binding and database")
    if tx > lock_timeout_ms + SEALER_TRANSACTION_SLACK_MS:
        config_invalid(
            "db.transaction_timeout_ms",
            f"must be at most lock_timeout_ms + {SEALER_TRANSACTION_SLACK_MS}",
        )
    return o


def options_object(options: SealerChildOptions) -> dict[str, object]:
    return {
        "binding": options.binding,
        "chains": list(options.chains),
        "database": options.database,
        "db": _db_object(options.db),
        "lock_timeout_ms": options.lock_timeout_ms,
        "pass_interval_ms": options.pass_interval_ms,
        "process_name": options.process_name,
        "spool_root": options.spool_root,
    }


@dataclass(frozen=True, slots=True)
class ChildLaunch:
    argv: tuple[str, ...]
    env: Mapping[str, str]
    #: The first stdin line: the options and the owner's start token, never a password.
    options_line: bytes


def child_env(*, testing: bool, parent_env: Mapping[str, str] | None = None) -> dict[str, str]:
    """``{"LANG": "C.UTF-8"}``; a test child also gets GRANIVAN_TEST_DB_HOST, which its
    network guard reads, when the parent has it. Nothing else."""
    env = dict(CHILD_ENV)
    source = os.environ if parent_env is None else parent_env
    if testing and "GRANIVAN_TEST_DB_HOST" in source:
        env["GRANIVAN_TEST_DB_HOST"] = source["GRANIVAN_TEST_DB_HOST"]
    return env


def build_child_launch(
    options: SealerChildOptions,
    owner_start_token: str,
    *,
    python_argv: Sequence[str] | None = None,
    parent_env: Mapping[str, str] | None = None,
) -> ChildLaunch:
    obj = dict(validate_sealer_child_options(options_object(options)))
    obj["owner"] = {"startToken": owner_start_token}
    argv = (
        tuple(python_argv)
        if python_argv is not None
        else (sys.executable, "-I", "-m", CHILD_MODULE)
    )
    if not os.path.isabs(argv[0]):
        config_invalid("python_argv", "must start with an absolute interpreter path")
    return ChildLaunch(
        argv,
        child_env(testing=python_argv is not None, parent_env=parent_env),
        (canonical_json_text(obj) + "\n").encode("utf-8"),
    )


class ControlSink(Protocol):
    """The parent's end of the child's stdin."""

    def write(self, data: bytes) -> None: ...

    async def wait_empty(self) -> None:
        """Returns once nothing written is still buffered."""
        ...

    def is_closing(self) -> bool: ...


class StreamControlSink:
    """A StreamWriter whose drain() waits until its buffer is empty (high-water mark 0)."""

    def __init__(self, writer: asyncio.StreamWriter) -> None:
        self._writer = writer
        writer.transport.set_write_buffer_limits(high=0)

    def write(self, data: bytes) -> None:
        self._writer.write(data)

    async def wait_empty(self) -> None:
        await self._writer.drain()

    def is_closing(self) -> bool:
        return self._writer.is_closing()


class ControlChannel:
    """Coalesced control lines: the latest health, then a pending wake, written only when the
    sink's buffer is empty."""

    def __init__(self, sink: ControlSink) -> None:
        self._sink = sink
        self._wake = False
        self._health: Literal["OK", "UNWRITABLE"] | None = None
        self._dirty = asyncio.Event()
        self._task = asyncio.get_running_loop().create_task(self._run())

    def wake(self) -> None:
        self._wake = True
        self._dirty.set()

    def report(self, state: Literal["OK", "UNWRITABLE"]) -> None:
        self._health = state
        self._dirty.set()

    def close(self) -> None:
        self._task.cancel()

    async def _run(self) -> None:
        while True:
            await self._dirty.wait()
            try:
                await self._sink.wait_empty()
            except (ConnectionError, OSError):
                return
            self._dirty.clear()
            health, wake = self._health, self._wake
            self._health, self._wake = None, False
            if self._sink.is_closing():
                return
            if health is not None:
                self._sink.write(f"h {health}\n".encode("ascii"))
            if wake:
                self._sink.write(b"w\n")


class SealerChildHandle:
    def __init__(
        self,
        proc: asyncio.subprocess.Process,
        control: ControlChannel,
        exited: asyncio.Future[SealerChildExit],
        reader: asyncio.Task[None],
    ) -> None:
        self._proc = proc
        self._control = control
        self._reader = reader  # a strong reference: the loop holds tasks weakly
        self.pid: Final = proc.pid
        self.exited: Final = exited

    def _running(self) -> bool:
        return self._proc.returncode is None

    async def stop(self) -> SealerChildExit:
        """SIGTERM; the child runs stop() and exits 0."""
        if self._running():
            self._proc.send_signal(signal.SIGTERM)
        return await asyncio.shield(self.exited)

    def kill(self) -> None:
        """SIGKILL, for a shutdown stage whose budget ran out: the spool keeps every line."""
        if self._running():
            self._proc.kill()

    def wake(self) -> None:
        if self._running():
            self._control.wake()

    def report_spool_health(self, health: SpoolHealth) -> None:
        if self._running():
            self._control.report(health.state)


def _exit_of(returncode: int, halt_code: str | None) -> SealerChildExit:
    if returncode < 0:
        try:
            name = signal.Signals(-returncode).name
        except ValueError:
            name = str(-returncode)
        return SealerChildExit(None, name, halt_code)
    return SealerChildExit(returncode, None, halt_code)


async def start_sealer_child(
    options: SealerChildOptions,
    on_event: Callable[[SealerEvent], None],
    *,
    python_argv: Sequence[str] | None = None,
    process_info: ProcessInfo | None = None,
) -> SealerChildHandle:
    """Starts the child and returns once it reports ``started``. ``python_argv`` is for tests
    only (the guarded entry, tests/py/guarded_main.py); production passes none."""
    info = process_info if process_info is not None else default_process_info()
    owner_start_token = info.start_token(os.getpid())
    if owner_start_token is None:
        raise LedgerError("LEDGER_CONFIG_INVALID", "cannot read this process's start time")
    launch = build_child_launch(options, owner_start_token, python_argv=python_argv)
    proc = await asyncio.create_subprocess_exec(
        *launch.argv,
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=None,
        env=dict(launch.env),
    )
    stdin, stdout = proc.stdin, proc.stdout
    if stdin is None or stdout is None:
        raise LedgerError("LEDGER_CONFIG_INVALID", "the sealer child has no pipes")
    loop = asyncio.get_running_loop()
    started: asyncio.Future[None] = loop.create_future()
    exited: asyncio.Future[SealerChildExit] = loop.create_future()
    halt_code: list[str | None] = [None]

    def deliver(event: SealerEvent) -> None:
        try:
            on_event(event)
        except Exception:  # noqa: S110 - a sink that raises never stops the parent
            pass

    async def read_stdout() -> None:
        while True:
            raw = await stdout.readline()
            if not raw:
                break
            try:
                m = parse_json(raw.decode("utf-8").rstrip("\n"))
            except ValueError:
                continue  # not a message line; the child writes none
            if not isinstance(m, dict):
                continue
            msg = cast("dict[str, object]", m)
            t = msg.get("type")
            if t == "event" and isinstance(msg.get("event"), dict):
                deliver(cast("SealerEvent", msg["event"]))
            elif t == "halted":
                code = msg.get("code")
                halt_code[0] = code if isinstance(code, str) else None
            elif t == "started" and not started.done():
                started.set_result(None)
            elif t == "start-failed" and not started.done():
                message = msg.get("message")
                started.set_exception(
                    LedgerError(
                        "LEDGER_CONFIG_INVALID",
                        f"the sealer child refused to start: {message}",
                    )
                )
        rc = await proc.wait()
        if not started.done():
            started.set_exception(
                LedgerError(
                    "LEDGER_CONFIG_INVALID",
                    f"the sealer child exited before it started (code {rc})",
                )
            )
        exited.set_result(_exit_of(rc, halt_code[0]))

    reader = loop.create_task(read_stdout())
    stdin.write(launch.options_line)
    try:
        await stdin.drain()
    except (ConnectionError, OSError):
        pass
    control = ControlChannel(StreamControlSink(stdin))
    try:
        await started
    except BaseException:
        if proc.returncode is None:
            proc.kill()
        await asyncio.shield(exited)
        control.close()
        raise
    exited.add_done_callback(lambda _f: control.close())
    return SealerChildHandle(proc, control, exited, reader)
