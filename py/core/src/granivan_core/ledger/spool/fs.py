"""The narrow file-system surface the spool writer, reader, lock and sealer use (Step 0d2,
the twin of packages/ledger/src/spool/fs.ts): injected, so a test can fail or stop the writer
at a named point. ``OsSpoolFs`` opens spool files O_WRONLY|O_CREAT|O_EXCL|O_APPEND|O_NOFOLLOW
(plus O_CLOEXEC), mode 0600, and reads them O_RDONLY|O_NOFOLLOW. Every call that touches the
disk runs in a worker thread (``asyncio.to_thread``), so the event loop never waits on it.
"""

from __future__ import annotations

import asyncio
import errno
import os
import stat
from dataclasses import dataclass
from typing import Final, Protocol


class SpoolFileHandle(Protocol):
    async def write(self, data: bytes) -> int:
        """Returns the bytes written; fewer than given is a short write."""
        ...

    async def fsync(self) -> None: ...

    async def truncate(self, length: int) -> None: ...

    async def close(self) -> None: ...


class SpoolDirHandle(Protocol):
    async def fsync(self) -> None: ...

    async def close(self) -> None: ...


@dataclass(frozen=True, slots=True)
class SpoolStat:
    is_file: bool
    is_directory: bool
    is_symbolic_link: bool
    uid: int
    mode: int
    size: int


class SpoolFs(Protocol):
    async def open(self, path: str, flags: int, mode: int) -> SpoolFileHandle: ...

    async def open_dir(self, path: str) -> SpoolDirHandle: ...

    async def readdir(self, path: str) -> list[str]: ...

    async def lstat(self, path: str) -> SpoolStat: ...

    async def realpath(self, path: str) -> str: ...

    async def mkdir(self, path: str, mode: int) -> None: ...

    async def unlink(self, path: str) -> None: ...

    async def read_from(self, path: str, offset: int) -> bytes:
        """The bytes from ``offset`` to the end, read O_RDONLY|O_NOFOLLOW."""
        ...

    def getuid(self) -> int: ...


_CLOEXEC: Final = os.O_CLOEXEC
_NOFOLLOW: Final = os.O_NOFOLLOW
_DIRECTORY: Final = os.O_DIRECTORY

#: The open flags of the three ways a spool file is opened.
FLAG_CREATE: Final = os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_APPEND | _NOFOLLOW | _CLOEXEC
FLAG_READ: Final = os.O_RDONLY | _NOFOLLOW | _CLOEXEC
#: For cutting a torn tail of a closed file: no O_APPEND, no O_CREAT.
FLAG_REWRITE: Final = os.O_WRONLY | _NOFOLLOW | _CLOEXEC
SPOOL_FILE_MODE: Final = 0o600
SPOOL_DIR_MODE: Final = 0o700


class _OsFileHandle:
    def __init__(self, fd: int) -> None:
        self._fd = fd

    async def write(self, data: bytes) -> int:
        return await asyncio.to_thread(os.write, self._fd, data)

    async def fsync(self) -> None:
        await asyncio.to_thread(os.fsync, self._fd)

    async def truncate(self, length: int) -> None:
        await asyncio.to_thread(os.ftruncate, self._fd, length)

    async def close(self) -> None:
        await asyncio.to_thread(os.close, self._fd)


class _OsDirHandle:
    def __init__(self, fd: int) -> None:
        self._fd = fd

    async def fsync(self) -> None:
        await asyncio.to_thread(os.fsync, self._fd)

    async def close(self) -> None:
        await asyncio.to_thread(os.close, self._fd)


def _read_from(path: str, offset: int) -> bytes:
    fd = os.open(path, FLAG_READ)
    try:
        size = os.fstat(fd).st_size
        if size <= offset:
            return b""
        chunks: list[bytes] = []
        got = 0
        while got < size - offset:
            chunk = os.pread(fd, size - offset - got, offset + got)
            if not chunk:
                break
            chunks.append(chunk)
            got += len(chunk)
        return b"".join(chunks)
    finally:
        os.close(fd)


def _lstat(path: str) -> SpoolStat:
    s = os.lstat(path)
    return SpoolStat(
        is_file=stat.S_ISREG(s.st_mode),
        is_directory=stat.S_ISDIR(s.st_mode),
        is_symbolic_link=stat.S_ISLNK(s.st_mode),
        uid=s.st_uid,
        mode=s.st_mode,
        size=s.st_size,
    )


class OsSpoolFs:
    """The real file system."""

    async def open(self, path: str, flags: int, mode: int) -> SpoolFileHandle:
        return _OsFileHandle(await asyncio.to_thread(os.open, path, flags, mode))

    async def open_dir(self, path: str) -> SpoolDirHandle:
        fd = await asyncio.to_thread(os.open, path, os.O_RDONLY | _DIRECTORY | _NOFOLLOW)
        return _OsDirHandle(fd)

    async def readdir(self, path: str) -> list[str]:
        return await asyncio.to_thread(os.listdir, path)

    async def lstat(self, path: str) -> SpoolStat:
        return await asyncio.to_thread(_lstat, path)

    async def realpath(self, path: str) -> str:
        return await asyncio.to_thread(os.path.realpath, path, strict=True)

    async def mkdir(self, path: str, mode: int) -> None:
        await asyncio.to_thread(os.mkdir, path, mode)

    async def unlink(self, path: str) -> None:
        await asyncio.to_thread(os.unlink, path)

    async def read_from(self, path: str, offset: int) -> bytes:
        return await asyncio.to_thread(_read_from, path, offset)

    def getuid(self) -> int:
        return os.getuid()


OS_SPOOL_FS: Final[SpoolFs] = OsSpoolFs()


async def fsync_dir(fs: SpoolFs, path: str) -> None:
    """fsync a directory, so a created, renamed or removed entry survives a crash."""
    d = await fs.open_dir(path)
    try:
        await d.fsync()
    finally:
        await d.close()


def errno_of(err: BaseException) -> str | None:
    """The errno name of an OSError (``ENOENT``), as TS reads ``err.code``."""
    if isinstance(err, OSError) and err.errno is not None:
        return errno.errorcode.get(err.errno)
    return None
