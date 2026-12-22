"""Every IBKR cassette holds synthetic values and only fake account ids (Step 1b0 item 14;
Phase 5's "Cassettes" paragraph; D39, DT-26, G28).

A cassette is a tracked file and GitHub is a third party: it never holds a price, size or
account value IBKR delivered, nor an account id. The population is every JSON file git
lists under py/broker_*/tests/cassettes/ whose header names the IBKR cassette format, or
that lies under py/broker_ibkr/. Each must pass ``cassette_problems``: the header carries
``values: synthetic``, and every account field holds only the harness's fake account names.

Planted failures below turn each check red.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from typing import cast

import pytest
from repo_files import read_repo_file, repo_files

from granivan_broker_ibkr.cassette import CASSETTE_FORMAT, cassette_problems

SCOPE = "py/broker_ibkr/tests/cassettes/"


def _population() -> list[str]:
    out: list[str] = []
    for f in repo_files():
        if not (f.startswith("py/broker_") and "/tests/cassettes/" in f and f.endswith(".json")):
            continue
        if f.startswith(SCOPE):
            out.append(f)
            continue
        doc: object = json.loads(read_repo_file(f))
        header = cast(dict[str, object], doc).get("header") if isinstance(doc, dict) else None
        if (
            isinstance(header, dict)
            and cast(dict[str, object], header).get("format") == CASSETTE_FORMAT
        ):
            out.append(f)
    return out


def test_the_population_is_the_ibkr_cassettes() -> None:
    files = _population()
    assert len(files) >= 20
    assert all(f.startswith(SCOPE) for f in files)


def test_every_committed_cassette_is_synthetic_and_names_only_fake_accounts() -> None:
    problems = {
        f: p for f in _population() if (p := cassette_problems(json.loads(read_repo_file(f))))
    }
    assert problems == {}


def _first() -> dict[str, object]:
    return cast(dict[str, object], json.loads(read_repo_file(_population()[0])))


# Ids in IBKR's shape, joined at run time so this file holds no account number itself.
_REAL_SHAPED = ("DU" + "2468024", "U" + "13579135", "U" + "97531975")


def _drop_values(d: dict[str, object]) -> None:
    cast(dict[str, object], d["header"]).pop("values")


def _recorded_values(d: dict[str, object]) -> None:
    cast(dict[str, object], d["header"])["values"] = "recorded"


def _real_managed_account(d: dict[str, object]) -> None:
    body = {"accountsList": _REAL_SHAPED[0]}
    cast(list[object], d["steps"]).append({"reply": "ManagedAccounts", "body": body})


def _real_position_account(d: dict[str, object]) -> None:
    body = {"account": "@fake-paper," + _REAL_SHAPED[1]}
    cast(list[object], d["steps"]).append({"reply": "Position", "body": body})


def _real_clearing_account(d: dict[str, object]) -> None:
    body = {"order": {"clearingAccount": _REAL_SHAPED[2]}}
    cast(list[object], d["steps"]).append({"reply": "OpenOrder", "body": body})


@pytest.mark.parametrize(
    ("plant", "problem"),
    [
        (_drop_values, "values: synthetic"),
        (_recorded_values, "values: synthetic"),
        (_real_managed_account, "not a fake account name"),
        (_real_position_account, "not a fake account name"),
        (_real_clearing_account, "not a fake account name"),
    ],
)
def test_a_planted_cassette_is_reported(
    plant: Callable[[dict[str, object]], None], problem: str
) -> None:
    doc = _first()
    assert cassette_problems(doc) == []
    plant(doc)
    assert any(problem in p for p in cassette_problems(doc))
