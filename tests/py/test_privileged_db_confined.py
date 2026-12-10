"""Step 0c, item 8, the Python twin of tests/guards/privileged-db-connections-confined:
Python tests connect as the role under test. Read over the AST of every git-listed
Python test file and helper: the tamper helper is imported only under tests/py/tamper/;
the privileged names, a computed environment key, a spawned psql-family client and the
granivan_privileged_env fixture appear only in their allowed places."""

from __future__ import annotations

import ast
import re

import pytest
from repo_files import read_repo_file, repo_files

PRIVILEGED_NAMES = [
    re.compile(r"GRANIVAN_TEST_PG_SUPERUSER_FILE"),
    re.compile(r"GRANIVAN_TEST_PG_SECRETS_DIR"),
    re.compile(r"\bmigrator_(paper|live)\b"),
    re.compile(r"db-migrator-"),
]
CLIENTS = {"psql", "pg_dump", "pg_restore", "createdb", "dropdb", "pg_ctl"}
FIXTURE = "granivan_privileged_env"
FIXTURE_PLACES = (
    "conftest.py",
    "py/core/src/granivan_core/testing/postgres.py",
    "tests/py/db_tamper.py",
)
TAMPER_DIR = "tests/py/tamper/"
GUARD = "tests/py/test_privileged_db_confined.py"


def in_scope(path: str) -> bool:
    return path.endswith(".py") and (
        path == "conftest.py"
        or path.startswith(("tests/py/", "py/core/src/granivan_core/testing/"))
        or "/tests/" in path
    )


def _env_access(node: ast.AST) -> ast.expr | None:
    """The key of os.environ[...], os.environ.get(...) or os.getenv(...), when node is one."""
    if isinstance(node, ast.Subscript) and ast.unparse(node.value) == "os.environ":
        return node.slice
    if (
        isinstance(node, ast.Call)
        and ast.unparse(node.func) in {"os.environ.get", "os.getenv", "os.environ.pop"}
        and node.args
    ):
        return node.args[0]
    return None


def problems(path: str, text: str) -> list[str]:
    out: list[str] = []
    tree = ast.parse(text, path)
    may_name = path in FIXTURE_PLACES or path.startswith(TAMPER_DIR) or path == GUARD
    for node in ast.walk(tree):
        line = getattr(node, "lineno", 0)
        if isinstance(node, ast.ImportFrom | ast.Import):
            names = (
                [node.module or ""]
                if isinstance(node, ast.ImportFrom)
                else [a.name for a in node.names]
            )
            if (
                "db_tamper" in names
                and not path.startswith(TAMPER_DIR)
                and path != "tests/py/test_tamper_path.py"
            ):
                out.append(f"{path}:{line}: imports db_tamper outside {TAMPER_DIR}")
        if isinstance(node, ast.Constant) and isinstance(node.value, str) and not may_name:
            out.extend(
                f"{path}:{line}: names {r.pattern}"
                for r in PRIVILEGED_NAMES
                if r.search(node.value)
            )
        key = _env_access(node)
        computed = key is not None and not (
            isinstance(key, ast.Constant) and isinstance(key.value, str)
        )
        if computed and path not in FIXTURE_PLACES:
            out.append(f"{path}:{line}: reads the environment with a computed key")
        if (
            isinstance(node, ast.Call)
            and ast.unparse(node.func).startswith("subprocess.")
            and node.args
        ):
            first = node.args[0]
            cmd = first.elts[0] if isinstance(first, ast.List) and first.elts else first
            if (
                isinstance(cmd, ast.Constant)
                and isinstance(cmd.value, str)
                and cmd.value.split()[0] in CLIENTS
            ):
                out.append(f"{path}:{line}: runs {cmd.value.split()[0]}")
        fixture_use = (isinstance(node, ast.arg) and node.arg == FIXTURE) or (
            isinstance(node, ast.Call)
            and ast.unparse(node.func).endswith("getfixturevalue")
            and any(isinstance(a, ast.Constant) and a.value == FIXTURE for a in node.args)
        )
        if fixture_use and not (path in FIXTURE_PLACES or path.startswith(TAMPER_DIR)):
            out.append(f"{path}:{line}: requests {FIXTURE}")
    return out


def test_the_repository_is_clean() -> None:
    files = [f for f in repo_files() if in_scope(f)]
    assert "tests/py/db_tamper.py" in files
    assert [p for f in files for p in problems(f, read_repo_file(f))] == []


PLANTED = [
    (
        "tests/py/db/test_x.py",
        "from db_tamper import superuser_for_tamper_test\n",
        "imports db_tamper",
    ),
    (
        "tests/py/db/test_x.py",
        "import os\nX = os.environ['GRANIVAN_TEST_PG_SUPERUSER_FILE']\n",
        "names GRANIVAN_TEST_PG_SUPERUSER_FILE",
    ),
    ("tests/py/db/test_x.py", "X = '/run/secrets/db-migrator-live'\n", "names db-migrator-"),
    ("tests/py/db/test_x.py", "import os\nk = 'A'\nX = os.environ.get(k)\n", "computed key"),
    (
        "tests/py/db/test_x.py",
        "import subprocess\nsubprocess.run(['psql', '-c', 'select 1'])\n",
        "runs psql",
    ),
    (
        "tests/py/db/test_x.py",
        "def test_x(granivan_privileged_env: object) -> None: ...\n",
        "requests granivan_privileged_env",
    ),
    (
        "tests/py/db/test_x.py",
        "def test_x(request):\n    request.getfixturevalue('granivan_privileged_env')\n",
        "requests granivan_privileged_env",
    ),
]


@pytest.mark.parametrize(("path", "text", "message"), PLANTED)
def test_a_planted_file_fails(path: str, text: str, message: str) -> None:
    found = problems(path, text)
    assert len(found) == 1
    assert message in found[0]


def test_the_tamper_directory_may_use_the_helper_and_the_fixture() -> None:
    text = (
        "from db_tamper import superuser_for_tamper_test\n"
        "def test_x(granivan_privileged_env: object) -> None: ...\n"
    )
    assert problems("tests/py/tamper/test_x.py", text) == []
