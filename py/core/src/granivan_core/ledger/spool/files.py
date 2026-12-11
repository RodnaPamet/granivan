"""Spool directory layout and ownership checks (Step 0d2, the twin of
packages/ledger/src/spool/files.ts)::

    <spool_root>/<binding>/<process_name>/
        lock.owner.<pid>.<start_token>.<pid_ns>    the spool owner (the writing process)
        lock.sealer.<pid>.<start_token>.<pid_ns>   the sealer (same process, or its child)
        <process_name>.<file_seq:016d>.jsonl        spool files; the highest is the active one

One directory belongs to one process. A symlink, a non-regular file, a file named for another
process or any other name refuses (LEDGER_SPOOL_NOT_OWNED); a directory that is a symlink,
foreign-owned or open to group/other refuses (LEDGER_SPOOL_DIR_UNSAFE).
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass
from typing import Final

from granivan_core.ledger.codes import LedgerError
from granivan_core.ledger.config import Binding
from granivan_core.ledger.spool.fs import SPOOL_DIR_MODE, SpoolFs, errno_of

LOCK_NAME_RE: Final = re.compile(
    r"^lock\.(owner|sealer)\.([0-9]+)\.([A-Za-z0-9-]+)\.([A-Za-z0-9-]+)$"
)


def spool_dir(root: str, binding: Binding, process_name: str) -> str:
    return os.path.join(root, binding, process_name)


def spool_file_name(process_name: str, file_seq: int) -> str:
    return f"{process_name}.{file_seq:016d}.jsonl"


def _file_re(process_name: str) -> re.Pattern[str]:
    return re.compile(rf"^{re.escape(process_name)}\.([0-9]{{16}})\.jsonl$")


async def _check_dir(fs: SpoolFs, path: str) -> None:
    s = await fs.lstat(path)
    if s.is_symbolic_link:
        raise LedgerError("LEDGER_SPOOL_DIR_UNSAFE", f"{path} is a symlink")
    if not s.is_directory:
        raise LedgerError("LEDGER_SPOOL_DIR_UNSAFE", f"{path} is not a directory")
    uid = fs.getuid()
    if uid >= 0 and s.uid != uid:
        raise LedgerError("LEDGER_SPOOL_DIR_UNSAFE", f"{path} is owned by uid {s.uid}, not {uid}")
    if s.mode & 0o077 != 0:
        raise LedgerError(
            "LEDGER_SPOOL_DIR_UNSAFE",
            f"{path} grants group or other access (mode {s.mode & 0o777:o})",
        )


async def _mkdir_if_missing(fs: SpoolFs, path: str) -> None:
    try:
        await fs.mkdir(path, SPOOL_DIR_MODE)
    except OSError as err:
        if errno_of(err) != "EEXIST":
            raise


async def ensure_spool_dir(fs: SpoolFs, root: str, binding: Binding, process_name: str) -> str:
    """Creates missing <binding> and <process_name> directories (0700) and checks both."""
    await _mkdir_if_missing(fs, root)
    b = os.path.join(root, binding)
    await _mkdir_if_missing(fs, b)
    await _check_dir(fs, b)
    d = os.path.join(b, process_name)
    await _mkdir_if_missing(fs, d)
    await _check_dir(fs, d)
    return d


async def check_spool_dir(fs: SpoolFs, root: str, binding: Binding, process_name: str) -> str:
    """Checks an existing directory without creating it (the sealer)."""
    b = os.path.join(root, binding)
    d = os.path.join(b, process_name)
    try:
        await _check_dir(fs, b)
        await _check_dir(fs, d)
    except OSError as err:
        if errno_of(err) == "ENOENT":
            raise LedgerError(
                "LEDGER_SPOOL_NOT_OWNED", f"{d} does not exist: no owner has opened it"
            ) from None
        raise
    return d


@dataclass(frozen=True, slots=True)
class SpoolFileEntry:
    name: str
    path: str
    file_seq: int


@dataclass(frozen=True, slots=True)
class SpoolListing:
    files: tuple[SpoolFileEntry, ...]
    locks: tuple[str, ...]


async def list_spool_dir(fs: SpoolFs, d: str, process_name: str) -> SpoolListing:
    """Lists the directory; any entry that is not this process's lock or spool file refuses."""
    file_re = _file_re(process_name)
    real_dir = await fs.realpath(d)
    files: list[SpoolFileEntry] = []
    locks: list[str] = []
    for name in sorted(await fs.readdir(d)):
        path = os.path.join(d, name)
        if LOCK_NAME_RE.fullmatch(name) is not None:
            try:
                s = await fs.lstat(path)
            except OSError:
                continue  # removed between readdir and lstat: a lock released meanwhile
            if not s.is_file or s.is_symbolic_link:
                raise LedgerError("LEDGER_SPOOL_NOT_OWNED", f"{name} is not a regular file")
            locks.append(name)
            continue
        m = file_re.fullmatch(name)
        if m is None:
            raise LedgerError(
                "LEDGER_SPOOL_NOT_OWNED", f"{name} is not a spool file of {process_name}"
            )
        s = await fs.lstat(path)
        if s.is_symbolic_link or not s.is_file:
            raise LedgerError(
                "LEDGER_SPOOL_NOT_OWNED", f"{name} is a symlink or not a regular file"
            )
        if os.path.dirname(await fs.realpath(path)) != real_dir:
            raise LedgerError("LEDGER_SPOOL_NOT_OWNED", f"{name} resolves outside {d}")
        files.append(SpoolFileEntry(name, path, int(m.group(1))))
    files.sort(key=lambda f: f.file_seq)
    return SpoolListing(tuple(files), tuple(locks))
