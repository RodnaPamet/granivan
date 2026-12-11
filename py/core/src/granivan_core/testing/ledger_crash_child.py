"""The Python crash child of the cross-language crash tests (Step 0d2, spec 3.3, X4). Tests
only: started by packages/ledger/tests/cross-language/crash-replay.test.ts through
tests/py/guarded_main.py, never by a production process.

It reads one JSON start line on stdin, opens the spool of ``process_name`` (taking the owner
lock), seals ``count`` synthetic records tagged ``tag``, and writes one JSON line per event on
stdout. It kills itself with SIGKILL at the point ``mode`` names:

- ``after_ack_printed``: after the ``kill_after``-th acknowledgement was written and flushed,
  it writes ``about-to-kill`` and waits for the parent's reply line, so the parent has read
  every acknowledgement before the kill (0d's ordering rule).
- ``after_fsync``: inside the spool file system, right after the ``kill_after``-th file
  fsync returned and before ``SpoolWriter.seal`` resolved: that line is never acknowledged.
- ``after_append_commit``: after sealing ``count`` records it runs an in-process sealer whose
  database port, after the first append committed and returned, writes ``committed`` and
  ``about-to-kill`` and waits for the reply, before the sealer advances its cursor.
"""

from __future__ import annotations

import asyncio
import json
import os
import signal
import sys
from collections.abc import Sequence
from typing import Any, cast

from granivan_core.clock import SYSTEM_CLOCK
from granivan_core.ledger import LEDGER_RECORD_TYPES, LedgerRecordInput
from granivan_core.ledger.db import connect_role
from granivan_core.ledger.sealer.db_port import (
    AppendResult,
    PostgresSealerDbPort,
    SealerDbPort,
)
from granivan_core.ledger.sealer.sealer import SealerOptions, create_sealer
from granivan_core.ledger.spool.fs import OS_SPOOL_FS, SpoolDirHandle, SpoolFileHandle, SpoolFs
from granivan_core.ledger.spool.writer import SpoolOptions, open_spool


def emit(event: dict[str, object]) -> None:
    sys.stdout.write(json.dumps(event, sort_keys=True) + "\n")
    sys.stdout.flush()


async def handshake_then_kill() -> None:
    emit({"type": "about-to-kill"})
    await asyncio.to_thread(sys.stdin.readline)
    os.kill(os.getpid(), signal.SIGKILL)


class _KillingHandle:
    def __init__(self, inner: SpoolFileHandle, on_fsync: Any) -> None:
        self._inner = inner
        self._on_fsync = on_fsync
        self._written = False

    async def write(self, data: bytes) -> int:
        self._written = True
        return await self._inner.write(data)

    async def fsync(self) -> None:
        await self._inner.fsync()
        if self._written:  # a new file's first fsync, before any line, does not count
            self._written = False
            self._on_fsync()

    async def truncate(self, length: int) -> None:
        await self._inner.truncate(length)

    async def close(self) -> None:
        await self._inner.close()


class KillAfterFsync:
    """OS_SPOOL_FS, except that the ``kill_after``-th fsync of a written line (not the lock
    file, not a new file's empty fsync) is followed by SIGKILL."""

    def __init__(self, kill_after: int) -> None:
        self._left = kill_after

    def _count(self) -> None:
        self._left -= 1
        if self._left == 0:
            os.kill(os.getpid(), signal.SIGKILL)

    async def open(self, path: str, flags: int, mode: int) -> SpoolFileHandle:
        inner = await OS_SPOOL_FS.open(path, flags, mode)
        return _KillingHandle(inner, self._count) if path.endswith(".jsonl") else inner

    async def open_dir(self, path: str) -> SpoolDirHandle:
        return await OS_SPOOL_FS.open_dir(path)

    async def readdir(self, path: str) -> list[str]:
        return await OS_SPOOL_FS.readdir(path)

    async def lstat(self, path: str) -> Any:
        return await OS_SPOOL_FS.lstat(path)

    async def realpath(self, path: str) -> str:
        return await OS_SPOOL_FS.realpath(path)

    async def mkdir(self, path: str, mode: int) -> None:
        await OS_SPOOL_FS.mkdir(path, mode)

    async def unlink(self, path: str) -> None:
        await OS_SPOOL_FS.unlink(path)

    async def read_from(self, path: str, offset: int) -> bytes:
        return await OS_SPOOL_FS.read_from(path, offset)

    def getuid(self) -> int:
        return OS_SPOOL_FS.getuid()


class KillAfterCommit:
    """A sealer database port that dies after its first append committed and returned."""

    def __init__(self, inner: PostgresSealerDbPort) -> None:
        self._inner = inner

    async def db_time(self) -> str:
        return await self._inner.db_time()

    async def identity(self) -> Any:
        return await self._inner.identity()

    async def owned_rows(self, process_name: str) -> Any:
        return await self._inner.owned_rows(process_name)

    async def append_and_record(
        self, line: Any, oldest_unsealed_at: str | None, spool_failure: bool
    ) -> AppendResult:
        r = await self._inner.append_and_record(line, oldest_unsealed_at, spool_failure)
        emit({"type": "committed", "spool_id": line.spool_id, "replayed": r.replayed})
        await handshake_then_kill()
        return r

    async def record_status(
        self,
        chain_id: str,
        event: Any,
        failure_code: str | None,
        oldest_unsealed_at: str | None,
    ) -> None:
        await self._inner.record_status(chain_id, event, failure_code, oldest_unsealed_at)

    async def count_sealed(self, spool_ids: Sequence[str]) -> int:
        return await self._inner.count_sealed(spool_ids)


def _record(tag: str, i: int) -> LedgerRecordInput:
    return LedgerRecordInput(
        "system",
        "ledger-synthetic",
        1,
        {"kind": "SYNTHETIC", "note": f"{tag} {i}", "n": None},
        [],
    )


async def run(start: dict[str, Any]) -> None:
    mode = cast("str", start["mode"])
    kill_after = cast("int", start["kill_after"])
    fs: SpoolFs | None = KillAfterFsync(kill_after) if mode == "after_fsync" else None
    writer = await open_spool(
        SpoolOptions(
            spool_root=cast("str", start["spool_root"]),
            binding=start["binding"],
            database=cast("str", start["database"]),
            process_name=cast("str", start["process_name"]),
            registry=LEDGER_RECORD_TYPES,
            fs=fs,
        )
    )
    emit({"type": "opened"})
    for i in range(cast("int", start["count"])):
        accepted = await writer.seal(_record(cast("str", start["tag"]), i))
        emit({"type": "ack", "spool_id": accepted.spool_id})
        if mode == "after_ack_printed" and i + 1 == kill_after:
            await handshake_then_kill()
    if mode != "after_append_commit":
        emit({"type": "done"})
        await writer.close()
        return

    async def connect() -> Any:
        return await connect_role(
            host=cast("str", start["host"]),
            port=cast("int", start["port"]),
            database=cast("str", start["database"]),
            role_base=cast("str", start["role_base"]),
            binding=start["binding"],
            password_file=cast("str", start["password_file"]),
            ssl=False,
            connect_timeout_ms=5000,
            lock_wait_timeout_ms=2000,
            transaction_timeout_ms=7000,
        )

    name = cast("str", start["process_name"])
    port: SealerDbPort = KillAfterCommit(PostgresSealerDbPort(connect, name, 2000))
    sealer = create_sealer(
        SealerOptions(
            spool_root=cast("str", start["spool_root"]),
            binding=start["binding"],
            database=cast("str", start["database"]),
            process_name=name,
            owner=writer.owner,
            db=port,
            lock_timeout_ms=2000,
            pass_interval_ms=50,
            chains=[],
            registry=LEDGER_RECORD_TYPES,
            clock=SYSTEM_CLOCK,
            events=lambda _e: None,
        )
    )
    await sealer.start()
    await asyncio.sleep(30)  # the port kills this process long before
    emit({"type": "not-killed"})


def main() -> None:
    start = cast("dict[str, Any]", json.loads(sys.stdin.readline()))
    asyncio.run(run(start))


if __name__ == "__main__":
    main()
