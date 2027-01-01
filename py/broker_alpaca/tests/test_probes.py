"""The hand probes (Step 1b item 7; G49): they refuse to run in CI, they read the key pair
only from regular files of mode 0400, and nothing in CI starts them."""

from __future__ import annotations

import importlib.util
import os
from pathlib import Path
from types import ModuleType

import pytest
from repo_files import read_repo_file, repo_files

PROBES = Path(__file__).resolve().parents[1] / "probes"


def _common(monkeypatch: pytest.MonkeyPatch) -> ModuleType:
    monkeypatch.syspath_prepend(str(PROBES))  # pyright: ignore[reportUnknownMemberType]
    spec = importlib.util.spec_from_file_location("_probe_common", PROBES / "_common.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _secrets(root: Path, mode: int) -> Path:
    root.mkdir()
    for name, value in [
        ("alpaca-data-key-id-paper", "TESTKEYID0000000"),
        ("alpaca-data-secret-key-paper", "test-secret-key-0000"),
    ]:
        (root / name).write_text(value)
        os.chmod(root / name, mode)
    return root


def test_a_probe_refuses_to_run_when_ci_is_set(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    common = _common(monkeypatch)
    monkeypatch.setenv("CI", "true")
    with pytest.raises(SystemExit) as caught:
        common.keys(str(_secrets(tmp_path / "s", 0o400)))
    assert caught.value.code == 2
    assert "CI is set" in capsys.readouterr().err


def test_a_probe_reads_the_keys_only_from_files_of_mode_0400(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    common = _common(monkeypatch)
    monkeypatch.delenv("CI", raising=False)
    with pytest.raises(SystemExit):
        common.keys(str(_secrets(tmp_path / "loose", 0o644)))
    err = capsys.readouterr().err
    assert "mode 0400" in err and "test-secret-key" not in err
    pair = common.keys(str(_secrets(tmp_path / "tight", 0o400)))
    assert (pair.key_id, pair.secret_key) == ("TESTKEYID0000000", "test-secret-key-0000")


def test_a_probe_prints_a_shape_never_a_value(monkeypatch: pytest.MonkeyPatch) -> None:
    common = _common(monkeypatch)
    assert common.mask("PA1B2C3D4E") == "AA9A9A9A9A"
    assert common.fraction_digits("2026-12-14T15:30:28.046330624Z") == 9


def test_no_workflow_and_no_test_runner_starts_a_probe() -> None:
    probes = [f for f in repo_files() if f.startswith("py/broker_alpaca/probes/")]
    assert "py/broker_alpaca/probes/rate_limit.py" in probes
    assert not any(Path(f).name.startswith("test_") for f in probes)  # pytest collects none
    workflows = [f for f in repo_files() if f.startswith(".github/")]
    assert workflows and not any("probes" in read_repo_file(f) for f in workflows)
