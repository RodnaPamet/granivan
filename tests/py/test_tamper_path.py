"""The Python tamper rule: only a test under tests/py/tamper/ may act as the superuser."""

from __future__ import annotations

from pathlib import Path

import pytest
from db_tamper import assert_tamper_caller

from granivan_core.testing.postgres import HarnessError

ROOT = Path(__file__).resolve().parents[2]


def test_a_tamper_test_passes() -> None:
    assert_tamper_caller(ROOT / "tests/py/tamper/test_x.py", ROOT)


@pytest.mark.parametrize(
    "rel", ["tests/py/db/test_x.py", "tests/tamper/x.test.ts", "tests/py/tamperx/test_x.py"]
)
def test_other_files_are_refused(rel: str) -> None:
    with pytest.raises(HarnessError) as info:
        assert_tamper_caller(ROOT / rel, ROOT)
    assert info.value.code == "HARNESS_TAMPER_OUTSIDE_TAMPER_DIR"


def test_an_unknown_caller_is_refused() -> None:
    with pytest.raises(HarnessError):
        assert_tamper_caller(None, ROOT)
