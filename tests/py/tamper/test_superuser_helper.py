"""The Python tamper helper works from tests/py/tamper/, and an append-only table refuses
even the superuser (APPEND_ONLY_VIOLATION, 23001)."""

from __future__ import annotations

from collections.abc import Mapping

import pytest
from db_tamper import superuser_for_tamper_test

from granivan_core.testing.postgres import DbError, HarnessRun


def test_superuser_is_refused_by_the_append_only_trigger(
    request: pytest.FixtureRequest,
    granivan_databases: HarnessRun,
    granivan_privileged_env: Mapping[str, str],
) -> None:
    su = superuser_for_tamper_test(
        request, granivan_databases.databases["paper"], granivan_privileged_env
    )
    try:
        assert su.fetchval("SELECT rolsuper FROM pg_roles WHERE rolname = current_user") is True
        su.execute("BEGIN")
        su.execute("INSERT INTO owner_command (command_id, body) VALUES (gen_random_uuid(), '{}')")
        with pytest.raises(DbError) as info:
            su.execute("UPDATE owner_command SET body = '{}'")
        su.execute("ROLLBACK")
        assert (info.value.sqlstate, info.value.message) == ("23001", "APPEND_ONLY_VIOLATION")
    finally:
        su.close()
