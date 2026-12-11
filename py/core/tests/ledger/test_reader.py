"""Step 0d2, spec 2.1.5 and 3.1 (the twin of 0d's reader.test.ts): torn tails, corrupt middles,
CRLF, empty files, and the ownership checks of the directory listing."""

from __future__ import annotations

import asyncio
import os
from pathlib import Path

import pytest

from granivan_core.ledger import LEDGER_RECORD_TYPES, LedgerError, LedgerRecordInput, prepare_record
from granivan_core.ledger.spool.files import list_spool_dir
from granivan_core.ledger.spool.fs import OsSpoolFs, SpoolFileHandle
from granivan_core.ledger.spool.line import SpoolContext, encode_spool_line
from granivan_core.ledger.spool.reader import FileRead, read_spool_file

CTX = SpoolContext("worker-paper", "paper", "granivan_paper")


class CallFs(OsSpoolFs):
    """The real file system, recording truncate and fsync of file handles in order."""

    def __init__(self) -> None:
        self.calls: list[str] = []

    async def open(self, path: str, flags: int, mode: int) -> SpoolFileHandle:
        inner = await super().open(path, flags, mode)
        calls = self.calls

        class Handle:
            async def write(self, data: bytes) -> int:
                return await inner.write(data)

            async def fsync(self) -> None:
                await inner.fsync()
                calls.append("fsync")

            async def truncate(self, length: int) -> None:
                await inner.truncate(length)
                calls.append(f"truncate {length}")

            async def close(self) -> None:
                await inner.close()

        return Handle()


def line(n: int, ctx: SpoolContext = CTX, note: str | None = None) -> str:
    prepared = prepare_record(
        LedgerRecordInput(
            "system",
            "ledger-synthetic",
            1,
            {"kind": "SYNTHETIC", "note": note or f"l{n}", "n": n},
            [],
        ),
        LEDGER_RECORD_TYPES,
    )
    data, _ = encode_spool_line(prepared, f"00000000-0000-4000-8000-{n:012d}", ctx)
    return data.decode("utf-8")


def file(tmp_path: Path, text: str) -> str:
    p = tmp_path / "worker-paper.0000000000000001.jsonl"
    p.write_bytes(text.encode("utf-8"))
    return str(p)


def read(path: str, closed: bool, from_: int = 0, fs: OsSpoolFs | None = None) -> FileRead:
    return asyncio.run(
        read_spool_file(
            fs or OsSpoolFs(),
            path,
            from_=from_,
            closed=closed,
            ctx=CTX,
            registry=LEDGER_RECORD_TYPES,
        )
    )


def test_a_closed_file_with_a_torn_tail_is_cut_and_fsynced(tmp_path: Path) -> None:
    good = line(1) + line(2)
    p = file(tmp_path, good + line(3)[:30])
    fs = CallFs()
    r = read(p, True, 0, fs)
    assert [x.line.spool_id[-1] for x in r.lines] == ["1", "2"]
    n = len(good.encode("utf-8"))
    assert r.cut == {"type": "spool.torn_tail_cut", "file": p, "offset": n, "bytes": 30}
    assert Path(p).read_text("utf-8") == good
    assert fs.calls == [f"truncate {n}", "fsync"]


def test_a_closed_file_whose_last_line_has_a_bad_hash_is_cut(tmp_path: Path) -> None:
    two = line(2)
    i = two.index('"line_hash":"') + len('"line_hash":"')
    bad = two[:i] + "0" * 64 + two[i + 64 :]
    r = read(file(tmp_path, line(1) + bad), True)
    assert len(r.lines) == 1
    assert r.cut is not None and r.cut["bytes"] == len(bad.encode("utf-8"))


def test_the_active_files_partial_tail_is_left_and_read_next_pass(tmp_path: Path) -> None:
    p = file(tmp_path, line(1) + line(2)[:25])
    r = read(p, False)
    assert len(r.lines) == 1 and r.cut is None and r.stop is None
    Path(p).write_bytes((line(1) + line(2)).encode("utf-8"))
    r2 = read(p, False, r.cursor)
    assert [x.line.spool_id[-1] for x in r2.lines] == ["2"]


def test_a_corrupt_middle_line_stops_and_the_file_is_kept(tmp_path: Path) -> None:
    text = line(1) + line(2).replace('"binding":', '"binding": ') + line(3)
    p = file(tmp_path, text)
    r = read(p, True)
    assert len(r.lines) == 1
    assert r.stop is not None and r.stop.code == "LEDGER_SPOOL_CORRUPT"
    assert Path(p).read_text("utf-8") == text


def test_a_crlf_line_is_corrupt_and_an_empty_file_has_no_lines(tmp_path: Path) -> None:
    r = read(file(tmp_path, line(1)[:-1] + "\r\n" + line(2)), True)
    assert r.stop is not None and r.stop.code == "LEDGER_SPOOL_CORRUPT"
    e = read(file(tmp_path, ""), True)
    assert (e.lines, e.stop, e.cut) == ((), None, None)


def test_a_line_of_another_process_or_binding_stops_with_its_own_code(tmp_path: Path) -> None:
    live = line(77, SpoolContext("worker-paper", "live", "granivan_live"))
    r = read(file(tmp_path, line(1) + live), True)
    assert r.stop is not None and r.stop.code == "LEDGER_SPOOL_BINDING_MISMATCH"
    other = line(78, SpoolContext("worker-other", "paper", "granivan_paper"))
    r2 = read(file(tmp_path, line(1) + other), True)
    assert r2.stop is not None and r2.stop.code == "LEDGER_SPOOL_NOT_OWNED"


def listing_refusal(d: Path) -> LedgerError:
    with pytest.raises(LedgerError) as e:
        asyncio.run(list_spool_dir(OsSpoolFs(), str(d), "worker-paper"))
    assert e.value.code == "LEDGER_SPOOL_NOT_OWNED"
    return e.value


def test_the_listing_refuses_a_foreign_name_a_symlink_and_a_path_outside(tmp_path: Path) -> None:
    d = tmp_path / "paper" / "worker-paper"
    d.mkdir(parents=True, mode=0o700)
    (d / "worker-paper.0000000000000001.jsonl").write_text(line(1), "utf-8")
    ok = asyncio.run(list_spool_dir(OsSpoolFs(), str(d), "worker-paper"))
    assert [f.file_seq for f in ok.files] == [1]

    (d / "worker-other.0000000000000001.jsonl").write_text(line(1), "utf-8")
    listing_refusal(d)
    os.unlink(d / "worker-other.0000000000000001.jsonl")

    outside = tmp_path / "outside.jsonl"
    outside.write_text(line(2), "utf-8")
    os.symlink(outside, d / "worker-paper.0000000000000002.jsonl")
    assert "symlink" in (listing_refusal(d).detail or "")
    os.unlink(d / "worker-paper.0000000000000002.jsonl")

    # A directory symlinked into the spool directory makes a name resolve outside it.
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    os.symlink(elsewhere, d / "worker-paper.0000000000000003.jsonl")
    listing_refusal(d)


def test_a_name_whose_realpath_leaves_the_directory_is_refused(tmp_path: Path) -> None:
    d = tmp_path / "paper" / "worker-paper"
    d.mkdir(parents=True, mode=0o700)
    (d / "worker-paper.0000000000000001.jsonl").write_text(line(1), "utf-8")

    class Elsewhere(OsSpoolFs):
        async def realpath(self, path: str) -> str:
            real = await super().realpath(path)
            return "/elsewhere/x.jsonl" if real.endswith(".jsonl") else real

    with pytest.raises(LedgerError) as e:
        asyncio.run(list_spool_dir(Elsewhere(), str(d), "worker-paper"))
    assert e.value.code == "LEDGER_SPOOL_NOT_OWNED" and "outside" in (e.value.detail or "")
