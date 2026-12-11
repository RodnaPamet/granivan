"""The spool writer (Step 0d2, the twin of packages/ledger/src/spool/writer.ts).

``seal(record)`` prepares the record, encodes its line and queues it; one flusher writes every
queued line (one write each, O_APPEND), fsyncs once, and only then tells each caller
"accepted" (group commit, queue order). A new file's directory is fsynced before its first
line is acknowledged. Any write or fsync error refuses every line of that flush with
LEDGER_SPOOL_UNWRITABLE, closes the file for good and reports UNWRITABLE to the sealer;
nothing is acknowledged on an error path. A refused record may still be sealed later if its
bytes reached disk (D1): a refusal means "not acknowledged", never "absent".
"""

from __future__ import annotations

import asyncio
import os
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Final, Literal, cast

from granivan_core.ledger.codes import LedgerError
from granivan_core.ledger.config import (
    Binding,
    absolute_path_option,
    binding_option,
    config_invalid,
    database_option,
    process_name_option,
)
from granivan_core.ledger.record import LedgerRecordInput, prepare_record
from granivan_core.ledger.record_types import RecordTypeRegistry
from granivan_core.ledger.spool.files import ensure_spool_dir, list_spool_dir, spool_file_name
from granivan_core.ledger.spool.fs import (
    FLAG_CREATE,
    OS_SPOOL_FS,
    SPOOL_FILE_MODE,
    SpoolFileHandle,
    SpoolFs,
    fsync_dir,
)
from granivan_core.ledger.spool.line import SpoolContext, encode_spool_line
from granivan_core.ledger.spool.lock import HeldLock, LockEvent, acquire_lock
from granivan_core.ledger.spool.process_info import ProcessInfo, default_process_info

ROTATE_AT_BYTES: Final = 67_108_864
ROTATE_AT_LINES: Final = 100_000


@dataclass(frozen=True, slots=True)
class SpoolHealth:
    """TS's ``{state: 'UNWRITABLE', code: 'LEDGER_SPOOL_UNWRITABLE'} | {state: 'OK'}``."""

    state: Literal["OK", "UNWRITABLE"]
    code: Literal["LEDGER_SPOOL_UNWRITABLE"] | None = None


SPOOL_OK: Final = SpoolHealth("OK")
SPOOL_UNWRITABLE: Final = SpoolHealth("UNWRITABLE", "LEDGER_SPOOL_UNWRITABLE")


@dataclass(frozen=True, slots=True)
class RotateAt:
    """Tests only: smaller rotation limits."""

    bytes: int
    lines: int


@dataclass(frozen=True, slots=True, kw_only=True)
class SpoolOptions:
    spool_root: str
    binding: Binding
    database: str
    process_name: str
    registry: RecordTypeRegistry
    fs: SpoolFs | None = None
    process_info: ProcessInfo | None = None
    #: Wakes an in-process sealer, or signals the child.
    on_accepted: Callable[[], None] | None = None
    #: Reports UNWRITABLE / OK to the sealer (G25).
    on_spool_health: Callable[[SpoolHealth], None] | None = None
    on_lock_event: Callable[[LockEvent], None] | None = None
    rotate_at: RotateAt | None = None


@dataclass(frozen=True, slots=True)
class SealAccepted:
    spool_id: str
    chain_id: str
    file_seq: int


@dataclass(frozen=True, slots=True)
class SpoolOwner:
    """The process that owns a spool directory: its pid and start token."""

    pid: int
    start_token: str


@dataclass(slots=True)
class _Queued:
    data: bytes
    spool_id: str
    chain_id: str
    future: asyncio.Future[SealAccepted]


@dataclass(slots=True)
class _Active:
    handle: SpoolFileHandle
    file_seq: int
    bytes: int = 0
    lines: int = 0


def _optional_callable(key: str, value: object) -> None:
    if value is not None and not callable(value):
        config_invalid(key, "must be a function")


@dataclass(slots=True)
class _State:
    queue: list[_Queued] = field(default_factory=lambda: [])
    active: _Active | None = None
    flushing: asyncio.Task[None] | None = None
    closed: bool = False
    unhealthy: bool = False


async def _create_spool_file(
    fs: SpoolFs, directory: str, process_name: str, file_seq: int
) -> _Active:
    """A new owner never appends to an old file: it creates max(file_seq) + 1."""
    path = os.path.join(directory, spool_file_name(process_name, file_seq))
    handle = await fs.open(path, FLAG_CREATE, SPOOL_FILE_MODE)
    try:
        await handle.fsync()
        await fsync_dir(fs, directory)
    except BaseException:
        try:
            await handle.close()
        except OSError:
            pass
        raise
    return _Active(handle, file_seq)


class SpoolWriter:
    """Made by ``open_spool``; ``seal`` resolves only after its line's fsync."""

    def __init__(
        self,
        *,
        fs: SpoolFs,
        directory: str,
        ctx: SpoolContext,
        registry: RecordTypeRegistry,
        lock: HeldLock,
        active: _Active,
        rotate: RotateAt,
        options: SpoolOptions,
    ) -> None:
        self._fs = fs
        self._dir = directory
        self._ctx = ctx
        self._registry = registry
        self._lock = lock
        self._next_seq = active.file_seq + 1
        self._rotate = rotate
        self._options = options
        self._s = _State(active=active)
        self.owner: Final = SpoolOwner(lock.identity.pid, lock.identity.start_token)

    async def _create_file(self) -> _Active:
        file_seq = self._next_seq
        self._next_seq += 1
        return await _create_spool_file(self._fs, self._dir, self._ctx.process, file_seq)

    def _report(self, h: SpoolHealth) -> None:
        cb = self._options.on_spool_health
        if cb is None:
            return
        try:
            cb(h)
        except Exception:  # noqa: S110 - a sink that raises must not change what is acknowledged
            pass

    async def _flush_once(self, batch: list[_Queued]) -> None:
        s = self._s
        try:
            if s.active is not None and (
                s.active.bytes >= self._rotate.bytes or s.active.lines >= self._rotate.lines
            ):
                old = s.active
                s.active = None
                await old.handle.close()
            if s.active is None:
                s.active = await self._create_file()
            active = s.active
            for q in batch:
                n = await active.handle.write(q.data)
                if n != len(q.data):
                    raise OSError(f"short write: {n} of {len(q.data)} bytes")
                active.bytes += n
                active.lines += 1
            await active.handle.fsync()
        except Exception as err:
            failed = s.active
            s.active = None
            if failed is not None:
                try:
                    await failed.handle.close()
                except OSError:
                    pass
            s.unhealthy = True
            self._report(SPOOL_UNWRITABLE)
            for q in batch:
                if not q.future.done():
                    q.future.set_exception(
                        LedgerError(
                            "LEDGER_SPOOL_UNWRITABLE",
                            f"the line was not written and fsynced: {err}",
                            q.spool_id,
                        )
                    )
            return
        if s.unhealthy:
            s.unhealthy = False
            self._report(SPOOL_OK)
        for q in batch:
            if not q.future.done():
                q.future.set_result(SealAccepted(q.spool_id, q.chain_id, active.file_seq))
        cb = self._options.on_accepted
        if cb is not None:
            try:
                cb()
            except Exception:  # noqa: S110 - as above
                pass

    async def _drain(self) -> None:
        s = self._s
        try:
            while s.queue:
                batch = s.queue[:]
                s.queue.clear()
                await self._flush_once(batch)
        finally:
            s.flushing = None
            if s.queue:
                self._kick()

    def _kick(self) -> None:
        if self._s.flushing is not None:
            return
        self._s.flushing = asyncio.get_running_loop().create_task(self._drain())

    async def seal(self, record: LedgerRecordInput) -> SealAccepted:
        spool_id = str(uuid.uuid4())
        if self._s.closed:
            raise LedgerError("LEDGER_SPOOL_UNWRITABLE", "CLOSED", spool_id)
        prepared = prepare_record(record, self._registry)
        data, _ = encode_spool_line(prepared, spool_id, self._ctx)
        future: asyncio.Future[SealAccepted] = asyncio.get_running_loop().create_future()
        self._s.queue.append(_Queued(data, spool_id, prepared.chain_id, future))
        self._kick()
        return await future

    async def close(self) -> None:
        s = self._s
        if s.closed:
            return
        s.closed = True
        while s.flushing is not None:
            await asyncio.shield(s.flushing)
        if s.active is not None:
            a = s.active
            s.active = None
            try:
                await a.handle.close()
            except OSError:
                pass
        await self._lock.release()


async def open_spool(options: SpoolOptions) -> SpoolWriter:
    """Validates, checks the directories, takes the owner lock and creates max + 1."""
    spool_root = absolute_path_option("spool_root", options.spool_root)
    binding = binding_option(options.binding)
    database = database_option(options.database, binding)
    process_name = process_name_option(options.process_name)
    registry = cast("object", options.registry)
    if registry is None:
        config_invalid("registry", "is required")
    if not isinstance(registry, RecordTypeRegistry):
        config_invalid("registry", "must be a RecordTypeRegistry")
    _optional_callable("on_accepted", options.on_accepted)
    _optional_callable("on_spool_health", options.on_spool_health)
    _optional_callable("on_lock_event", options.on_lock_event)
    fs = options.fs if options.fs is not None else OS_SPOOL_FS
    info = options.process_info if options.process_info is not None else default_process_info()
    rotate = options.rotate_at or RotateAt(ROTATE_AT_BYTES, ROTATE_AT_LINES)
    ctx = SpoolContext(process_name, binding, database)

    directory = await ensure_spool_dir(fs, spool_root, binding, process_name)
    lock = await acquire_lock(
        fs=fs,
        directory=directory,
        info=info,
        kind="owner",
        process_name=process_name,
        on_event=options.on_lock_event,
    )
    try:
        listing = await list_spool_dir(fs, directory, process_name)
    except BaseException:
        await lock.release()
        raise
    next_seq = (listing.files[-1].file_seq if listing.files else 0) + 1
    try:
        active = await _create_spool_file(fs, directory, process_name, next_seq)
    except Exception as err:
        await lock.release()
        raise LedgerError(
            "LEDGER_SPOOL_UNWRITABLE", f"cannot create the first spool file: {err}"
        ) from err
    return SpoolWriter(
        fs=fs,
        directory=directory,
        ctx=ctx,
        registry=registry,
        lock=lock,
        active=active,
        rotate=rotate,
        options=options,
    )
