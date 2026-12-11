"""Reading one spool file from a byte cursor (Step 0d2, the twin of
packages/ledger/src/spool/reader.ts):

- the last line of a CLOSED file with no newline, or failing checks 1-3: cut (ftruncate to the
  line start, fsync), event ``spool.torn_tail_cut``;
- the last line of the ACTIVE file in that state: not yet written; left for the next pass,
  never cut (the writer may be mid-write);
- any other line failing checks 1-4: stop with LEDGER_SPOOL_CORRUPT; nothing after it;
- any line failing check 5: stop with LEDGER_SPOOL_NOT_OWNED or _BINDING_MISMATCH.

A file is closed when a higher file_seq exists or no live owner lock does.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal, TypedDict

from granivan_core.ledger.codes import LedgerCode
from granivan_core.ledger.record_types import RecordTypeRegistry
from granivan_core.ledger.spool.fs import FLAG_REWRITE, SpoolFs
from granivan_core.ledger.spool.line import SpoolContext, SpoolLineRecord, decode_spool_line


class TornTailCut(TypedDict):
    type: Literal["spool.torn_tail_cut"]
    file: str
    offset: int
    bytes: int


@dataclass(frozen=True, slots=True)
class ReadLine:
    line: SpoolLineRecord
    #: Byte offset of the line's first byte in the file.
    offset: int


@dataclass(frozen=True, slots=True)
class ReadStop:
    code: LedgerCode
    offset: int
    detail: str


@dataclass(frozen=True, slots=True)
class FileRead:
    lines: tuple[ReadLine, ...]
    #: Where the next pass starts reading.
    cursor: int
    stop: ReadStop | None
    cut: TornTailCut | None


async def read_spool_file(
    fs: SpoolFs,
    path: str,
    *,
    from_: int,
    closed: bool,
    ctx: SpoolContext,
    registry: RecordTypeRegistry,
) -> FileRead:
    data = await fs.read_from(path, from_)
    lines: list[ReadLine] = []
    pos = 0
    while pos < len(data):
        nl = data.find(b"\n", pos)
        end = len(data) if nl < 0 else nl
        is_last = nl < 0 or nl + 1 == len(data)
        decoded = None if nl < 0 else decode_spool_line(data[pos:end], ctx, registry)
        torn = decoded is None or (
            decoded.kind == "CORRUPT" and decoded.step is not None and decoded.step <= 3
        )
        at = from_ + pos
        if torn and is_last:
            if not closed:
                return FileRead(tuple(lines), at, None, None)
            h = await fs.open(path, FLAG_REWRITE, 0)
            try:
                await h.truncate(at)
                await h.fsync()
            finally:
                await h.close()
            cut: TornTailCut = {
                "type": "spool.torn_tail_cut",
                "file": path,
                "offset": at,
                "bytes": len(data) - pos,
            }
            return FileRead(tuple(lines), at, None, cut)
        if decoded is None or decoded.kind == "CORRUPT":
            detail = "no newline" if decoded is None else decoded.detail
            return FileRead(tuple(lines), at, ReadStop("LEDGER_SPOOL_CORRUPT", at, detail), None)
        if decoded.kind == "NOT_OWNED":
            stop = ReadStop("LEDGER_SPOOL_NOT_OWNED", at, decoded.detail)
            return FileRead(tuple(lines), at, stop, None)
        if decoded.kind == "BINDING_MISMATCH":
            stop = ReadStop("LEDGER_SPOOL_BINDING_MISMATCH", at, decoded.detail)
            return FileRead(tuple(lines), at, stop, None)
        if decoded.line is None:  # an OK line always carries its record
            raise RuntimeError("decode_spool_line returned OK without a line")
        lines.append(ReadLine(decoded.line, at))
        pos = end + 1
    return FileRead(tuple(lines), from_ + pos, None, None)
