"""The sealer (Step 0d2, the twin of packages/ledger/src/sealer/sealer.ts): moves spooled lines
into the append function, strictly in order, and keeps every status row it owns fresh (OD-86).
It runs in-process or as a child of the process it seals for (child.py), so it can be stopped
alone without freezing the writer.

A pass: read the database time; read new lines (reader rules); seal pending lines in order;
on a refusal record FAILURE and either retry the same line after a back-off (retryable) or halt
for good (terminal: a person repairs the spool, never a skip); then write SEEN (or, while the
writer reports the spool unwritable, FAILURE LEDGER_SPOOL_UNWRITABLE) on every owned row;
delete closed files whose every line is sealed; wait pass_interval_ms or a wake(). No instant
comes from the process clock (G3): every stored time is the database's; the monotonic clock
only paces back-offs.

Events are dicts with TypeScript's type names and field names (camelCase), so a child's event
lines read the same in both languages.
"""

from __future__ import annotations

import asyncio
import os
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from typing import Literal, TypedDict, cast

from granivan_core.clock import Clock
from granivan_core.instant import Instant
from granivan_core.ledger.chain import SYSTEM_CHAIN, is_chain_id
from granivan_core.ledger.codes import LedgerCode, LedgerDbError, LedgerError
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
from granivan_core.ledger.db import classify
from granivan_core.ledger.record_types import RecordTypeRegistry
from granivan_core.ledger.sealer.db_port import SealerDbPort
from granivan_core.ledger.spool.files import SpoolFileEntry, check_spool_dir, list_spool_dir
from granivan_core.ledger.spool.fs import OS_SPOOL_FS, SpoolFs, errno_of, fsync_dir
from granivan_core.ledger.spool.line import SpoolContext, SpoolLineRecord
from granivan_core.ledger.spool.lock import HeldLock, LockEvent, acquire_lock, lock_held_by
from granivan_core.ledger.spool.process_info import ProcessInfo, default_process_info
from granivan_core.ledger.spool.reader import TornTailCut, read_spool_file
from granivan_core.ledger.spool.writer import SpoolHealth, SpoolOwner


# The keys are TypeScript's field names (camelCase), so an event reads the same in both.
class SealerSealed(TypedDict):
    type: Literal["sealer.sealed"]
    chainId: str
    seq: str
    replayed: bool


class SealerFailure(TypedDict):
    type: Literal["sealer.failure"]
    chainId: str
    code: str
    retry: bool


class SealerHalted(TypedDict):
    type: Literal["sealer.halted"]
    code: str
    file: str | None
    line: int | None


class SealerStatusWriteFailed(TypedDict):
    type: Literal["sealer.status_write_failed"]
    chainId: str
    code: str


class SealerFileDeleted(TypedDict):
    type: Literal["sealer.file_deleted"]
    file: str


class SealerPassFailed(TypedDict):
    type: Literal["sealer.pass_failed"]
    code: str


class SealerIdle(TypedDict):
    type: Literal["sealer.idle"]


SealerEvent = (
    SealerSealed
    | SealerFailure
    | SealerHalted
    | SealerStatusWriteFailed
    | SealerFileDeleted
    | SealerPassFailed
    | SealerIdle
    | TornTailCut
    | LockEvent
)

SealerState = Literal["IDLE", "RUNNING", "STOPPING", "STOPPED", "HALTED"]


@dataclass(frozen=True, slots=True, kw_only=True)
class SealerOptions:
    spool_root: str
    binding: Binding
    database: str
    #: The owner's name: rows are keyed on it.
    process_name: str
    #: The process that owns the spool directory: this process, or the parent of a child.
    owner: SpoolOwner
    db: SealerDbPort
    #: 1..60000.
    lock_timeout_ms: int
    #: 10..60000; the reader's seen limit must exceed twice this.
    pass_interval_ms: int
    #: Rows kept fresh besides "system" (may be empty).
    chains: Sequence[str]
    registry: RecordTypeRegistry
    #: monotonic_ns only.
    clock: Clock
    events: Callable[[SealerEvent], None]
    fs: SpoolFs | None = None
    process_info: ProcessInfo | None = None


@dataclass(slots=True)
class _FileState:
    entry: SpoolFileEntry
    cursor: int = 0
    spool_ids: list[str] = field(default_factory=lambda: [])
    #: Lines read from this file that are not yet sealed.
    unsealed: int = 0


@dataclass(frozen=True, slots=True)
class _PendingLine:
    line: SpoolLineRecord
    file_seq: int
    offset: int


@dataclass(frozen=True, slots=True)
class _PendingHalt:
    code: LedgerCode
    file: str
    offset: int
    detail: str


_Pending = _PendingLine | _PendingHalt


def _is_plain_ledger_error(err: BaseException) -> bool:
    """TS's ``err instanceof LedgerError``: there LedgerDbError is not a LedgerError."""
    return isinstance(err, LedgerError) and not isinstance(err, LedgerDbError)


def _earlier(a: str, b: str) -> str:
    return a if Instant.parse(a).compare(Instant.parse(b)) <= 0 else b


class Sealer:
    """Made by ``create_sealer``."""

    def __init__(self, options: SealerOptions) -> None:
        o = options
        self._spool_root = absolute_path_option("spool_root", o.spool_root)
        self._binding: Binding = binding_option(o.binding)
        self._database = database_option(o.database, self._binding)
        self._process_name = process_name_option(o.process_name)
        owner = cast("object", o.owner)
        if not isinstance(owner, SpoolOwner):
            config_invalid("owner", "is required")
        self._owner_pid = int_option("owner.pid", owner.pid, 1, 2**31 - 1)
        token = cast("object", owner.start_token)
        if not isinstance(token, str) or token == "":
            config_invalid("owner.start_token", "must be a non-empty string")
        self._owner_token = token
        if cast("object", o.db) is None:
            config_invalid("db", "is required")
        self._db = o.db
        lock_timeout_option(o.lock_timeout_ms)
        self._pass_interval_ms = int_option("pass_interval_ms", o.pass_interval_ms, 10, 60_000)
        chains = cast("object", o.chains)
        if chains is None:
            config_invalid("chains", "is required")
        if isinstance(chains, str) or not isinstance(chains, (list, tuple)):
            config_invalid("chains", "must be an array of chain ids")
        chain_list: list[object] = list(cast("Sequence[object]", chains))
        if not all(is_chain_id(c) for c in chain_list):
            config_invalid("chains", "must be an array of chain ids")
        registry = cast("object", o.registry)
        if not isinstance(registry, RecordTypeRegistry):
            config_invalid("registry", "must be a RecordTypeRegistry")
        self._registry = registry
        clock = cast("object", o.clock)
        if clock is None:
            config_invalid("clock", "is required")
        if not callable(getattr(clock, "monotonic_ns", None)):
            config_invalid("clock.monotonic_ns", "must be a function")
        self._clock = o.clock
        if not callable(cast("object", o.events)):
            config_invalid("events", "must be a function")
        self._emit_raw = o.events
        self._fs = o.fs if o.fs is not None else OS_SPOOL_FS
        self._info = o.process_info if o.process_info is not None else default_process_info()
        self._ctx = SpoolContext(self._process_name, self._binding, self._database)
        self._dir = os.path.join(self._spool_root, self._binding, self._process_name)

        self._state: SealerState = "IDLE"
        self._halt_code: str | None = None
        self._lock: HeldLock | None = None
        self._loop: asyncio.Task[None] | None = None
        self._waiting: asyncio.Event | None = None
        self._wake_requested = False
        self._spool_unwritable = False

        self._files: dict[int, _FileState] = {}
        self._pending: list[_Pending] = []
        self._first_seen_at: dict[str, str] = {}
        self._owned: set[str] = {SYSTEM_CHAIN, *cast("list[str]", chain_list)}
        #: Stored oldest_unsealed_at per owned row, read at start (the restart rule).
        self._stored_oldest: dict[str, str | None] = {}
        self._first_pass = True
        self._backoff_exp = 0
        self._retry_after_ns: int | None = None
        self._last_seen_round_ns = 0

    # -- public ---------------------------------------------------------------------------

    @property
    def state(self) -> SealerState:
        return self._state

    @property
    def halt_code(self) -> str | None:
        """A ledger code, or DB_<SQLSTATE> for an unexpected database refusal."""
        return self._halt_code

    async def start(self) -> None:
        if self._state != "IDLE":
            raise LedgerError("LEDGER_CONFIG_INVALID", f"start() in state {self._state}")
        self._state = "RUNNING"
        try:
            await check_spool_dir(self._fs, self._spool_root, self._binding, self._process_name)
            self._lock = await acquire_lock(
                fs=self._fs,
                directory=self._dir,
                info=self._info,
                kind="sealer",
                process_name=self._process_name,
                on_event=self._emit,
            )
            if not await self._owner_alive():
                raise LedgerError(
                    "LEDGER_SPOOL_NOT_OWNED",
                    f"no live owner lock of pid {self._owner_pid} in {self._dir}",
                )
            ident = await self._db.identity()
            if ident.database != self._database or ident.binding != self._binding:
                raise LedgerError(
                    "LEDGER_SPOOL_BINDING_MISMATCH",
                    f"the database is {ident.database} ({ident.binding}), the sealer is"
                    f" {self._database} ({self._binding})",
                )
            for r in await self._db.owned_rows(self._process_name):
                self._owned.add(r.chain_id)
                self._stored_oldest[r.chain_id] = r.oldest_unsealed_at
            await self._db.record_status(
                SYSTEM_CHAIN, "SEEN", None, self._stored_oldest.get(SYSTEM_CHAIN)
            )
            self._last_seen_round_ns = self._clock.monotonic_ns()
        except Exception as err:
            cls, code = classify(err)
            if not _is_plain_ledger_error(err) and cls == "TERMINAL":
                # A foreign system row (LEDGER_STATUS_NOT_OWNER): halt, so the row reads as it is.
                await self._halt(code, None, None)
                raise
            await self._release_lock()
            self._state = "STOPPED"
            raise
        self._loop = asyncio.get_running_loop().create_task(self._run())

    async def stop(self) -> None:
        """Finishes the append in flight, writes nothing after it, releases the lock."""
        if self._state == "IDLE":
            self._state = "STOPPED"
            return
        if self._state == "RUNNING":
            self._state = "STOPPING"
        if self._waiting is not None:
            self._waiting.set()
        if self._loop is not None:
            await asyncio.shield(self._loop)
        if self._state == "STOPPING":
            self._state = "STOPPED"
        await self._release_lock()

    def wake(self) -> None:
        """Runs a pass now (coalesced)."""
        if self._waiting is not None:
            self._waiting.set()
        else:
            self._wake_requested = True

    def report_spool_health(self, health: SpoolHealth) -> None:
        """The writer's spool health (in-process: on_spool_health; a child: over stdin)."""
        self._spool_unwritable = health.state == "UNWRITABLE"
        self.wake()

    # -- internals ------------------------------------------------------------------------

    def _emit(self, event: SealerEvent) -> None:
        try:
            self._emit_raw(event)
        except Exception:  # noqa: S110 - an event sink that raises never stops the sealer
            pass

    def _stopping(self) -> bool:
        return self._state in ("STOPPING", "STOPPED", "HALTED")

    async def _release_lock(self) -> None:
        lock, self._lock = self._lock, None
        if lock is not None:
            try:
                await lock.release()
            except OSError:
                pass

    def _oldest_for(self, chain: str) -> str | None:
        for p in self._pending:
            if isinstance(p, _PendingLine) and p.line.chain_id == chain:
                return self._first_seen_at.get(p.line.spool_id)
        return None

    def _oldest_after(self, index: int, chain: str) -> str | None:
        for p in self._pending[index + 1 :]:
            if isinstance(p, _PendingLine) and p.line.chain_id == chain:
                return self._first_seen_at.get(p.line.spool_id)
        return None

    async def _halt(self, code: str, file: str | None, line: int | None) -> None:
        self._halt_code = code
        for chain in sorted(self._owned):
            try:
                await self._db.record_status(chain, "FAILURE", code, self._oldest_for(chain))
            except Exception as err:
                self._emit(
                    {
                        "type": "sealer.status_write_failed",
                        "chainId": chain,
                        "code": classify(err)[1],
                    }
                )
        self._state = "HALTED"
        self._emit({"type": "sealer.halted", "code": code, "file": file, "line": line})
        await self._release_lock()

    async def _seen_round(self) -> bool:
        """SEEN (or FAILURE while the spool is unwritable) on every owned row; terminal halts."""
        self._last_seen_round_ns = self._clock.monotonic_ns()
        for chain in sorted(self._owned):
            try:
                if self._spool_unwritable:
                    await self._db.record_status(
                        chain, "FAILURE", "LEDGER_SPOOL_UNWRITABLE", self._oldest_for(chain)
                    )
                else:
                    await self._db.record_status(chain, "SEEN", None, self._oldest_for(chain))
            except Exception as err:
                cls, code = classify(err)
                self._emit({"type": "sealer.status_write_failed", "chainId": chain, "code": code})
                if cls == "TERMINAL":
                    await self._halt(code, None, None)
                    return False
        return True

    async def _owner_alive(self) -> bool:
        return await lock_held_by(
            self._fs, self._dir, self._info, "owner", self._owner_pid, self._owner_token
        )

    async def _read_spool(self, pass_time: str) -> bool:
        """Reads new lines. Returns False when the sealer halted on the directory itself."""
        try:
            listing = await list_spool_dir(self._fs, self._dir, self._process_name)
        except LedgerError as err:
            if _is_plain_ledger_error(err):
                await self._halt(err.code, None, None)
                return False
            raise
        if any(isinstance(p, _PendingHalt) for p in self._pending):
            return True  # nothing after a stop is read
        alive = await self._owner_alive()
        last = listing.files[-1] if listing.files else None
        seen_chains: set[str] = set()
        for entry in listing.files:
            st = self._files.get(entry.file_seq)
            if st is None:
                st = _FileState(entry)
                self._files[entry.file_seq] = st
            closed = not alive or last is None or entry.file_seq != last.file_seq
            r = await read_spool_file(
                self._fs,
                entry.path,
                from_=st.cursor,
                closed=closed,
                ctx=self._ctx,
                registry=self._registry,
            )
            for rl in r.lines:
                chain = rl.line.chain_id
                seen = pass_time
                if (
                    self._first_pass
                    and chain not in seen_chains
                    and self._oldest_for(chain) is None
                ):
                    stored = self._stored_oldest.get(chain)
                    if stored is not None:
                        seen = _earlier(stored, pass_time)
                seen_chains.add(chain)
                self._first_seen_at[rl.line.spool_id] = seen
                self._owned.add(chain)
                self._pending.append(_PendingLine(rl.line, entry.file_seq, rl.offset))
                st.spool_ids.append(rl.line.spool_id)
                st.unsealed += 1
            st.cursor = r.cursor
            if r.cut is not None:
                self._emit(r.cut)
            if r.stop is not None:
                self._pending.append(
                    _PendingHalt(r.stop.code, entry.path, r.stop.offset, r.stop.detail)
                )
                break
        # Forget files that no longer exist (deleted by this sealer).
        present = {f.file_seq for f in listing.files}
        for k in [k for k in self._files if k not in present]:
            del self._files[k]
        return True

    async def _seal_pending(self) -> bool:
        """Seals pending lines in order. Returns False when the sealer halted."""
        if self._retry_after_ns is not None and self._clock.monotonic_ns() < self._retry_after_ns:
            return True
        self._retry_after_ns = None
        interval_ns = self._pass_interval_ms * 1_000_000
        while self._pending and not self._stopping():
            p = self._pending[0]
            if isinstance(p, _PendingHalt):
                await self._halt(p.code, p.file, p.offset)
                return False
            if self._clock.monotonic_ns() - self._last_seen_round_ns > interval_ns:
                if not await self._seen_round():
                    return False
            chain = p.line.chain_id
            try:
                r = await self._db.append_and_record(
                    p.line, self._oldest_after(0, chain), self._spool_unwritable
                )
            except Exception as err:
                cls, code = classify(err)
                self._emit(
                    {
                        "type": "sealer.failure",
                        "chainId": chain,
                        "code": code,
                        "retry": cls == "RETRYABLE",
                    }
                )
                if cls == "TERMINAL":
                    st = self._files.get(p.file_seq)
                    await self._halt(code, None if st is None else st.entry.path, p.offset)
                    return False
                try:
                    await self._db.record_status(chain, "FAILURE", code, self._oldest_for(chain))
                except Exception as err2:
                    cls2, code2 = classify(err2)
                    self._emit(
                        {"type": "sealer.status_write_failed", "chainId": chain, "code": code2}
                    )
                    if cls2 == "TERMINAL":
                        await self._halt(code2, None, None)
                        return False
                factor = 2 ** min(self._backoff_exp, 4)
                self._backoff_exp += 1
                self._retry_after_ns = self._clock.monotonic_ns() + interval_ns * factor
                return True
            self._pending.pop(0)
            self._first_seen_at.pop(p.line.spool_id, None)
            st = self._files.get(p.file_seq)
            if st is not None:
                st.unsealed -= 1
            self._backoff_exp = 0
            self._emit(
                {
                    "type": "sealer.sealed",
                    "chainId": chain,
                    "seq": str(r.seq),
                    "replayed": r.replayed,
                }
            )
        return True

    async def _delete_sealed_files(self) -> None:
        """Deletes closed files whose every line is confirmed sealed."""
        alive = await self._owner_alive()
        every = sorted(self._files.values(), key=lambda f: f.entry.file_seq)
        last = every[-1] if every else None
        for st in every:
            closed = not alive or st is not last
            if not closed or st.unsealed != 0:
                continue
            if any(isinstance(p, _PendingHalt) and p.file == st.entry.path for p in self._pending):
                continue
            size = (await self._fs.lstat(st.entry.path)).size
            if size != st.cursor:
                continue  # bytes not read yet
            if await self._db.count_sealed(st.spool_ids) != len(st.spool_ids):
                continue
            try:
                await self._fs.unlink(st.entry.path)
            except OSError as err:
                if errno_of(err) != "ENOENT":
                    raise
            await fsync_dir(self._fs, self._dir)
            self._files.pop(st.entry.file_seq, None)
            self._emit({"type": "sealer.file_deleted", "file": st.entry.path})

    async def _pass(self) -> bool:
        for r in await self._db.owned_rows(self._process_name):
            self._owned.add(r.chain_id)
        pass_time = await self._db.db_time()
        if not await self._read_spool(pass_time):
            return False
        self._first_pass = False
        if not await self._seal_pending():
            return False
        if self._stopping():
            return True
        if not await self._seen_round():
            return False
        await self._delete_sealed_files()
        return True

    async def _wait(self, ms: int) -> None:
        event = asyncio.Event()
        self._waiting = event
        try:
            await asyncio.wait_for(event.wait(), ms / 1000)
        except TimeoutError:
            pass
        finally:
            self._waiting = None

    async def _run(self) -> None:
        while not self._stopping():
            try:
                if not await self._pass():
                    return
            except Exception as err:
                # A pass that failed outside an append (the database or the disk): try again.
                self._emit({"type": "sealer.pass_failed", "code": classify(err)[1]})
                if _is_plain_ledger_error(err):
                    await self._halt(cast("LedgerError", err).code, None, None)
                    return
            if self._stopping():
                return
            if self._wake_requested:
                self._wake_requested = False
                continue
            self._emit({"type": "sealer.idle"})
            backoff_left: int | None = None
            if self._retry_after_ns is not None:
                backoff_left = (self._retry_after_ns - self._clock.monotonic_ns()) // 1_000_000
            if backoff_left is not None and 0 < backoff_left < self._pass_interval_ms:
                await self._wait(backoff_left)
            else:
                await self._wait(self._pass_interval_ms)


def create_sealer(options: SealerOptions) -> Sealer:
    return Sealer(options)
