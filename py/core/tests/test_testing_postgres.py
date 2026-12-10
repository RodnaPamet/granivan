"""Unit tests of granivan_core.testing.postgres that need no database."""

from __future__ import annotations

import json
from pathlib import Path

import asyncpg
import pytest

from granivan_core.testing.postgres import (
    DbError,
    HarnessError,
    TestDatabase,
    connect_as,
    db_error,
    parse_create_output,
)

DB = TestDatabase("granivan_test_c_0123456789ab_paper_w1", "paper", "127.0.0.1", 5432)


def test_a_postgres_error_maps_to_its_sqlstate_and_message() -> None:
    err = db_error(asyncpg.InsufficientPrivilegeError("permission denied for table account"))
    assert isinstance(err, DbError)
    assert (err.sqlstate, err.message) == ("42501", "permission denied for table account")


@pytest.mark.parametrize("base", ["migrator", "postgres", "desk_paper"])
def test_connect_as_refuses_a_base_outside_the_list_before_any_socket(base: str) -> None:
    with pytest.raises(HarnessError) as info:
        connect_as(
            DB, base, secrets_dir=Path("/nonexistent"), role_bases=frozenset({"desk", "worker"})
        )
    assert info.value.code == "HARNESS_PRIVILEGED_ROLE_REFUSED"


def test_the_create_output_is_read() -> None:
    line = json.dumps(
        {
            "runId": "0123456789ab",
            "host": "127.0.0.1",
            "port": 5432,
            "databases": {"paper": ["p_w1"], "live": ["l_w1"]},
            "roleBases": ["desk", "worker"],
            "roleSecretsDir": "/run/x/role-secrets",
        }
    )
    run = parse_create_output(line)
    assert run.databases["live"] == TestDatabase("l_w1", "live", "127.0.0.1", 5432)
    assert run.role_bases == frozenset({"desk", "worker"})
    assert run.role_secrets_dir == Path("/run/x/role-secrets")
