"""The file population of a source scan, as git defines it (the pytest twin of
tests/helpers/repo-files.ts).

The population is tracked files plus untracked files that are not ignored
(`git ls-files --cached --others --exclude-standard`), less tracked files deleted
from the work tree. It is never a directory walk with a skip list: nothing checks a
skip list against the tree, and `.claude/worktrees/<id>/` holds a full copy of the
repository. If git cannot answer, this raises; there is no fallback to a walk.
"""

from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]

# The work tree at `cwd` decides, even when a git hook has set these for another one.
_LOCATION_VARIABLES = ("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE")


class GitListingError(RuntimeError):
    pass


def _git_ls_files(cwd: Path, flags: list[str]) -> list[str]:
    git = shutil.which("git")
    if git is None:
        raise GitListingError(
            "repo_files: git is not on PATH; there is no fallback to a directory walk."
        )
    env = {k: v for k, v in os.environ.items() if k not in _LOCATION_VARIABLES}
    # The arguments are fixed flags; only cwd varies, and it is never a shell string.
    result = subprocess.run(  # noqa: S603 - fixed git arguments, no shell
        [git, "ls-files", *flags, "-z"],
        cwd=cwd,
        env=env,
        capture_output=True,
        check=False,
    )
    if result.returncode != 0:
        detail = result.stderr.decode("utf-8", errors="replace").strip()
        raise GitListingError(
            f"repo_files: git could not list the files at {cwd}. Run the tests from a git "
            f"work tree; there is no fallback to a directory walk. git said: {detail}"
        )
    text = result.stdout.decode("utf-8", errors="surrogateescape")
    return [f for f in text.split("\0") if f]


def list_git_files(cwd: Path) -> list[str]:
    """Every file git lists in the work tree at `cwd`, as sorted repo-relative POSIX paths.

    Sorted by UTF-16 code unit, as JavaScript's default sort orders them, so both
    helpers return the same list in the same order.
    """
    listed = _git_ls_files(cwd, ["--cached", "--others", "--exclude-standard"])
    deleted = set(_git_ls_files(cwd, ["--deleted"]))
    # An unmerged path is listed once per stage, so keep each path once.
    unique = {f for f in listed if f not in deleted}
    return sorted(unique, key=lambda f: f.encode("utf-16-be", errors="surrogatepass"))


def repo_files(root: Path = REPO_ROOT) -> list[str]:
    """The repository's file population, as repo-relative POSIX paths."""
    return list_git_files(root)


def read_repo_file(rel: str, root: Path = REPO_ROOT) -> str:
    return (root / rel).read_text(encoding="utf-8")
