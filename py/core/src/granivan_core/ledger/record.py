"""prepare_record (Step 0d2; the twin of packages/ledger/src/record.ts): the checks every
sealing path runs before a spool write or a database call, in the same order as TypeScript.

1. The chain id; 2. the (type, schema_version) is registered (LEDGER_TYPE_UNKNOWN);
3. canonical JSON of the payload (core's CANONICAL_VALUE_REFUSED for a float, a Decimal, a
   non-string key, NaN or an integer beyond 2^53-1 passes through: no float reaches a
   payload, G1); 4. the registered model, strict (LEDGER_PAYLOAD_SCHEMA_INVALID, naming
   locations and error types only, never a value); 5. the model's dump re-canonicalised
   equals the input (LEDGER_PAYLOAD_NOT_CANONICAL: a model that strips, defaults or
   coerces); 6. a JSON object; 7. the refs; 8. the egress scan (LEDGER_PAYLOAD_SECRET, rule
   ids only); 9. the spool line fits in 1 MiB (LEDGER_RECORD_TOO_LARGE).
"""

from __future__ import annotations

import itertools
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Final, cast

import pydantic

from granivan_core.canonical_json import canonical_json_text, parse_json, utf16_key
from granivan_core.egress_scan import scan
from granivan_core.ledger.chain import parse_chain_id
from granivan_core.ledger.codes import LedgerError
from granivan_core.ledger.licence import LICENCE_CLASSES
from granivan_core.ledger.record_types import RecordTypeRegistry

#: The encoded spool line must fit in 1 MiB.
MAX_SPOOL_LINE_BYTES: Final = 1_048_576
#: Room for the line's other fields (format, ids, names, line_hash): the same bound as TS.
LINE_ENVELOPE_BYTES: Final = 1024
_SHA256_RE = re.compile(r"^[0-9a-f]{64}$")


@dataclass(frozen=True, slots=True)
class PayloadRef:
    sha256: str
    licence: str


@dataclass(frozen=True, slots=True)
class LedgerRecordInput:
    chain_id: str
    type: str
    schema_version: int
    #: A JSON value as canonical_json accepts it.
    payload: object
    #: PayloadRef values, or {"sha256", "licence"} mappings as decoded from JSON.
    payload_refs: Sequence[object]


@dataclass(frozen=True, slots=True)
class PreparedRecord:
    chain_id: str
    type: str
    schema_version: int
    #: Canonical JSON text of the payload, the exact text ledger_append stores and hashes.
    payload_text: str
    #: Canonical JSON text of the refs, sorted by (licence, sha256).
    payload_refs_text: str


def _ref_fields(ref: object, i: int) -> tuple[str, str]:
    if isinstance(ref, PayloadRef):
        sha, lic = ref.sha256, ref.licence
    elif isinstance(ref, Mapping):
        m = cast("Mapping[object, object]", ref)
        if set(m.keys()) != {"sha256", "licence"}:
            raise LedgerError(
                "LEDGER_ARGUMENT_INVALID", f"payload_refs[{i}] must be {{sha256, licence}}"
            )
        sha_v, lic_v = m["sha256"], m["licence"]
        if not isinstance(sha_v, str) or not isinstance(lic_v, str):
            raise LedgerError(
                "LEDGER_ARGUMENT_INVALID", f"payload_refs[{i}] must be {{sha256, licence}}"
            )
        sha, lic = sha_v, lic_v
    else:
        raise LedgerError(
            "LEDGER_ARGUMENT_INVALID", f"payload_refs[{i}] must be {{sha256, licence}}"
        )
    if _SHA256_RE.fullmatch(sha) is None:
        raise LedgerError(
            "LEDGER_ARGUMENT_INVALID",
            f"payload_refs[{i}] must be {{sha256: 64 lowercase hex, licence}}",
        )
    if lic not in LICENCE_CLASSES:
        raise LedgerError(
            "LEDGER_LICENCE_UNKNOWN",
            f"payload_refs[{i}].licence is not one of {', '.join(LICENCE_CLASSES)}",
        )
    return lic, sha


def prepare_refs(refs: object) -> str:
    """Refs: {sha256, licence} each; licence in the closed enum; sorted; no duplicates."""
    if not isinstance(refs, (list, tuple)):
        raise LedgerError("LEDGER_ARGUMENT_INVALID", "payload_refs must be an array")
    items = cast("Sequence[object]", refs)
    parsed = [_ref_fields(r, i) for i, r in enumerate(items)]
    parsed.sort(key=lambda p: (utf16_key(p[0]), utf16_key(p[1])))
    for a, b in itertools.pairwise(parsed):
        if a == b:
            raise LedgerError(
                "LEDGER_ARGUMENT_INVALID", "payload_refs holds a duplicate {licence, sha256}"
            )
    return canonical_json_text([{"licence": lic, "sha256": sha} for lic, sha in parsed])


def _refs_for_scan(refs: Sequence[object]) -> list[object]:
    return [
        {"sha256": r.sha256, "licence": r.licence} if isinstance(r, PayloadRef) else r for r in refs
    ]


def prepare_record(record: LedgerRecordInput, registry: RecordTypeRegistry) -> PreparedRecord:
    chain_id = parse_chain_id(record.chain_id)
    # Read as objects: a decoded JSON command may carry any type here.
    version = cast("object", record.schema_version)
    type_name = cast("object", record.type)
    if isinstance(version, bool) or not isinstance(version, int):
        raise LedgerError("LEDGER_TYPE_UNKNOWN", f"{record.type!r} v{version!r} is not registered")
    definition = registry.get(type_name, version) if isinstance(type_name, str) else None
    if definition is None:
        raise LedgerError("LEDGER_TYPE_UNKNOWN", f"{record.type!r} v{version} is not registered")
    payload_text = canonical_json_text(record.payload)
    try:
        model = definition.model.model_validate_json(payload_text)
    except pydantic.ValidationError as err:
        where = ", ".join(
            f"{'.'.join(str(p) for p in e['loc']) or '(root)'}:{e['type']}"
            for e in err.errors(include_input=False, include_url=False)
        )
        raise LedgerError(
            "LEDGER_PAYLOAD_SCHEMA_INVALID",
            f"{definition.type} v{definition.schema_version} refused the payload at {where}",
        ) from None
    if canonical_json_text(parse_json(model.model_dump_json(by_alias=True))) != payload_text:
        raise LedgerError(
            "LEDGER_PAYLOAD_NOT_CANONICAL",
            "the schema changed the payload (it strips, defaults or coerces)",
        )
    if not payload_text.startswith("{"):
        raise LedgerError("LEDGER_PAYLOAD_SCHEMA_INVALID", "a payload is a JSON object")
    refs_text = prepare_refs(record.payload_refs)
    # After the canonical checks, before any spool write or database call. Ids only.
    rule_ids = sorted(set(scan(record.payload)) | set(scan(_refs_for_scan(record.payload_refs))))
    if rule_ids:
        raise LedgerError(
            "LEDGER_PAYLOAD_SECRET", f"rules {', '.join(rule_ids)} fire on the payload"
        )
    carried = len(
        canonical_json_text({"payload": payload_text, "payload_refs": refs_text}).encode("utf-8")
    )
    if carried + LINE_ENVELOPE_BYTES > MAX_SPOOL_LINE_BYTES:
        raise LedgerError(
            "LEDGER_RECORD_TOO_LARGE", f"the spool line would exceed {MAX_SPOOL_LINE_BYTES} bytes"
        )
    return PreparedRecord(
        chain_id, definition.type, definition.schema_version, payload_text, refs_text
    )
