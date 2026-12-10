"""PRIVILEGED. The one way a Python test acts as the cluster superuser (Step 0c, item 8).

superuser_for_tamper_test refuses unless the requesting test file is under
tests/py/tamper/ (pytest cannot collect tests/tamper/, so Python has its own tamper
directory). The privileged values arrive as the granivan_privileged_env fixture, which
the caller requests; tests/py/test_privileged_db_confined.py confines both.
"""

from __future__ import annotations

from collections.abc import Mapping
from pathlib import Path, PurePosixPath

import pytest

from granivan_core.testing.postgres import (
    HarnessError,
    RoleConnection,
    TestDatabase,
    open_connection,
    read_secret,
)

TAMPER_DIR = PurePosixPath("tests/py/tamper")


def assert_tamper_caller(path: Path | None, root: Path) -> None:
    rel = (
        None
        if path is None
        else PurePosixPath(path.resolve().relative_to(root.resolve()).as_posix())
    )
    if rel is None or TAMPER_DIR not in rel.parents:
        raise HarnessError(
            "HARNESS_TAMPER_OUTSIDE_TAMPER_DIR",
            f"{rel or 'an unknown file'} is not under {TAMPER_DIR}/",
        )


def superuser_for_tamper_test(
    request: pytest.FixtureRequest, db: TestDatabase, privileged: Mapping[str, str]
) -> RoleConnection:
    assert_tamper_caller(request.path, request.config.rootpath)
    password = read_secret(Path(privileged["GRANIVAN_TEST_PG_SUPERUSER_FILE"]))
    return open_connection(db, privileged["GRANIVAN_TEST_PG_SUPERUSER"], password)
