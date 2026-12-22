"""The cassette format and its replay harness (Step 1b0 item 14; Phase 5's "Cassettes").

The harness itself is held here: its message tables agree with ib_async's, a frame the
cassette does not expect (a request sent twice among them) is listed as a problem, and
the fake account names are replaced with ids in IBKR's shape at replay.
"""

from __future__ import annotations

import re
from typing import cast

import pytest
from ib_async import _pb_msgids as msgids  # pyright: ignore[reportPrivateUsage]
from ib_async import decoder  # pyright: ignore[reportPrivateUsage]

from granivan_broker_ibkr.cassette import (
    ACCOUNT_FIELD,
    FAKE_ACCOUNTS,
    INCOMING,
    OUTGOING,
    Cassette,
    CassetteError,
    cassette_problems,
)
from granivan_broker_ibkr.testing import load, replay
from granivan_core.egress_scan import scan

# MK-29's shape of an IBKR account id: one to four capital letters, five to twelve digits.
IBKR_ACCOUNT_SHAPE = re.compile(r"[A-Z]{1,4}[0-9]{5,12}")


def test_the_incoming_table_agrees_with_ib_asyncs_decoder() -> None:
    table = cast(dict[int, object], decoder._PROTO_MESSAGES)  # pyright: ignore[reportPrivateUsage]
    for name, msg_id in INCOMING.items():
        assert cast(str, getattr(table[msg_id], "name")) == name  # noqa: B009


def test_the_outgoing_table_agrees_with_ib_asyncs_message_ids() -> None:
    ids = {
        "REQ_MKT_DATA": 1,
        "CANCEL_MKT_DATA": 2,
        "PLACE_ORDER": 3,
        "CANCEL_ORDER": 4,
        "REQ_EXECUTIONS": 7,
        "REQ_CONTRACT_DATA": 9,
        "REQ_ALL_OPEN_ORDERS": 16,
        "REQ_CURRENT_TIME": 49,
        "REQ_MARKET_DATA_TYPE": 59,
        "REQ_POSITIONS": 61,
        "REQ_ACCOUNT_SUMMARY": 62,
        "CANCEL_ACCOUNT_SUMMARY": 63,
        "CANCEL_POSITIONS": 64,
        "START_API": 71,
        "REQ_COMPLETED_ORDERS": 99,
    }
    assert {getattr(msgids, k) for k in ids} == set(OUTGOING)
    assert all(getattr(msgids, k) == v for k, v in ids.items())
    # No global cancel is decodable: a cassette replay fails on any such frame (Step 1b2).
    assert msgids.REQ_GLOBAL_CANCEL not in OUTGOING


def test_every_fake_account_id_has_ibkrs_shape() -> None:
    assert all(IBKR_ACCOUNT_SHAPE.fullmatch(v) for v in FAKE_ACCOUNTS.values())
    assert all(name.startswith("@fake-") for name in FAKE_ACCOUNTS)


def _doc(steps: list[object], **header: object) -> dict[str, object]:
    return {
        "header": {"format": "granivan.ibkr-cassette/1", "values": "synthetic", **header},
        "server_version": 228,
        "connect": "accept",
        "steps": steps,
    }


@pytest.mark.parametrize(
    ("doc", "problem"),
    [
        ({**_doc([]), "header": {"format": "granivan.ibkr-cassette/1"}}, "values: synthetic"),
        ({**_doc([]), "header": {"format": "x", "values": "synthetic"}}, "format"),
        ({**_doc([]), "connect": "maybe"}, "connect"),
        (_doc([{"expect": "PlaceOrder"}]), "does not decode"),
        (_doc([{"reply": "Nonsense"}]), "does not encode"),
        (_doc([{"expect": "handshake", "reply": "handshake"}]), "exactly one"),
        (
            _doc([{"reply": "ManagedAccounts", "body": {"accountsList": "DU" + "1234567"}}]),
            "not a fake account name",
        ),
        (
            _doc([{"reply": "Position", "body": {"account": "@fake-paper,DU" + "0000001"}}]),
            "not a fake account name",
        ),
        (
            _doc([{"reply": "ExecutionDetails", "body": {"execution": {"acctNumber": "x1"}}}]),
            "not a fake account name",
        ),
    ],
)
def test_a_cassette_out_of_the_format_is_refused(doc: dict[str, object], problem: str) -> None:
    problems = cassette_problems(doc)
    assert any(problem in p for p in problems), problems
    with pytest.raises(CassetteError):
        Cassette.parse("planted.json", doc)


def test_a_cassette_with_fake_names_only_is_accepted() -> None:
    doc = _doc(
        [
            {"reply": "ManagedAccounts", "body": {"accountsList": "@fake-paper,@fake-live"}},
            {
                "reply": "OpenOrder",
                "body": {"order": {"account": "@fake-paper", "clearingAccount": ""}},
            },
        ]
    )
    assert cassette_problems(doc) == []


def test_a_request_sent_twice_is_a_problem_the_harness_lists() -> None:
    # The cassette expects one positions request; the second is unexpected (G7).
    r = replay(load("positions_empty"))
    try:
        assert r.call("get_positions") == {
            "broker": "ibkr",
            "as_of": "2026-12-21T15:00:00.000000Z",
            "positions": [],
        }
        again = r.call("get_positions")
    finally:
        r.close()
    assert cast(dict[str, object], again["error"])["code"] == "BROKER_CALL_FAILED"
    assert r.problems == ["unexpected PositionsRequest at step 9"]


def test_the_fake_names_reach_ib_async_as_ids_in_ibkrs_shape() -> None:
    r = replay(load("health_healthy"))
    try:
        assert r.started is not None and r.started.healthy
        # The session's health check compared the gateway's account with the fake id.
        assert r.service.stopped is None
    finally:
        r.close()


# IBKR's protobuf fields that carry an account id in the messages ibkr-read's cassettes hold.
IBKR_ACCOUNT_FIELDS = (
    "account",
    "accountId",
    "acctCode",
    "acctNumber",
    "accountName",
    "accountsList",
    "clearingAccount",
    "customerAccount",
)


@pytest.mark.parametrize("field", IBKR_ACCOUNT_FIELDS)
def test_the_egress_scanner_finds_every_fake_id_under_every_ibkr_account_field(field: str) -> None:
    # MK-29 (Step 1b0 item 13): the rule ibkr-account-number, checked against the ids the
    # cassettes replace. The TypeScript twin runs the same cases from
    # evals/egress-scan/vectors.json.
    for fake in FAKE_ACCOUNTS.values():
        assert "ibkr-account-number" in scan({field: fake}), (field, fake)
    joined = ",".join(FAKE_ACCOUNTS.values())
    assert "ibkr-account-number" in scan({field: joined})


def test_every_account_field_the_harness_guards_is_one_the_scanner_knows() -> None:
    assert all(ACCOUNT_FIELD.search(f) for f in IBKR_ACCOUNT_FIELDS)
    assert scan({"account_ref": "paper-main", "accountsList": "@fake-paper"}) == ()
