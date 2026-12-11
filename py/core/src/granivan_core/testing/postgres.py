"""The pytest side of the real-Postgres test harness (Step 0c, item 8).

The fixture asks scripts/db/test-databases.ts (the code the Jest global setup uses) for
one clone per binding of the run's templates, and tests connect to them as the role under
test, never as the superuser or a migrator: connect_as refuses any base the builder did
not list, and the secrets directory it reads holds the 26 application-role files only.

The privileged values (the superuser's password file and the full secrets directory)
reach this module only through the granivan_privileged_env fixture, which the root
conftest.py defines after taking them out of os.environ. Outside this repository's test
tree nothing provides that fixture, and granivan_databases cannot run. The node child
runs under the G49 network guard and dials only the loopback database.

Registered from the root conftest.py with pytest_plugins.
"""

from __future__ import annotations

import asyncio
import json
import secrets
import shutil
import subprocess
from collections.abc import Callable, Coroutine, Iterator, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any, ClassVar, Literal, TypeVar

import asyncpg
import pytest

Binding = Literal["paper", "live"]
BINDINGS: tuple[Binding, Binding] = ("paper", "live")

T = TypeVar("T")


class HarnessError(Exception):
    """A harness refusal: HARNESS_NOT_CONFIGURED, HARNESS_PRIVILEGED_ROLE_REFUSED, ..."""

    def __init__(self, code: str, detail: str) -> None:
        super().__init__(f"{code}: {detail}")
        self.code = code


class DbError(Exception):
    """A refusal from PostgreSQL, with its SQLSTATE and its message as sent."""

    def __init__(self, sqlstate: str, message: str) -> None:
        super().__init__(f"{sqlstate}: {message}")
        self.sqlstate = sqlstate
        self.message = message


def db_error(err: asyncpg.PostgresError) -> DbError:
    return DbError(str(err.sqlstate), str(err.args[0]) if err.args else str(err))


@dataclass(frozen=True, slots=True)
class TestDatabase:
    __test__: ClassVar[bool] = False  # not a pytest test class

    name: str
    binding: Binding
    host: str
    port: int


@dataclass(frozen=True, slots=True)
class HarnessRun:
    run_id: str
    databases: Mapping[Binding, TestDatabase]
    role_bases: frozenset[str]
    role_secrets_dir: Path


class RoleConnection:
    """A synchronous facade over one asyncpg connection and its own asyncio.Runner."""

    def __init__(self, runner: asyncio.Runner, conn: asyncpg.Connection, role: str) -> None:
        self._runner = runner
        self._conn = conn
        self.role = role

    def _run(self, coro: Coroutine[Any, Any, T]) -> T:
        try:
            return self._runner.run(coro)
        except asyncpg.PostgresError as err:
            raise db_error(err) from err

    def execute(self, sql: str, *args: object) -> str:
        return self._run(self._conn.execute(sql, *args))

    def fetch(self, sql: str, *args: object) -> list[dict[str, object]]:
        return [dict(r.items()) for r in self._run(self._conn.fetch(sql, *args))]

    def fetchval(self, sql: str, *args: object) -> object:
        value: object = self._run(self._conn.fetchval(sql, *args))
        return value

    def close(self) -> None:
        try:
            self._runner.run(self._conn.close())
        finally:
            self._runner.close()


def open_connection(db: TestDatabase, user: str, password: str) -> RoleConnection:
    """One asyncpg connection; a refusal surfaces as DbError with its SQLSTATE."""
    runner = asyncio.Runner()
    try:
        conn = runner.run(
            asyncpg.connect(
                host=db.host,
                port=db.port,
                user=user,
                password=password,
                database=db.name,
                timeout=10,
            )
        )
    except asyncpg.PostgresError as err:
        runner.close()
        raise db_error(err) from err
    except BaseException:
        runner.close()
        raise
    return RoleConnection(runner, conn, user)


def read_secret(path: Path) -> str:
    text = path.read_text(encoding="utf-8")
    if not text or "\n" in text or "\0" in text:
        raise HarnessError("HARNESS_NOT_CONFIGURED", f"{path.name} is not a one-line secret file")
    return text


def connect_as(
    db: TestDatabase, base: str, *, secrets_dir: Path, role_bases: frozenset[str]
) -> RoleConnection:
    """Connects as <base>_<binding> with that role's secret file."""
    if base not in role_bases:
        raise HarnessError(
            "HARNESS_PRIVILEGED_ROLE_REFUSED", f"{base!r} is not an application role base"
        )
    password = read_secret(secrets_dir / f"db-{base}-{db.binding}")
    return open_connection(db, f"{base}_{db.binding}", password)


@dataclass(frozen=True, slots=True)
class RoleCredentials:
    """What granivan_core.ledger.db.connect_role needs for <base>_<binding> (Step 0d2): the
    password stays in its file, and only the path is passed on (OD-91)."""

    host: str
    port: int
    database: str
    binding: Binding
    role_base: str
    password_file: Path


def role_credentials(
    db: TestDatabase, base: str, *, secrets_dir: Path, role_bases: frozenset[str]
) -> RoleCredentials:
    """The same refusal as connect_as for a base the builder did not list."""
    if base not in role_bases:
        raise HarnessError(
            "HARNESS_PRIVILEGED_ROLE_REFUSED", f"{base!r} is not an application role base"
        )
    return RoleCredentials(
        db.host, db.port, db.name, db.binding, base, secrets_dir / f"db-{base}-{db.binding}"
    )


async def open_role_connection(
    db: TestDatabase, base: str, *, secrets_dir: Path, role_bases: frozenset[str]
) -> asyncpg.Connection:
    """One raw async connection as <base>_<binding>, for the ledger's async tests (Step 0d2)."""
    c = role_credentials(db, base, secrets_dir=secrets_dir, role_bases=role_bases)
    return await asyncpg.connect(
        host=c.host,
        port=c.port,
        user=f"{base}_{db.binding}",
        password=read_secret(c.password_file),
        database=c.database,
        ssl=False,
        timeout=10,
    )


PRIVILEGED_VARIABLES = (
    "GRANIVAN_TEST_PG_HOST",
    "GRANIVAN_TEST_PG_PORT",
    "GRANIVAN_TEST_PG_SUPERUSER",
    "GRANIVAN_TEST_PG_SUPERUSER_FILE",
    "GRANIVAN_TEST_PG_SECRETS_DIR",
)


def _node_cli(repo: Path, args: list[str], env: Mapping[str, str]) -> str:
    node = shutil.which("node")
    if node is None:
        raise HarnessError("HARNESS_NOT_CONFIGURED", "node is not on PATH")
    command = [
        node,
        "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
        "--import",
        str(repo / "tests" / "setup" / "network-guard.setup.ts"),
        str(repo / "scripts" / "db" / "test-databases.ts"),
        *args,
    ]
    run = subprocess.run(  # noqa: S603 - a fixed command; no shell
        command, env=dict(env), capture_output=True, text=True, timeout=180, check=False
    )
    if run.returncode != 0:
        first = (run.stderr.strip().splitlines() or ["no output"])[0]
        raise HarnessError(
            "HARNESS_SETUP_FAILED", f"test-databases {args[0]} exited {run.returncode}: {first}"
        )
    return run.stdout.strip().splitlines()[-1]


def parse_create_output(line: str) -> HarnessRun:
    data = json.loads(line)
    host = str(data["host"])
    port = int(data["port"])
    databases: dict[Binding, TestDatabase] = {
        b: TestDatabase(str(data["databases"][b][0]), b, host, port) for b in BINDINGS
    }
    return HarnessRun(
        run_id=str(data["runId"]),
        databases=databases,
        role_bases=frozenset(str(b) for b in data["roleBases"]),
        role_secrets_dir=Path(str(data["roleSecretsDir"])),
    )


@pytest.fixture(scope="session")
def granivan_databases(
    request: pytest.FixtureRequest, granivan_privileged_env: Mapping[str, str]
) -> Iterator[HarnessRun]:
    """One clone per binding of this session's templates; dropped at the end."""
    missing = [n for n in PRIVILEGED_VARIABLES if not granivan_privileged_env.get(n)]
    if missing:
        raise HarnessError("HARNESS_NOT_CONFIGURED", f"set {', '.join(missing)}")
    repo = request.config.rootpath
    env = {**granivan_privileged_env, "PATH": granivan_privileged_env.get("PATH", "")}
    run_id = secrets.token_hex(6)
    run = parse_create_output(_node_cli(repo, ["create", "--run-id", run_id, "--clones", "1"], env))
    try:
        yield run
    finally:
        _node_cli(repo, ["drop", "--run-id", run_id], env)
        shutil.rmtree(run.role_secrets_dir.parent, ignore_errors=True)


@pytest.fixture
def db_as(granivan_databases: HarnessRun) -> Iterator[Callable[[Binding, str], RoleConnection]]:
    """db_as(binding, base) connects as <base>_<binding>; every connection is closed after."""
    opened: list[RoleConnection] = []

    def connect(binding: Binding, base: str) -> RoleConnection:
        conn = connect_as(
            granivan_databases.databases[binding],
            base,
            secrets_dir=granivan_databases.role_secrets_dir,
            role_bases=granivan_databases.role_bases,
        )
        opened.append(conn)
        return conn

    yield connect
    for conn in opened:
        conn.close()
