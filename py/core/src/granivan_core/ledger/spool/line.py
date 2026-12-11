"""The spool line, granivan.ledger-spool-line/1 (Step 0d2, the twin of
packages/ledger/src/spool/line.ts): one line is ``canonical_json_text(object) + "\\n"``. The
payload and refs travel as JSON strings, the exact texts later passed to the append function,
so nothing is re-serialised between disk and the database. ``line_hash`` is a content id over
the object without it: it detects a torn or damaged line; it is not an authenticator.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Final, Literal, cast

import pydantic

from granivan_core.canonical_json import canonical_json_text, parse_json
from granivan_core.content_id import content_id
from granivan_core.ledger.chain import UUID_V4_RE, is_chain_id
from granivan_core.ledger.codes import LedgerError
from granivan_core.ledger.config import PROCESS_NAME_RE, Binding, is_test_database_name
from granivan_core.ledger.record import MAX_SPOOL_LINE_BYTES, PreparedRecord, prepare_refs
from granivan_core.ledger.record_types import RECORD_TYPE_RE, RecordTypeRegistry

SPOOL_LINE_FORMAT: Final = "granivan.ledger-spool-line/1"
LINE_KEYS: Final = (
    "binding",
    "chain_id",
    "database",
    "format",
    "line_hash",
    "payload",
    "payload_refs",
    "process",
    "schema_version",
    "spool_id",
    "type",
)
_LINE_HASH_RE: Final = re.compile(r"[0-9a-f]{64}")
_MAX_SAFE_INTEGER: Final = 2**53 - 1


@dataclass(frozen=True, slots=True)
class SpoolContext:
    process: str
    binding: Binding
    database: str


@dataclass(frozen=True, slots=True)
class SpoolLineRecord:
    spool_id: str
    process: str
    binding: Binding
    database: str
    chain_id: str
    type: str
    schema_version: int
    payload_text: str
    payload_refs_text: str
    line_hash: str

    def prepared(self) -> PreparedRecord:
        """The record as the append function takes it: the line's texts, unchanged."""
        return PreparedRecord(
            self.chain_id, self.type, self.schema_version, self.payload_text, self.payload_refs_text
        )


DecodedKind = Literal["OK", "CORRUPT", "NOT_OWNED", "BINDING_MISMATCH"]


@dataclass(frozen=True, slots=True)
class DecodedLine:
    kind: DecodedKind
    #: The failed check (1 to 4) of a CORRUPT line; None otherwise.
    step: int | None = None
    detail: str = ""
    line: SpoolLineRecord | None = None


def _line_object(
    *,
    spool_id: str,
    process: str,
    binding: str,
    database: str,
    chain_id: str,
    type_: str,
    schema_version: int,
    payload_text: str,
    payload_refs_text: str,
) -> dict[str, object]:
    return {
        "binding": binding,
        "chain_id": chain_id,
        "database": database,
        "format": SPOOL_LINE_FORMAT,
        "payload": payload_text,
        "payload_refs": payload_refs_text,
        "process": process,
        "schema_version": schema_version,
        "spool_id": spool_id,
        "type": type_,
    }


def encode_spool_line(
    record: PreparedRecord, spool_id: str, ctx: SpoolContext
) -> tuple[bytes, SpoolLineRecord]:
    """The bytes of one line, newline included. Refuses a line over MAX_SPOOL_LINE_BYTES."""
    obj = _line_object(
        spool_id=spool_id,
        process=ctx.process,
        binding=ctx.binding,
        database=ctx.database,
        chain_id=record.chain_id,
        type_=record.type,
        schema_version=record.schema_version,
        payload_text=record.payload_text,
        payload_refs_text=record.payload_refs_text,
    )
    line_hash = content_id(SPOOL_LINE_FORMAT, obj)
    data = (canonical_json_text({**obj, "line_hash": line_hash}) + "\n").encode("utf-8")
    if len(data) > MAX_SPOOL_LINE_BYTES:
        raise LedgerError(
            "LEDGER_RECORD_TOO_LARGE",
            f"the spool line is {len(data)} bytes; the limit is {MAX_SPOOL_LINE_BYTES}",
            spool_id,
        )
    return data, SpoolLineRecord(
        spool_id,
        ctx.process,
        ctx.binding,
        ctx.database,
        record.chain_id,
        record.type,
        record.schema_version,
        record.payload_text,
        record.payload_refs_text,
        line_hash,
    )


def _is_canonical_text(text: str) -> bool:
    try:
        return canonical_json_text(parse_json(text)) == text
    except ValueError:
        return False


def _corrupt(step: int, detail: str) -> DecodedLine:
    return DecodedLine("CORRUPT", step, detail)


def decode_spool_line(data: bytes, ctx: SpoolContext, registry: RecordTypeRegistry) -> DecodedLine:
    """Checks one line's bytes (without its newline), in TypeScript's order: 1 text and
    canonical form; 2 keys, format, types; 3 line_hash; 4 payload, refs, registered type and
    schema; 5 process, then binding and database. Failing 1 to 4 is CORRUPT."""
    try:
        text = data.decode("utf-8")
        parsed = parse_json(text)
    except ValueError:
        return _corrupt(1, "not UTF-8 JSON text")
    try:
        canon = canonical_json_text(parsed)
    except ValueError:
        return _corrupt(1, "holds a value canonical JSON refuses")
    if canon != text:
        return _corrupt(1, "not canonical JSON text")
    if not isinstance(parsed, dict):
        return _corrupt(2, "not an object")
    o = cast("dict[str, object]", parsed)
    keys = tuple(sorted(o))
    if keys != LINE_KEYS:
        return _corrupt(2, f"keys {','.join(keys)}")
    if o["format"] != SPOOL_LINE_FORMAT:
        return _corrupt(2, "unknown format")
    binding = o["binding"]
    database = o["database"]
    process = o["process"]
    schema_version = o["schema_version"]
    type_ = o["type"]
    spool_id = o["spool_id"]
    chain_id = o["chain_id"]
    payload = o["payload"]
    refs = o["payload_refs"]
    line_hash = o["line_hash"]
    b: Binding = "paper" if binding == "paper" else "live"
    if not (
        binding in ("paper", "live")
        and isinstance(database, str)
        and (database == f"granivan_{b}" or is_test_database_name(database, b))
        and isinstance(process, str)
        and PROCESS_NAME_RE.fullmatch(process) is not None
        and isinstance(schema_version, int)
        and not isinstance(schema_version, bool)
        and 1 <= schema_version <= _MAX_SAFE_INTEGER
        and isinstance(type_, str)
        and RECORD_TYPE_RE.fullmatch(type_) is not None
        and isinstance(spool_id, str)
        and UUID_V4_RE.fullmatch(spool_id) is not None
        and isinstance(chain_id, str)
        and is_chain_id(chain_id)
        and isinstance(payload, str)
        and isinstance(refs, str)
        and isinstance(line_hash, str)
        and _LINE_HASH_RE.fullmatch(line_hash) is not None
    ):
        return _corrupt(2, "a field has the wrong type or pattern")
    base = _line_object(
        spool_id=spool_id,
        process=process,
        binding=b,
        database=database,
        chain_id=chain_id,
        type_=type_,
        schema_version=schema_version,
        payload_text=payload,
        payload_refs_text=refs,
    )
    if content_id(SPOOL_LINE_FORMAT, base) != line_hash:
        return _corrupt(3, "line_hash does not recompute")
    if not _is_canonical_text(payload) or not payload.startswith("{"):
        return _corrupt(4, "payload is not a canonical JSON object")
    try:
        if prepare_refs(parse_json(refs)) != refs:
            return _corrupt(4, "payload_refs is not canonical")
    except (ValueError, LedgerError):
        return _corrupt(4, "payload_refs is not an array of {licence, sha256}")
    definition = registry.get(type_, schema_version)
    if definition is None:
        return _corrupt(4, f"{type_} v{schema_version} is not registered")
    try:
        model = definition.model.model_validate_json(payload)
    except pydantic.ValidationError:
        return _corrupt(4, f"{type_} v{schema_version} refused the payload")
    if canonical_json_text(parse_json(model.model_dump_json(by_alias=True))) != payload:
        return _corrupt(4, "the schema changed the payload")
    if process != ctx.process:
        return DecodedLine("NOT_OWNED", None, f"written by {process}")
    if b != ctx.binding or database != ctx.database:
        return DecodedLine("BINDING_MISMATCH", None, f"{b}/{database}")
    return DecodedLine(
        "OK",
        None,
        "",
        SpoolLineRecord(
            spool_id,
            process,
            b,
            database,
            chain_id,
            type_,
            schema_version,
            payload,
            refs,
            line_hash,
        ),
    )
