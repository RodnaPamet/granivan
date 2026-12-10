"""Root pytest configuration.

- G49: the network guard is installed before any test module is imported.
- G51: a test named in tests/quarantine.json (by node id) is skipped; nothing else is.
- Step 0c: the real-Postgres fixture (granivan_core.testing.postgres). The superuser's
  password file and the full secrets directory are taken out of os.environ before any
  test runs and reach a test only through the granivan_privileged_env fixture, which
  tests/py/test_privileged_db_confined.py confines to the fixture module, the tamper
  helper and tests/py/tamper/.
- Suite population pin: when GRANIVAN_RAN_FILES is set, the collected test files
  are written there, and scripts/ci/check-test-population.ts compares them with the
  test files git knows about.
"""

from __future__ import annotations

import json
import os
from collections.abc import Mapping
from pathlib import Path

import netguard
import pytest

netguard.install()

pytest_plugins = ["granivan_core.testing.postgres"]

ROOT = Path(__file__).resolve().parent

_HARNESS_VARIABLES = (
    "GRANIVAN_TEST_PG_HOST",
    "GRANIVAN_TEST_PG_PORT",
    "GRANIVAN_TEST_PG_SUPERUSER",
    "GRANIVAN_TEST_PG_SUPERUSER_FILE",
    "GRANIVAN_TEST_PG_SECRETS_DIR",
)
_PRIVILEGED: dict[str, str] = {}


def pytest_configure(config: pytest.Config) -> None:
    del config
    for name in _HARNESS_VARIABLES:
        value = os.environ.get(name)
        if value is not None:
            _PRIVILEGED[name] = value
    # The two privileged values leave the environment; tests reach them only by fixture.
    os.environ.pop("GRANIVAN_TEST_PG_SUPERUSER_FILE", None)
    os.environ.pop("GRANIVAN_TEST_PG_SECRETS_DIR", None)


@pytest.fixture(scope="session")
def granivan_privileged_env() -> Mapping[str, str]:
    """The GRANIVAN_TEST_PG_* values and PATH, for the harness CLI and the tamper helper."""
    return {**_PRIVILEGED, "PATH": os.environ.get("PATH", "")}


def _quarantined() -> frozenset[str]:
    # GRANIVAN_QUARANTINE_FILE lets a test point the runner at a fixture file.
    path = os.environ.get("GRANIVAN_QUARANTINE_FILE") or ROOT / "tests" / "quarantine.json"
    data = json.loads(Path(path).read_text())
    return frozenset(e["name"] for e in data.get("entries", []) if isinstance(e.get("name"), str))


def pytest_collection_modifyitems(items: list[pytest.Item]) -> None:
    names = _quarantined()
    for item in items:
        if item.nodeid in names:
            item.add_marker(pytest.mark.skip(reason="quarantined in tests/quarantine.json (G51)"))


def pytest_collection_finish(session: pytest.Session) -> None:
    target = os.environ.get("GRANIVAN_RAN_FILES")
    if not target:
        return
    files = sorted({item.nodeid.split("::", 1)[0] for item in session.items})
    Path(target).write_text(json.dumps(files, indent=2) + "\n")
