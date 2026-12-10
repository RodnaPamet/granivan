"""ruff's TID251 refuses every wall-clock read and the decimal module outside the two
modules allowed them (G1, G3; pyproject.toml). The repository's own ruff config is run on
planted files in a scratch directory inside the repository root, so the real config, not a
copy, decides."""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import pytest
from repo_files import REPO_ROOT

CLOCK_CALLS = [
    "time.time()",
    "time.time_ns()",
    "time.monotonic()",
    "time.monotonic_ns()",
    "time.perf_counter()",
    "time.perf_counter_ns()",
    "time.clock_gettime(0)",
    "time.clock_gettime_ns(0)",
    "time.localtime()",
    "time.gmtime()",
    "time.ctime()",
    "time.asctime()",
    "datetime.datetime.now()",
    "datetime.datetime.utcnow()",
    "datetime.datetime.today()",
    "datetime.date.today()",
]


def _ruff(files: dict[str, str]) -> list[dict[str, object]]:
    scratch = Path(tempfile.mkdtemp(prefix=".ruff-plant-", dir=REPO_ROOT))
    try:
        paths: list[str] = []
        for name, text in files.items():
            path = scratch / name
            path.write_text(text, encoding="utf-8")
            paths.append(str(path))
        result = subprocess.run(  # noqa: S603 - fixed arguments, no shell
            [
                sys.executable,
                "-m",
                "ruff",
                "check",
                "--no-cache",
                "--output-format",
                "json",
                "--select",
                "TID251",
                *paths,
            ],
            cwd=REPO_ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        out: list[dict[str, object]] = json.loads(result.stdout)
        return out
    finally:
        shutil.rmtree(scratch)


@pytest.mark.parametrize("call", CLOCK_CALLS)
def test_a_wall_clock_read_is_refused(call: str) -> None:
    module = call.split(".")[0]
    found = _ruff({"planted.py": f"import {module}\n\nx = {call}\n"})
    assert [f["code"] for f in found] == ["TID251"]


def test_the_alias_forms_are_refused_too() -> None:
    found = _ruff(
        {
            "planted.py": (
                "from datetime import datetime as dt\n"
                "from time import time\n"
                "import decimal as dm\n"
                "from decimal import Decimal\n\n"
                "a = dt.now()\nb = time()\n"
            )
        }
    )
    assert sorted({str(f["code"]) for f in found}) == ["TID251"]
    assert len(found) >= 4


def test_a_conversion_is_allowed() -> None:
    source = "import datetime\n\nx = datetime.datetime(2026, 1, 1, tzinfo=datetime.UTC)\n"
    assert _ruff({"planted.py": source}) == []
