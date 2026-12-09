"""repo_files: the population is git's, proved on a throwaway repository."""

from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

import pytest
import repo_files


def _git(cwd: Path, *args: str) -> None:
    # No hook location variables and no global or system config: a personal ignore
    # file or a signing rule would change what these tests prove.
    git = shutil.which("git")
    assert git is not None
    env = {
        k: v
        for k, v in os.environ.items()
        if k not in ("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE")
    }
    env |= {"GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_SYSTEM": os.devnull}
    subprocess.run([git, *args], cwd=cwd, env=env, check=True, capture_output=True)  # noqa: S603 - fixed git arguments, no shell


def _write(root: Path, rel: str, text: str = "x\n") -> None:
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    _git(tmp_path, "init", "-q")
    # A local excludes file overrides the user's global one, which list_git_files
    # (run with the normal environment) would otherwise read.
    _write(tmp_path, ".git/empty-excludes", "")
    _git(tmp_path, "config", "core.excludesFile", str(tmp_path / ".git" / "empty-excludes"))
    _write(tmp_path, ".gitignore", "ignored-tree/\n*.log\nkept-anyway.txt\n")
    _write(tmp_path, "tracked.py")
    _write(tmp_path, "kept-anyway.txt")
    _write(tmp_path, "gone.py")
    _git(tmp_path, "add", ".gitignore", "tracked.py", "gone.py")
    _git(tmp_path, "add", "--force", "kept-anyway.txt")
    _git(
        tmp_path,
        "-c",
        "user.name=test",
        "-c",
        "user.email=test@example.invalid",
        "commit",
        "-q",
        "--no-verify",
        "-m",
        "init",
    )
    _write(tmp_path, "untracked-tree/fresh.py")
    _write(tmp_path, "ignored-tree/nested/copy.py")
    _write(tmp_path, "debug.log")
    (tmp_path / "gone.py").unlink()
    return tmp_path


def test_lists_tracked_files_and_untracked_files_git_does_not_ignore(repo: Path) -> None:
    listed = repo_files.repo_files(repo)
    # Positive controls, so the exclusions below cannot pass on an empty list.
    assert {".gitignore", "tracked.py", "untracked-tree/fresh.py"} <= set(listed)


def test_skips_every_file_git_ignores_at_any_depth(repo: Path) -> None:
    listed = repo_files.repo_files(repo)
    assert [f for f in listed if f.startswith("ignored-tree/") or f.endswith(".log")] == []


def test_keeps_a_tracked_file_even_when_an_ignore_rule_matches_it(repo: Path) -> None:
    assert "kept-anyway.txt" in repo_files.list_git_files(repo)


def test_skips_a_tracked_file_deleted_from_the_work_tree(repo: Path) -> None:
    assert "gone.py" not in repo_files.list_git_files(repo)


def test_is_exactly_the_expected_population_sorted_each_path_once(repo: Path) -> None:
    assert repo_files.list_git_files(repo) == [
        ".gitignore",
        "kept-anyway.txt",
        "tracked.py",
        "untracked-tree/fresh.py",
    ]


def test_reads_a_file_relative_to_the_root_it_is_given(repo: Path) -> None:
    assert repo_files.read_repo_file("tracked.py", repo) == "x\n"


def test_outside_a_work_tree_it_raises_and_never_walks(tmp_path: Path) -> None:
    _write(tmp_path, "file.py")
    with pytest.raises(repo_files.GitListingError, match="no fallback to a directory walk"):
        repo_files.list_git_files(tmp_path)


def test_sorts_as_the_typescript_helper_does(repo: Path) -> None:
    # By UTF-16 code unit (JavaScript's default sort) U+1F600 comes before U+FF5E,
    # because its first unit is 0xD83D. By code point it would come after.
    _write(repo, "z/\uff5e.txt")
    _write(repo, "z/\U0001f600.txt")
    listed = [f for f in repo_files.list_git_files(repo) if f.startswith("z/")]
    assert listed == ["z/\U0001f600.txt", "z/\uff5e.txt"]


def test_this_repository_has_a_non_empty_population_with_no_ignored_tree() -> None:
    files = repo_files.repo_files()
    assert {"package.json", "tests/py/repo_files.py", ".gitignore"} <= set(files)
    ignored = [
        f
        for f in files
        if f.split("/", 1)[0] in ("node_modules", ".venv", "coverage")
        or f.startswith(".claude/worktrees/")
        or f == ".claude/settings.local.json"
    ]
    assert ignored == []
    assert repo_files.REPO_ROOT == Path(__file__).resolve().parents[2]
