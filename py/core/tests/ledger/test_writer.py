"""Step 0d2, spec 2.1.5 (the twin of 0d's writer.test.ts): no acknowledgement before fsync, the
directory fsync of a new file, the open flags and modes, every failure refusing the whole
flush, rotation, group commit order, unsafe directories, CLOSED, and the health reports."""

from __future__ import annotations

import asyncio
import errno
import json
import os
import stat
from collections.abc import Awaitable, Callable
from pathlib import Path

import pytest

from granivan_core.ledger import LEDGER_RECORD_TYPES, LedgerError, LedgerRecordInput
from granivan_core.ledger.spool.fs import (
    FLAG_CREATE,
    OsSpoolFs,
    SpoolDirHandle,
    SpoolFileHandle,
)
from granivan_core.ledger.spool.writer import (
    SPOOL_OK,
    SPOOL_UNWRITABLE,
    RotateAt,
    SpoolHealth,
    SpoolOptions,
    SpoolWriter,
    open_spool,
)

#: A hook may raise (an I/O error), return an int (before_write: a short count) or wait.
Hook = Callable[[str], Awaitable[int | None]]


class RecordingFs(OsSpoolFs):
    """The real file system, recording every call, failing or waiting at named points:
    before_write, after_write, before_fsync, after_fsync, before_dir_fsync, after_dir_fsync."""

    def __init__(self) -> None:
        self.calls: list[str] = []
        self.hooks: dict[str, Hook] = {}

    async def _hook(self, point: str, path: str) -> int | None:
        h = self.hooks.get(point)
        return None if h is None else await h(path)

    async def open(self, path: str, flags: int, mode: int) -> SpoolFileHandle:
        self.calls.append(f"open {os.path.basename(path)} flags={flags} mode={mode:o}")
        inner = await super().open(path, flags, mode)
        fs = self
        name = os.path.basename(path)

        class Handle:
            async def write(self, data: bytes) -> int:
                short = await fs._hook("before_write", path)
                if short is not None:
                    fs.calls.append(f"write {name} short={short}")
                    return short
                n = await inner.write(data)
                fs.calls.append(f"write {name} {n}")
                await fs._hook("after_write", path)
                return n

            async def fsync(self) -> None:
                await fs._hook("before_fsync", path)
                await inner.fsync()
                fs.calls.append(f"fsync {name}")
                await fs._hook("after_fsync", path)

            async def truncate(self, length: int) -> None:
                await inner.truncate(length)
                fs.calls.append(f"truncate {name} {length}")

            async def close(self) -> None:
                await inner.close()
                fs.calls.append(f"close {name}")

        return Handle()

    async def open_dir(self, path: str) -> SpoolDirHandle:
        inner = await super().open_dir(path)
        fs = self

        class Dir:
            async def fsync(self) -> None:
                await fs._hook("before_dir_fsync", path)
                await inner.fsync()
                fs.calls.append(f"fsyncdir {os.path.basename(path)}")
                await fs._hook("after_dir_fsync", path)

            async def close(self) -> None:
                await inner.close()

        return Dir()


def io_error(code: int) -> OSError:
    return OSError(code, f"{errno.errorcode[code]}: injected")


def rec(n: int) -> LedgerRecordInput:
    return LedgerRecordInput(
        "system", "ledger-synthetic", 1, {"kind": "SYNTHETIC", "note": f"r{n}", "n": n}, []
    )


class Rig:
    def __init__(self, tmp_path: Path, rotate_at: RotateAt | None = None) -> None:
        tmp_path.mkdir(parents=True, exist_ok=True)
        self.root = tmp_path / "spool"
        self.fs = RecordingFs()
        self.health: list[SpoolHealth] = []
        self.accepted = 0
        self.dir = self.root / "paper" / "worker-paper"
        self.opts = SpoolOptions(
            spool_root=str(self.root),
            binding="paper",
            database="granivan_paper",
            process_name="worker-paper",
            registry=LEDGER_RECORD_TYPES,
            fs=self.fs,
            on_spool_health=self.health.append,
            on_accepted=self._accept,
            rotate_at=rotate_at,
        )

    def _accept(self) -> None:
        self.accepted += 1

    def spool_files(self) -> list[str]:
        return sorted(n for n in os.listdir(self.dir) if n.endswith(".jsonl"))


def test_seal_resolves_only_after_fsync_and_the_new_files_directory_fsync_comes_first(
    tmp_path: Path,
) -> None:
    r = Rig(tmp_path)

    async def body() -> None:
        w = await open_spool(r.opts)
        gate = asyncio.Event()
        resolved = False

        async def after_write(_p: str) -> None:
            await asyncio.sleep(0.02)
            assert resolved is False

        async def before_fsync(p: str) -> None:
            if p.endswith(".jsonl"):
                await gate.wait()

        r.fs.hooks["after_write"] = after_write
        r.fs.hooks["before_fsync"] = before_fsync

        async def seal() -> int:
            nonlocal resolved
            a = await w.seal(rec(1))
            resolved = True
            return a.file_seq

        t = asyncio.create_task(seal())
        await asyncio.sleep(0.05)
        assert resolved is False and r.accepted == 0
        gate.set()
        assert await t == 1
        assert r.accepted == 1
        await w.close()

    asyncio.run(body())
    calls = r.fs.calls
    created = calls.index(f"open worker-paper.0000000000000001.jsonl flags={FLAG_CREATE} mode=600")
    dir_sync = next(i for i, c in enumerate(calls) if i > created and c.startswith("fsyncdir"))
    first_write = next(i for i, c in enumerate(calls) if c.startswith("write worker-paper"))
    assert created < dir_sync < first_write


def test_files_are_0600_the_directory_0700_and_the_owner_lock_comes_and_goes(
    tmp_path: Path,
) -> None:
    r = Rig(tmp_path)

    async def body() -> SpoolWriter:
        w = await open_spool(r.opts)
        await w.seal(rec(1))
        names = os.listdir(r.dir)
        assert any(n.startswith("lock.owner.") for n in names)
        assert stat.S_IMODE(os.stat(r.dir).st_mode) == 0o700
        for n in names:
            assert stat.S_IMODE(os.stat(r.dir / n).st_mode) == 0o600
        await w.close()
        return w

    w = asyncio.run(body())
    assert not any(n.startswith("lock.") for n in os.listdir(r.dir))
    assert w.owner.pid == os.getpid()


async def _raise_eio_on_spool_fsync(p: str) -> None:
    if p.endswith(".jsonl"):
        raise io_error(errno.EIO)


async def _short(_p: str) -> int:
    return 3


async def _enospc(_p: str) -> None:
    raise io_error(errno.ENOSPC)


async def _eio(_p: str) -> None:
    raise io_error(errno.EIO)


@pytest.mark.parametrize(
    ("point", "hook"),
    [
        ("before_fsync", _raise_eio_on_spool_fsync),
        ("before_write", _short),
        ("before_write", _enospc),
        ("before_write", _eio),
        ("after_write", _eio),
        ("after_fsync", _raise_eio_on_spool_fsync),
    ],
    ids=["fsync fails", "a short write", "ENOSPC", "EIO", "after_write", "after_fsync"],
)
def test_a_failure_refuses_the_whole_flush_and_the_next_seal_uses_a_new_file(
    tmp_path: Path, point: str, hook: Hook
) -> None:
    r = Rig(tmp_path)

    async def body() -> None:
        w = await open_spool(r.opts)
        await w.seal(rec(0))
        r.fs.hooks[point] = hook
        results = await asyncio.gather(
            w.seal(rec(1)), w.seal(rec(2)), w.seal(rec(3)), return_exceptions=True
        )
        for x in results:
            assert isinstance(x, LedgerError)
            assert x.code == "LEDGER_SPOOL_UNWRITABLE"
            assert x.spool_id is not None and len(x.spool_id) == 36
        assert r.health == [SPOOL_UNWRITABLE]
        r.fs.hooks.clear()
        a = await w.seal(rec(4))
        assert a.file_seq == 2
        assert r.health == [SPOOL_UNWRITABLE, SPOOL_OK]
        await w.close()

    asyncio.run(body())
    assert r.spool_files() == [
        "worker-paper.0000000000000001.jsonl",
        "worker-paper.0000000000000002.jsonl",
    ]


def test_a_failure_at_the_directory_fsync_of_a_rotated_file_refuses_the_flush(
    tmp_path: Path,
) -> None:
    r = Rig(tmp_path, RotateAt(bytes=10**9, lines=1))

    async def body() -> None:
        w = await open_spool(r.opts)
        await w.seal(rec(0))
        r.fs.hooks["before_dir_fsync"] = _eio
        with pytest.raises(LedgerError) as e:
            await w.seal(rec(1))
        assert e.value.code == "LEDGER_SPOOL_UNWRITABLE"
        r.fs.hooks.clear()
        assert (await w.seal(rec(2))).file_seq == 3
        await w.close()

    asyncio.run(body())


def test_rotation_by_lines_and_by_bytes(tmp_path: Path) -> None:
    by_lines = Rig(tmp_path / "a", RotateAt(bytes=10**9, lines=2))
    by_bytes = Rig(tmp_path / "b", RotateAt(bytes=10, lines=10**9))

    async def body() -> None:
        w = await open_spool(by_lines.opts)
        for i in range(5):
            await w.seal(rec(i))
        await w.close()
        w2 = await open_spool(by_bytes.opts)
        for i in range(3):
            await w2.seal(rec(i))
        await w2.close()

    asyncio.run(body())
    assert len(by_lines.spool_files()) == 3
    assert len(by_bytes.spool_files()) == 3


def test_group_commit_keeps_queue_order_with_one_fsync_for_the_batch(tmp_path: Path) -> None:
    r = Rig(tmp_path)

    async def body() -> list[int]:
        w = await open_spool(r.opts)
        await w.seal(rec(0))
        before = sum(1 for c in r.fs.calls if c.startswith("fsync worker"))
        accepted = await asyncio.gather(*(w.seal(rec(n)) for n in (1, 2, 3, 4, 5)))
        after = sum(1 for c in r.fs.calls if c.startswith("fsync worker"))
        assert after - before <= 2
        await w.close()
        return [a.file_seq for a in accepted]

    assert asyncio.run(body()) == [1, 1, 1, 1, 1]
    text = (r.dir / "worker-paper.0000000000000001.jsonl").read_text("utf-8")
    ns = [json.loads(json.loads(x)["payload"])["n"] for x in text.strip().split("\n")]
    assert ns == [0, 1, 2, 3, 4, 5]


def unsafe(r: Rig) -> None:
    with pytest.raises(LedgerError) as e:
        asyncio.run(open_spool(r.opts))
    assert e.value.code == "LEDGER_SPOOL_DIR_UNSAFE"


def test_a_symlinked_or_0755_directory_is_unsafe_and_a_closed_writer_refuses(
    tmp_path: Path,
) -> None:
    a = Rig(tmp_path / "a")
    (a.root / "paper").mkdir(parents=True, mode=0o700)
    (a.root / "elsewhere").mkdir(mode=0o700)
    os.symlink(a.root / "elsewhere", a.root / "paper" / "worker-paper")
    unsafe(a)

    b = Rig(tmp_path / "b")
    (b.root / "paper" / "worker-paper").mkdir(parents=True, mode=0o700)
    os.chmod(b.root / "paper" / "worker-paper", 0o755)  # noqa: S103 - the unsafe case
    unsafe(b)

    c = Rig(tmp_path / "c")

    async def body() -> None:
        w = await open_spool(c.opts)
        await w.close()
        with pytest.raises(LedgerError) as e:
            await w.seal(rec(1))
        assert (e.value.code, e.value.detail) == ("LEDGER_SPOOL_UNWRITABLE", "CLOSED")
        assert e.value.spool_id is not None

    asyncio.run(body())


def test_a_second_owner_refuses_and_a_new_owner_opens_max_plus_one(tmp_path: Path) -> None:
    r = Rig(tmp_path)

    async def body() -> None:
        w = await open_spool(r.opts)
        await w.seal(rec(1))
        with pytest.raises(LedgerError) as e:
            await open_spool(r.opts)
        assert e.value.code == "LEDGER_SPOOL_LOCKED"
        await w.close()
        w2 = await open_spool(r.opts)
        assert (await w2.seal(rec(2))).file_seq == 2
        await w2.close()

    asyncio.run(body())
    assert len(r.spool_files()) == 2


def test_each_required_option_is_named(tmp_path: Path) -> None:
    r = Rig(tmp_path)
    base = r.opts
    for key in ("spool_root", "binding", "database", "process_name", "registry"):
        bad = SpoolOptions(
            spool_root=None if key == "spool_root" else base.spool_root,  # pyright: ignore[reportArgumentType]
            binding=None if key == "binding" else base.binding,  # pyright: ignore[reportArgumentType]
            database=None if key == "database" else base.database,  # pyright: ignore[reportArgumentType]
            process_name=None if key == "process_name" else base.process_name,  # pyright: ignore[reportArgumentType]
            registry=None if key == "registry" else base.registry,  # pyright: ignore[reportArgumentType]
        )
        with pytest.raises(LedgerError) as e:
            asyncio.run(open_spool(bad))
        assert e.value.code == "LEDGER_CONFIG_INVALID"
        assert (e.value.detail or "").startswith(f"{key} is required")
    wrong_db = SpoolOptions(
        spool_root=base.spool_root,
        binding="paper",
        database="granivan_live",
        process_name="worker-paper",
        registry=LEDGER_RECORD_TYPES,
    )
    with pytest.raises(LedgerError) as e2:
        asyncio.run(open_spool(wrong_db))
    assert e2.value.code == "LEDGER_CONFIG_INVALID"
