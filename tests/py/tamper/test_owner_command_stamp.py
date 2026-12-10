"""The cross-language check of the TypeScript owner-command-stamp test: the database's
body_hash is granivan_core.content_id of the stored body, and each database carries its
binding."""

from __future__ import annotations

import uuid
from collections.abc import Callable, Mapping

import pytest
from db_tamper import superuser_for_tamper_test

from granivan_core.canonical_json import canonical_json_text, parse_json
from granivan_core.content_id import content_id
from granivan_core.testing.postgres import Binding, HarnessRun, RoleConnection


def test_body_hash_is_the_content_id(
    request: pytest.FixtureRequest,
    granivan_databases: HarnessRun,
    granivan_privileged_env: Mapping[str, str],
    db_as: Callable[[Binding, str], RoleConnection],
) -> None:
    value = {"kind": "HALT", "b": [1, "x"], "a": None}
    body = canonical_json_text(value)
    command_id = str(uuid.uuid4())
    db_as("paper", "desk").execute(
        "INSERT INTO public.owner_command (command_id, body) VALUES ($1::uuid, $2)",
        command_id,
        body,
    )
    su = superuser_for_tamper_test(
        request, granivan_databases.databases["paper"], granivan_privileged_env
    )
    try:
        row = su.fetch(
            "SELECT body, body_hash FROM owner_command WHERE command_id = $1::uuid", command_id
        )
        assert row[0]["body"] == body
        assert row[0]["body_hash"] == content_id("granivan.owner-command/1", parse_json(body))
        assert su.fetchval("SELECT binding FROM database_binding") == "PAPER"
    finally:
        su.close()
    live = superuser_for_tamper_test(
        request, granivan_databases.databases["live"], granivan_privileged_env
    )
    try:
        assert live.fetchval("SELECT binding FROM database_binding") == "LIVE"
    finally:
        live.close()
