"""Root pytest configuration.

- G49: the network guard is installed before any test module is imported.
- G51: a test named in tests/quarantine.json (by node id) is skipped; nothing else is.
- Suite population pin: when GRANIVAN_RAN_FILES is set, the collected test files
  are written there, and scripts/ci/check-test-population.ts compares them with the
  test files git knows about.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

import netguard
import pytest

netguard.install()

ROOT = Path(__file__).resolve().parent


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
