"""Step 0c through the pytest fixture: tests connect as the role under test, and the
grants of section 3.4 hold from Python as they do from TypeScript."""

from __future__ import annotations

import uuid
from collections.abc import Callable

import pytest

from granivan_core.testing.postgres import (
    BINDINGS,
    Binding,
    DbError,
    HarnessRun,
    RoleConnection,
    TestDatabase,
    connect_as,
)

DbAs = Callable[[Binding, str], RoleConnection]


def refused(conn: RoleConnection, sql: str) -> str:
    with pytest.raises(DbError) as info:
        conn.execute(sql)
    return info.value.sqlstate


@pytest.mark.parametrize("binding", BINDINGS)
def test_desk_inserts_into_owner_command_and_cannot_read_it(db_as: DbAs, binding: Binding) -> None:
    desk = db_as(binding, "desk")
    assert desk.fetchval("SELECT current_user::text") == f"desk_{binding}"
    command_id = str(uuid.uuid4())
    sql = "INSERT INTO public.owner_command (command_id, body) VALUES ($1::uuid, '{\"a\":1}')"
    assert desk.execute(sql, command_id) == "INSERT 0 1"
    assert refused(desk, "SELECT command_id FROM public.owner_command") == "42501"


def test_worker_select_star_on_account_is_refused(db_as: DbAs) -> None:
    worker = db_as("paper", "worker")
    assert refused(worker, "SELECT * FROM public.account") == "42501"
    rows = worker.fetch("SELECT account_id, alias, binding FROM public.account ORDER BY alias")
    assert [r["alias"] for r in rows][:2] == ["fixture-1", "fixture-2"]


@pytest.mark.parametrize("base", ["model_read", "notifier"])
def test_other_roles_do_not_read_database_binding(db_as: DbAs, base: str) -> None:
    for binding in BINDINGS:
        assert (
            refused(db_as(binding, base), "SELECT binding FROM public.database_binding") == "42501"
        )


@pytest.mark.parametrize(
    "base", ["worker", "validator", "executor", "registrar", "updater", "desk", "validator_review"]
)
def test_binding_readers_read_database_binding(db_as: DbAs, base: str) -> None:
    """Step 0d (seam S1) and Step 0e: the sealer's and every process's start check read it."""
    for binding in BINDINGS:
        conn = db_as(binding, base)
        assert conn.fetch("SELECT lower(binding) AS b FROM public.database_binding") == [
            {"b": binding}
        ]


def test_worker_paper_cannot_connect_to_the_live_database(granivan_databases: HarnessRun) -> None:
    live = granivan_databases.databases["live"]
    paper_role_on_live = TestDatabase(live.name, "paper", live.host, live.port)
    with pytest.raises(DbError) as info:
        connect_as(
            paper_role_on_live,
            "worker",
            secrets_dir=granivan_databases.role_secrets_dir,
            role_bases=granivan_databases.role_bases,
        ).close()
    assert info.value.sqlstate == "42501"
