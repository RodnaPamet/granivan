"""The record hash (Step 0d2; the twin of packages/ledger/src/hash.ts and of the SQL function
public.ledger_record_hash). The bytes::

    UTF8("granivan.ledger-record/1") || LP(chain_id) || LP(seq) || LP(prev_hash) || LP(type)
    || LP(schema_version) || LP(payload) || LP(payload_refs) || LP(written_at) || LP(spool_id)

with LP(x) = the big-endian uint32 byte length of UTF8(x), then UTF8(x). ``seq`` and
``schema_version`` are decimal ASCII. Only hashlib and struct are used.
"""

from __future__ import annotations

import hashlib
import re
import struct
from dataclasses import dataclass
from typing import Final, NoReturn, cast

from granivan_core.instant import Instant
from granivan_core.ledger.chain import UUID_V4_RE, is_chain_id
from granivan_core.ledger.codes import LedgerError

RECORD_HASH_DOMAIN: Final = "granivan.ledger-record/1"
ZERO_HASH: Final = "0" * 64
MAX_SEQ: Final = 9_223_372_036_854_775_807
MAX_SAFE_INTEGER: Final = 9_007_199_254_740_991
_HASH_RE = re.compile(r"^[0-9a-f]{64}$")


@dataclass(frozen=True, slots=True)
class RecordHashFields:
    chain_id: str
    seq: int
    prev_hash: str
    type: str
    schema_version: int
    payload: str
    payload_refs: str
    #: 0b2's Instant canonical form, YYYY-MM-DDTHH:MM:SS.ffffffZ.
    written_at: str
    spool_id: str


def _invalid(why: str) -> NoReturn:
    raise LedgerError("LEDGER_ARGUMENT_INVALID", why)


def _well_formed(s: str) -> bool:
    try:
        s.encode("utf-8")
    except UnicodeEncodeError:
        return False
    return True


def _check(f: RecordHashFields) -> None:
    for name in (
        "chain_id",
        "prev_hash",
        "type",
        "payload",
        "payload_refs",
        "written_at",
        "spool_id",
    ):
        v: object = getattr(f, name)
        if not isinstance(v, str):
            _invalid(f"{name} is text")
        if not _well_formed(v):
            _invalid(f"{name} is not well-formed UTF-16")
    if not is_chain_id(f.chain_id):
        _invalid('chain_id is not "system" or a lowercase UUID v4')
    # Read as objects: the fields may come from decoded JSON.
    seq = cast("object", f.seq)
    version = cast("object", f.schema_version)
    if isinstance(seq, bool) or not isinstance(seq, int) or not 1 <= seq <= MAX_SEQ:
        _invalid("seq must be an integer from 1 to 2^63-1")
    if _HASH_RE.fullmatch(f.prev_hash) is None:
        _invalid("prev_hash must be 64 lowercase hex")
    if f.type == "":
        _invalid("type must be a non-empty string")
    if (
        isinstance(version, bool)
        or not isinstance(version, int)
        or not 1 <= version <= MAX_SAFE_INTEGER
    ):
        _invalid("schema_version must be a safe integer >= 1")
    try:
        canonical = Instant.parse(f.written_at).to_canonical()
    except ValueError:
        _invalid("written_at is not an Instant in canonical form")
    if canonical != f.written_at:
        _invalid("written_at is not canonical")
    if UUID_V4_RE.fullmatch(f.spool_id) is None:
        _invalid("spool_id must be a lowercase UUID v4")


def _lp(text: str) -> bytes:
    b = text.encode("utf-8")
    return struct.pack(">I", len(b)) + b


def record_hash_preimage(f: RecordHashFields) -> bytes:
    """The exact bytes that are hashed, for vectors and debugging."""
    _check(f)
    return b"".join(
        [
            RECORD_HASH_DOMAIN.encode("utf-8"),
            _lp(f.chain_id),
            _lp(str(f.seq)),
            _lp(f.prev_hash),
            _lp(f.type),
            _lp(str(f.schema_version)),
            _lp(f.payload),
            _lp(f.payload_refs),
            _lp(f.written_at),
            _lp(f.spool_id),
        ]
    )


def record_hash(f: RecordHashFields) -> str:
    """Lowercase hex SHA-256 of the preimage."""
    return hashlib.sha256(record_hash_preimage(f)).hexdigest()
