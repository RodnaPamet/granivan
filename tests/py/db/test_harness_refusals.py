"""The pytest harness never connects as a migrator or the superuser."""

from __future__ import annotations

import pytest

from granivan_core.testing.postgres import HarnessError, HarnessRun, connect_as


@pytest.mark.parametrize("base", ["migrator", "postgres"])
def test_a_privileged_base_is_refused(granivan_databases: HarnessRun, base: str) -> None:
    with pytest.raises(HarnessError) as info:
        connect_as(
            granivan_databases.databases["paper"],
            base,
            secrets_dir=granivan_databases.role_secrets_dir,
            role_bases=granivan_databases.role_bases,
        )
    assert info.value.code == "HARNESS_PRIVILEGED_ROLE_REFUSED"


def test_the_role_secrets_hold_no_migrator_file(granivan_databases: HarnessRun) -> None:
    names = sorted(p.name for p in granivan_databases.role_secrets_dir.iterdir())
    assert len(names) == 26
    assert not [n for n in names if n.startswith("db-migrator")]
