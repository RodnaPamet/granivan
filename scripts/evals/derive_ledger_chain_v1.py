"""Derives evals/ledger/chain-v1.jsonl, the golden ledger chain (Step 0d2, spec 2.6).

Twenty records on chain ``system``, seq 1..20, linked from the 64-zero genesis hash. Each line
is a canonical JSON object with the stored fields (seq and schema_version as decimal strings)
and its record_hash. The fixture is derived independently of both implementations: this
script uses the standard library only, never granivan_core and never TypeScript output, and
hashes with its own length-prefix loop (plan section 5.6). Python, TypeScript and SQL must
each reproduce the twenty hashes.

Every row satisfies the record table's CHECKs (chain id, a distinct lowercase UUID v4 spool
id, the type pattern, schema_version >= 1, 64 lowercase hex hashes), and every payload is a
valid ``ledger-synthetic`` v1 payload with all three keys (kind, note, n).

Payload texts are built with json.dumps(sort_keys, ensure_ascii=False, compact separators)
over ASCII keys, strings and small integers only, where that equals canonical JSON (RFC 8785):
json escapes exactly the quote, the backslash and the controls below U+0020, the short forms
where JSON has them and lowercase \\u00xx otherwise; it leaves U+007F, U+2028 and / alone.
test_golden_chain.py cross-checks every payload with granivan_core's canonical writer.

Usage: python scripts/evals/derive_ledger_chain_v1.py [--check]
"""

import argparse
import hashlib
import json
import pathlib
import struct
import sys

DOMAIN = "granivan.ledger-record/1"
CHAIN_ID = "system"
TYPE = "ledger-synthetic"
SCHEMA_VERSION = 1
GENESIS = "0" * 64
OUT = pathlib.Path(__file__).resolve().parents[2] / "evals" / "ledger" / "chain-v1.jsonl"

SHA_IBKR_A = "fff8284c807d1c1e23ad4a2f735a74b3cbd5271b2b9fead27b588361784f258f"
SHA_IBKR_B = "b60f08c78620c25c926804007d2c9b05c4908f12a855fff32e99b63c6b05e30f"
SHA_THETA = "9707a7780308a143276dc50eb6ea3b9fde8818cad45ad8b5efc94f677d5775b6"

# (note, n, refs as (licence, sha256) sorted, written_at, spool_id). written_at increases.
INPUTS: list[tuple[str, int | None, list[tuple[str, str]], str, str]] = [
    (
        "golden chain v1: genesis",
        0,
        [],
        "2027-12-31T23:59:58.000000Z",
        "19d88368-4edf-4676-9e31-39529579c7c8",
    ),
    (
        "the last microsecond of 2027",
        None,
        [],
        "2027-12-31T23:59:59.999999Z",
        "39f2c93c-3d96-498d-a82c-e62db9302525",
    ),
    (
        "multi-byte: \u00e9 \u4e2d \U0001f600",
        1,
        [("IBKR", SHA_IBKR_A)],
        "2028-01-01T00:00:00.000000Z",
        "fa8d2995-927b-4266-9396-a8041460331b",
    ),
    (
        "a NUL \u0000 inside the note",
        None,
        [],
        "2028-01-01T00:00:00.000001Z",
        "d79320db-4498-4c65-bd5a-79a6fd8d9f4d",
    ),
    (
        'escapes: quote " backslash \\ b \b f \f n \n r \r t \t us \u001f end',
        2,
        [],
        "2028-01-15T12:30:45.123456Z",
        "d26c3df8-8172-43e2-84a2-50bc1d5aa06d",
    ),
    (
        "raw: del \u007f ls \u2028 slash / end",
        None,
        [("IBKR", SHA_IBKR_B), ("THETADATA", SHA_THETA)],
        "2028-02-28T23:59:59.999999Z",
        "172c82d6-1c00-4c1b-a10d-a6d9baa1bc5f",
    ),
    (
        # 300 bytes of UTF-8: 100 two-byte characters and 100 ASCII.
        "\u00e9" * 100 + "a" * 100,
        3,
        [],
        "2028-02-29T00:00:00.999999Z",
        "4e8a9f5b-62ca-4365-848f-a10a92553c7e",
    ),
    (
        # 32,768 characters, 65,536 bytes: a length prefix with three non-zero bytes.
        "\u00e9" * 32_768,
        None,
        [],
        "2028-02-29T23:59:59.000000Z",
        "dc597495-0b35-477e-bd68-34519a7e1973",
    ),
    (
        "0.3 2.68 1.01 0.00000001",
        4,
        [("THETADATA", SHA_THETA)],
        "2028-03-01T00:00:00.000000Z",
        "c3ffaf46-d6af-4916-8b5c-37fbe7749376",
    ),
    (
        "the largest safe integer",
        9_007_199_254_740_991,
        [],
        "2028-03-01T00:00:00.500000Z",
        "fda65ee3-b1d1-4efd-b80b-580451884746",
    ),
    (
        "golden record 11",
        11,
        [("IBKR", SHA_IBKR_A)],
        "2028-06-30T12:00:00.000000Z",
        "5018c7f2-cdd5-4f16-b511-0133fd60584d",
    ),
    (
        "golden record 12",
        None,
        [],
        "2028-12-31T23:59:59.999999Z",
        "81985ae5-0bde-44d5-9e61-fc19b7090b09",
    ),
    (
        "golden record 13",
        13,
        [],
        "2029-01-01T00:00:00.000000Z",
        "c2bb15e8-df6d-4e35-9234-a1f386ca4272",
    ),
    (
        "golden record 14",
        None,
        [("IBKR", SHA_IBKR_B), ("IBKR", SHA_IBKR_A)],
        "2029-01-01T00:00:00.000010Z",
        "de2a10e4-f958-4da5-a874-a3d73d39bccc",
    ),
    (
        "golden record 15",
        15,
        [],
        "2029-03-14T01:59:26.535897Z",
        "34b5371b-7092-428f-b633-bc8d99cc5e72",
    ),
    (
        "golden record 16",
        None,
        [],
        "2029-07-04T00:00:00.000000Z",
        "d7f7702f-0ddb-4084-a59a-a936f173077d",
    ),
    (
        "golden record 17",
        17,
        [("THETADATA", SHA_THETA)],
        "2029-10-31T23:00:00.100000Z",
        "67ab3628-49a1-4170-b753-2928b12963f4",
    ),
    (
        "golden record 18",
        None,
        [],
        "2030-01-01T00:00:00.000000Z",
        "e0f55108-168d-4ca8-814a-ec61caf1dcd3",
    ),
    (
        "golden record 19",
        19,
        [],
        "2032-02-29T12:00:00.999999Z",
        "05f804e3-11f3-4172-850f-51326e4229d8",
    ),
    (
        "golden chain v1: the last record",
        20,
        [],
        "2032-03-01T00:00:00.000000Z",
        "b1cf8395-65e6-456f-867e-7701f3ebfd00",
    ),
]


def canonical(value: object) -> str:
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"))


def record_hash(fields: list[str]) -> str:
    """SHA-256 of the domain tag, then each field as a big-endian uint32 byte length and its
    UTF-8 bytes, in the order chain_id, seq, prev_hash, type, schema_version, payload,
    payload_refs, written_at, spool_id."""
    h = hashlib.sha256(DOMAIN.encode("utf-8"))
    for field in fields:
        data = field.encode("utf-8")
        h.update(struct.pack(">I", len(data)))
        h.update(data)
    return h.hexdigest()


def derive() -> str:
    """The fixture's text, one line per record, each ending in a newline."""
    lines: list[str] = []
    prev = GENESIS
    for i, (note, n, refs, written_at, spool_id) in enumerate(INPUTS, start=1):
        payload = canonical({"kind": "SYNTHETIC", "note": note, "n": n})
        payload_refs = canonical([{"licence": lic, "sha256": sha} for lic, sha in refs])
        seq = str(i)
        version = str(SCHEMA_VERSION)
        digest = record_hash(
            [CHAIN_ID, seq, prev, TYPE, version, payload, payload_refs, written_at, spool_id]
        )
        row = {
            "chain_id": CHAIN_ID,
            "seq": seq,
            "prev_hash": prev,
            "type": TYPE,
            "schema_version": version,
            "payload": payload,
            "payload_refs": payload_refs,
            "written_at": written_at,
            "spool_id": spool_id,
            "record_hash": digest,
        }
        lines.append(canonical(row) + "\n")
        prev = digest
    return "".join(lines)


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Derives evals/ledger/chain-v1.jsonl.")
    parser.add_argument(
        "--check", action="store_true", help="compare with the committed file; write nothing"
    )
    args = parser.parse_args(argv)
    text = derive().encode("utf-8")
    if args.check:
        if not OUT.exists() or OUT.read_bytes() != text:
            sys.stderr.write(f"{OUT} is not what this script derives; run it without --check\n")
            return 1
        return 0
    OUT.write_bytes(text)
    sys.stdout.write(f"wrote {OUT} ({len(INPUTS)} records)\n")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
