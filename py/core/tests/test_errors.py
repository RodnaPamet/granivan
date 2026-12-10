"""P-ERR-1 (Step 0e, spec 2.6.2): the hand-written ErrorCodeLiteral is the generated enum.

packages/core/schemas/generated/error-code.schema.json is generated from the TypeScript
union; the literal in granivan_core/errors.py is written by hand so pyright can check
it. They must hold the same members, both ways.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import get_args

import pytest

from granivan_core.errors import ConfigRefusalError, ErrorCodeLiteral, GranivanError
from granivan_core.generated.error_code import ErrorCode

SCHEMA = (
    Path(__file__).resolve().parents[3] / "packages/core/schemas/generated/error-code.schema.json"
)


def _schema_enum() -> list[str]:
    return json.loads(SCHEMA.read_text("utf-8"))["enum"]


def test_the_literal_holds_every_member_of_the_schema_enum_and_no_other() -> None:
    literal = list(get_args(ErrorCodeLiteral))
    enum = _schema_enum()
    assert len(enum) > 100
    assert sorted(set(enum) - set(literal)) == []
    assert sorted(set(literal) - set(enum)) == []
    assert len(literal) == len(set(literal))


def test_the_literal_matches_the_generated_model_too() -> None:
    root = ErrorCode.model_fields["root"].annotation
    assert set(get_args(root)) == set(get_args(ErrorCodeLiteral))


def test_the_message_is_the_code_or_the_code_and_its_detail() -> None:
    g = GranivanError("CONFIG_REFUSED", "missing required key database.host")
    assert (g.code, g.detail, str(g)) == (
        "CONFIG_REFUSED",
        "missing required key database.host",
        "CONFIG_REFUSED: missing required key database.host",
    )
    bare = GranivanError("LIVE_NOT_ENABLED")
    assert (str(bare), bare.detail) == ("LIVE_NOT_ENABLED", None)
    assert isinstance(bare, ValueError)


def test_a_config_refusal_carries_its_fields() -> None:
    name = "db-worker-paper"
    r = ConfigRefusalError(
        "SECRET_FILE_MODE", f"secret {name} must have mode 0400", secret_name=name
    )
    assert (r.code, r.secret_name, r.key_path, r.file, r.line) == (
        "SECRET_FILE_MODE",
        name,
        None,
        None,
        None,
    )
    with pytest.raises(GranivanError):
        raise r
