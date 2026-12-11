"""Step 0d2, spec 2.1.2: prepare_record's checks, their order and their codes, the same as TS
prepareRecord (canonical form before the schema: a float is CANONICAL_VALUE_REFUSED)."""

from __future__ import annotations

import pytest

from granivan_core.canonical_json import CanonicalJsonError
from granivan_core.decimals import Dec
from granivan_core.ledger import (
    LEDGER_RECORD_TYPES,
    LedgerError,
    LedgerRecordInput,
    PayloadRef,
    prepare_record,
)

A = "a" * 64
B = "b" * 64


def rec(payload: object = None, **kw: object) -> LedgerRecordInput:
    base: dict[str, object] = {
        "chain_id": "system",
        "type": "ledger-synthetic",
        "schema_version": 1,
        "payload": {"kind": "SYNTHETIC", "note": "hello", "n": 3} if payload is None else payload,
        "payload_refs": [],
    }
    base.update(kw)
    return LedgerRecordInput(**base)  # pyright: ignore[reportArgumentType]


def code(r: LedgerRecordInput) -> str:
    try:
        prepare_record(r, LEDGER_RECORD_TYPES)
    except CanonicalJsonError as err:
        return err.code
    except LedgerError as err:
        return err.code
    return "accepted"


def test_a_valid_record_gives_canonical_texts() -> None:
    p = prepare_record(rec(), LEDGER_RECORD_TYPES)
    assert p.payload_text == '{"kind":"SYNTHETIC","n":3,"note":"hello"}'
    assert p.payload_refs_text == "[]"
    assert (p.chain_id, p.type, p.schema_version) == ("system", "ledger-synthetic", 1)


@pytest.mark.parametrize(
    ("record", "expected"),
    [
        (rec(chain_id="acct-1"), "LEDGER_ARGUMENT_INVALID"),
        (rec(type="no-such-type"), "LEDGER_TYPE_UNKNOWN"),
        (rec(schema_version=2), "LEDGER_TYPE_UNKNOWN"),
        (rec({"kind": "SYNTHETIC", "note": "x", "n": 1.5}), "CANONICAL_VALUE_REFUSED"),
        (
            rec({"kind": "SYNTHETIC", "note": "x", "n": Dec.parse("1.5").as_decimal()}),
            "CANONICAL_VALUE_REFUSED",
        ),
        (rec({"kind": "SYNTHETIC", "note": "x", "n": 2**53}), "CANONICAL_VALUE_REFUSED"),
        (rec({"kind": "SYNTHETIC", "note": "x"}), "LEDGER_PAYLOAD_SCHEMA_INVALID"),
        (
            rec({"kind": "SYNTHETIC", "note": "x", "n": None, "extra": 1}),
            "LEDGER_PAYLOAD_SCHEMA_INVALID",
        ),
        (rec({"kind": "SYNTHETIC", "note": "x", "n": "5"}), "LEDGER_PAYLOAD_SCHEMA_INVALID"),
        (rec({"kind": "SYNTHETIC", "note": "x", "n": True}), "LEDGER_PAYLOAD_SCHEMA_INVALID"),
        (rec(payload_refs=[{"sha256": A, "licence": "BLOOMBERG"}]), "LEDGER_LICENCE_UNKNOWN"),
        (rec(payload_refs=[{"sha256": "x", "licence": "IBKR"}]), "LEDGER_ARGUMENT_INVALID"),
        (rec(payload_refs=[{"sha256": A, "licence": "IBKR", "x": 1}]), "LEDGER_ARGUMENT_INVALID"),
        (
            rec(payload_refs=[PayloadRef(A, "IBKR"), PayloadRef(A, "IBKR")]),
            "LEDGER_ARGUMENT_INVALID",
        ),
        (rec(payload_refs="[]"), "LEDGER_ARGUMENT_INVALID"),
    ],
)
def test_each_refusal_and_its_code(record: LedgerRecordInput, expected: str) -> None:
    assert code(record) == expected


def test_the_first_failure_wins() -> None:
    # An unknown type beats a float; a float beats a schema failure.
    assert code(rec({"n": 1.5}, type="nope")) == "LEDGER_TYPE_UNKNOWN"
    assert code(rec({"kind": "OTHER", "n": 1.5})) == "CANONICAL_VALUE_REFUSED"


def test_a_null_n_is_valid_and_kept() -> None:
    p = prepare_record(rec({"kind": "SYNTHETIC", "note": "x", "n": None}), LEDGER_RECORD_TYPES)
    assert p.payload_text == '{"kind":"SYNTHETIC","n":null,"note":"x"}'


def test_the_schema_refusal_names_no_value() -> None:
    sentinel = "sentinel-value-0d2"
    with pytest.raises(LedgerError) as info:
        prepare_record(
            rec({"kind": "SYNTHETIC", "note": "x", "n": None, sentinel: sentinel}),
            LEDGER_RECORD_TYPES,
        )
    assert info.value.code == "LEDGER_PAYLOAD_SCHEMA_INVALID"
    assert sentinel not in (info.value.detail or "").replace(f"{sentinel}:", "")


def test_refs_are_sorted_by_licence_then_hash() -> None:
    p = prepare_record(
        rec(
            payload_refs=[
                PayloadRef(B, "THETADATA"),
                {"sha256": B, "licence": "IBKR"},
                PayloadRef(A, "IBKR"),
            ]
        ),
        LEDGER_RECORD_TYPES,
    )
    assert p.payload_refs_text == (
        f'[{{"licence":"IBKR","sha256":"{A}"}},{{"licence":"IBKR","sha256":"{B}"}},'
        f'{{"licence":"THETADATA","sha256":"{B}"}}]'
    )


def test_a_record_too_large_for_a_spool_line() -> None:
    refs = [PayloadRef(f"{i:064x}", "OWN") for i in range(20_000)]
    assert code(rec(payload_refs=refs)) == "LEDGER_RECORD_TOO_LARGE"
    assert code(rec({"kind": "SYNTHETIC", "note": "x" * 32_768, "n": None})) == "accepted"


def test_a_planted_secret_is_ledger_payload_secret_naming_rule_ids_only() -> None:
    # Built from parts, so this file does not match .secret-patterns itself.
    hex_key = "".join(["0123456789abcdef0123456789abcdef", "0123456789abcdef0123456789abcdef"])
    name = "".join(["private", "_key"])
    with pytest.raises(LedgerError) as info:
        prepare_record(
            rec({"kind": "SYNTHETIC", "note": f"{name}={hex_key}", "n": None}), LEDGER_RECORD_TYPES
        )
    assert info.value.code == "LEDGER_PAYLOAD_SECRET"
    assert hex_key not in str(info.value)
    assert (info.value.detail or "").startswith("rules ")
