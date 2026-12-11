"""Step 0d2, spec 2.2 and 3.1: the verify CLI's arguments are TypeScript's; every flag is
required; a usage error exits 1 with LEDGER_VERIFY_ARGS_INVALID on stderr, never argparse's 2
(which would read as a break). run_verify over an in-memory source prints one canonical line
per chain and exits 0 or 2."""

from __future__ import annotations

import asyncio
import dataclasses
import json
import uuid

import pytest

from granivan_core.canonical_json import canonical_json_text
from granivan_core.instant import Instant
from granivan_core.ledger import ZERO_HASH, RecordHashFields, record_hash
from granivan_core.ledger.__main__ import (
    VerifyArgs,
    VerifyArgsError,
    binding_of_database,
    main,
    parse_verify_args,
    run_verify,
)
from granivan_core.ledger.verify import StoredRecordRow

BASE = Instant.parse("2026-12-09T00:00:00.000000Z")


def build_chain(chain_id: str, count: int) -> list[StoredRecordRow]:
    """A linked chain (test_verify_unit.py holds the full port of 0d's chain-fixtures)."""
    rows: list[StoredRecordRow] = []
    prev = ZERO_HASH
    for i in range(1, count + 1):
        payload = canonical_json_text({"kind": "SYNTHETIC", "note": f"cli {i}", "n": i})
        micros = BASE.plus_micros(i * 1_000_001).epoch_micros
        spool_id = str(uuid.uuid4())
        h = record_hash(
            RecordHashFields(
                chain_id,
                i,
                prev,
                "ledger-synthetic",
                1,
                payload,
                "[]",
                Instant.from_epoch_micros(micros).to_canonical(),
                spool_id,
            )
        )
        rows.append(
            StoredRecordRow(
                str(i), prev, h, "ledger-synthetic", 1, payload, "[]", str(micros), spool_id
            )
        )
        prev = h
    return rows


class Memory:
    def __init__(self, by_chain: dict[str, list[StoredRecordRow]]) -> None:
        self.by_chain = by_chain

    async def read_page(self, chain_id: str, after_seq: int, limit: int) -> list[StoredRecordRow]:
        return [r for r in self.by_chain.get(chain_id, []) if int(r.seq) > after_seq][:limit]

    async def max_seq(self, chain_id: str) -> int | None:
        return max((int(r.seq) for r in self.by_chain.get(chain_id, [])), default=None)

    async def next_chains(self, after: str | None, limit: int) -> list[str]:
        return sorted(c for c, rs in self.by_chain.items() if rs and c > (after or ""))[:limit]


class Tail:
    def __init__(self, sealed: int | None) -> None:
        self.sealed = sealed

    async def max_sealed_seq(self, chain_id: str) -> int | None:
        del chain_id
        return self.sealed


CONN = [
    "--host",
    "127.0.0.1",
    "--port",
    "5432",
    "--role",
    "worker",
    "--password-file",
    "/run/secrets/db-worker-paper",
]


def test_a_full_argument_list_parses_and_the_binding_comes_from_the_database_name() -> None:
    assert parse_verify_args(
        ["verify", "--database", "granivan_paper", "--chain", "system", *CONN]
    ) == VerifyArgs(
        database="granivan_paper",
        binding="paper",
        chain="system",
        host="127.0.0.1",
        port=5432,
        role="worker",
        password_file=CONN[-1],
    )
    a = parse_verify_args(["verify", "--database", "granivan_live", "--all", *CONN])
    assert (a.binding, a.chain) == ("live", None)
    assert binding_of_database("granivan_test_c_0123456789ab_paper_w1") == "paper"
    assert binding_of_database("postgres") is None


def without(flag: str) -> list[str]:
    i = CONN.index(flag)
    return CONN[:i] + CONN[i + 2 :]


BAD: list[tuple[str, list[str]]] = [
    ("no arguments", []),
    ("missing --database", ["verify", "--chain", "system", *CONN]),
    ("missing --host", ["verify", "--database", "granivan_paper", "--all", *without("--host")]),
    ("missing --port", ["verify", "--database", "granivan_paper", "--all", *without("--port")]),
    ("missing --role", ["verify", "--database", "granivan_paper", "--all", *without("--role")]),
    (
        "missing --password-file",
        ["verify", "--database", "granivan_paper", "--all", *without("--password-file")],
    ),
    (
        "both --chain and --all",
        ["verify", "--database", "granivan_paper", "--chain", "system", "--all", *CONN],
    ),
    ("neither --chain nor --all", ["verify", "--database", "granivan_paper", *CONN]),
    ("--all twice", ["verify", "--database", "granivan_paper", "--all", "--all", *CONN]),
    (
        "--database twice",
        ["verify", "--database", "granivan_paper", "--database", "granivan_paper", "--all", *CONN],
    ),
    (
        "an unknown role",
        ["verify", "--database", "granivan_paper", "--all", *CONN[:4], "--role", "desk", *CONN[6:]],
    ),
    ("a database of no binding", ["verify", "--database", "postgres", "--all", *CONN]),
    (
        "a chain that is no chain id",
        ["verify", "--database", "granivan_paper", "--chain", "acct-1", *CONN],
    ),
    (
        "a port out of range",
        [
            "verify",
            "--database",
            "granivan_paper",
            "--all",
            *CONN[:2],
            "--port",
            "70000",
            *CONN[4:],
        ],
    ),
    (
        "a port that is no integer",
        ["verify", "--database", "granivan_paper", "--all", *CONN[:2], "--port", "54x", *CONN[4:]],
    ),
    (
        "a password on the command line",
        ["verify", "--database", "granivan_paper", "--all", *CONN, "--password", "x"],
    ),
    ("an abbreviated flag", ["verify", "--data", "granivan_paper", "--all", *CONN]),
    ("a flag with no value", ["verify", "--database", "--all", *CONN]),
    ("no connection flags", ["verify", "--database", "granivan_paper", "--all"]),
    ("another command", ["seal", "--database", "granivan_paper", "--all", *CONN]),
    ("an extra positional", ["verify", "extra", "--database", "granivan_paper", "--all", *CONN]),
    ("help", ["verify", "--help"]),
]


@pytest.mark.parametrize("argv", [b[1] for b in BAD], ids=[b[0] for b in BAD])
def test_each_usage_error_is_ledger_verify_args_invalid(argv: list[str]) -> None:
    with pytest.raises(VerifyArgsError, match=r"^LEDGER_VERIFY_ARGS_INVALID"):
        parse_verify_args(argv)


@pytest.mark.parametrize("argv", [b[1] for b in BAD], ids=[b[0] for b in BAD])
def test_main_exits_1_never_2_on_a_usage_error(
    argv: list[str], capsys: pytest.CaptureFixture[str]
) -> None:
    assert main(argv) == 1
    out, err = capsys.readouterr()
    assert out == ""
    assert err.startswith("LEDGER_VERIFY_ARGS_INVALID")


def test_a_password_file_that_cannot_be_read_exits_1(capsys: pytest.CaptureFixture[str]) -> None:
    argv = ["verify", "--database", "granivan_paper", "--all", *CONN[:6]]
    assert main([*argv, "--password-file", "/nonexistent/granivan/db-worker-paper"]) == 1
    assert "LEDGER_CONFIG_INVALID" in capsys.readouterr().err


def test_run_verify_prints_one_line_per_chain_and_exits_2_on_a_break() -> None:
    acct = "6f1c2a3b-4d5e-4f60-8a71-92b3c4d5e6f7"
    good = build_chain("system", 4)
    other = build_chain(acct, 3)
    lines: list[str] = []
    by_chain: dict[str, list[StoredRecordRow]] = {"system": good, acct: other}
    assert asyncio.run(run_verify(None, Memory(by_chain), Tail(None), lines.append)) == 0
    assert [json.loads(line) for line in lines] == [
        {"chain": acct, "result": "OK", "records": "3"},
        {"chain": "system", "result": "OK", "records": "4"},
    ]
    # The line is canonical JSON: sorted keys, no spaces.
    assert lines[0] == f'{{"chain":"{acct}","records":"3","result":"OK"}}'
    lines.clear()
    broken = list(good)
    broken[1] = dataclasses.replace(broken[1], payload=broken[0].payload)
    by_chain["system"] = broken
    assert asyncio.run(run_verify(None, Memory(by_chain), Tail(None), lines.append)) == 2
    b = json.loads(lines[1])
    assert {k: b[k] for k in ("chain", "result", "seq", "code")} == {
        "chain": "system",
        "result": "BREAK",
        "seq": "2",
        "code": "LEDGER_HASH_MISMATCH",
    }
    lines.clear()
    assert asyncio.run(run_verify(acct, Memory(by_chain), Tail(None), lines.append, 2)) == 0
    assert [json.loads(line) for line in lines] == [{"chain": acct, "result": "OK", "records": "3"}]


def test_the_tail_cross_check_breaks_through_run_verify() -> None:
    lines: list[str] = []
    rows = build_chain("system", 4)
    assert asyncio.run(run_verify("system", Memory({"system": rows}), Tail(5), lines.append)) == 2
    b = json.loads(lines[0])
    assert (b["seq"], b["code"], b["detail"].startswith("TAIL_BELOW_STATUS")) == (
        "5",
        "LEDGER_SEQ_GAP",
        True,
    )
