"""The directory lock (Step 0d2, the twin of packages/ledger/src/spool/lock.ts), built
create-then-list so it needs no atomic rename: create lock.<kind>.<pid>.<start_token>.<pid_ns>
with O_EXCL, fsync it and the directory, then list the other locks of that kind and judge
each holder:

- another boot                              -> dead (the machine rebooted)
- same PID namespace                        -> alive when kill(pid, 0) works (or EPERM) and
                                               the PID's start token is the recorded one
- another PID namespace, same host name     -> dead (an earlier run of this container)
- another PID namespace, another host name  -> alive (another container; refuse)

A live holder: remove our own file, refuse LEDGER_SPOOL_LOCKED. A dead one: remove its file
and emit ``spool.stale_lock_removed``. The file's content is canonical JSON with the
TypeScript (camelCase) keys, because the file is shared across languages.
"""

from __future__ import annotations

import os
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal, TypedDict, cast

from granivan_core.canonical_json import canonical_json_text, parse_json
from granivan_core.ledger.codes import LedgerError
from granivan_core.ledger.spool.files import LOCK_NAME_RE
from granivan_core.ledger.spool.fs import (
    FLAG_CREATE,
    SPOOL_FILE_MODE,
    SpoolFs,
    errno_of,
    fsync_dir,
)
from granivan_core.ledger.spool.process_info import ProcessInfo, pid_ns_key

LockKind = Literal["owner", "sealer"]


class LockEvent(TypedDict):
    type: Literal["spool.stale_lock_removed"]
    file: str
    pid: int
    host: str | None


@dataclass(frozen=True, slots=True)
class LockIdentity:
    kind: LockKind
    pid: int
    start_token: str
    boot_id: str
    pid_ns: str
    host: str
    process_name: str

    def content(self) -> str:
        """The lock file's text, with TypeScript's keys."""
        return canonical_json_text(
            {
                "bootId": self.boot_id,
                "host": self.host,
                "kind": self.kind,
                "pid": self.pid,
                "pidNs": self.pid_ns,
                "processName": self.process_name,
                "startToken": self.start_token,
            }
        )


def lock_name(kind: LockKind, pid: int, start_token: str, pid_ns: str) -> str:
    return f"lock.{kind}.{pid}.{start_token}.{pid_ns_key(pid_ns)}"


def own_identity(info: ProcessInfo, kind: LockKind, process_name: str) -> LockIdentity:
    pid = info.pid()
    start_token = info.start_token(pid)
    if start_token is None:
        raise LedgerError(
            "LEDGER_SPOOL_LOCKED", f"cannot read this process's start time (pid {pid})"
        )
    return LockIdentity(
        kind, pid, start_token, info.boot_id(), info.pid_ns(), info.host(), process_name
    )


@dataclass(frozen=True, slots=True)
class Holder:
    """What a lock file names: from its name always, from its content when it is readable."""

    pid: int
    start_token: str
    pid_ns_key: str
    boot_id: str | None
    host: str | None


async def _read_holder(fs: SpoolFs, d: str, name: str) -> Holder | None:
    m = LOCK_NAME_RE.fullmatch(name)
    if m is None:
        return None
    pid, token, ns = int(m.group(2)), m.group(3), m.group(4)
    try:
        raw = await fs.read_from(os.path.join(d, name), 0)
    except OSError as err:
        if errno_of(err) == "ENOENT":
            return None  # released meanwhile
        return Holder(pid, token, ns, None, None)
    try:
        content = parse_json(raw.decode("utf-8"))
    except ValueError:
        # Being written by its creator, or damaged: judge by the name.
        return Holder(pid, token, ns, None, None)
    if not isinstance(content, dict):
        return Holder(pid, token, ns, None, None)
    c = cast("dict[str, object]", content)
    boot, host = c.get("bootId"), c.get("host")
    return Holder(
        pid,
        token,
        ns,
        boot if isinstance(boot, str) else None,
        host if isinstance(host, str) else None,
    )


def holder_alive(info: ProcessInfo, h: Holder) -> bool:
    """Whether the holder of a lock file is alive, by the rules above. Unknown is alive."""
    if h.boot_id is not None and h.boot_id != info.boot_id():
        return False
    if h.pid_ns_key == pid_ns_key(info.pid_ns()):
        return info.signalable(h.pid) and info.start_token(h.pid) == h.start_token
    if h.host is None:
        return True
    return h.host != info.host()


class HeldLock:
    def __init__(self, fs: SpoolFs, d: str, name: str, identity: LockIdentity) -> None:
        self._fs = fs
        self._dir = d
        self.name = name
        self.identity = identity
        self._released = False

    async def release(self) -> None:
        if self._released:
            return
        self._released = True
        await _remove(self._fs, self._dir, self.name)


async def _remove(fs: SpoolFs, d: str, name: str) -> None:
    try:
        await fs.unlink(os.path.join(d, name))
    except OSError:
        pass
    try:
        await fsync_dir(fs, d)
    except OSError:
        pass


async def acquire_lock(
    *,
    fs: SpoolFs,
    directory: str,
    info: ProcessInfo,
    kind: LockKind,
    process_name: str,
    on_event: Callable[[LockEvent], None] | None = None,
) -> HeldLock:
    d = directory
    me = own_identity(info, kind, process_name)
    name = lock_name(kind, me.pid, me.start_token, me.pid_ns)
    path = os.path.join(d, name)
    try:
        h = await fs.open(path, FLAG_CREATE, SPOOL_FILE_MODE)
    except OSError as err:
        if errno_of(err) == "EEXIST":
            raise LedgerError("LEDGER_SPOOL_LOCKED", f"this process already holds {name}") from None
        raise
    try:
        data = me.content().encode("utf-8")
        if await h.write(data) != len(data):
            raise OSError("short write of the lock file")
        await h.fsync()
    finally:
        await h.close()
    await fsync_dir(fs, d)
    try:
        prefix = f"lock.{kind}."
        others = sorted(n for n in await fs.readdir(d) if n.startswith(prefix) and n != name)
        for other in others:
            holder = await _read_holder(fs, d, other)
            if holder is None:
                continue
            if holder_alive(info, holder):
                host = "unknown" if holder.host is None else holder.host
                raise LedgerError(
                    "LEDGER_SPOOL_LOCKED", f"{other} is held by pid {holder.pid} on host {host}"
                )
            try:
                await fs.unlink(os.path.join(d, other))
            except OSError as err:
                if errno_of(err) != "ENOENT":
                    raise
            await fsync_dir(fs, d)
            if on_event is not None:
                on_event(
                    {
                        "type": "spool.stale_lock_removed",
                        "file": other,
                        "pid": holder.pid,
                        "host": holder.host,
                    }
                )
    except BaseException:
        await _remove(fs, d, name)
        raise
    return HeldLock(fs, d, name, me)


async def lock_held_by(
    fs: SpoolFs, d: str, info: ProcessInfo, kind: LockKind, pid: int, start_token: str
) -> bool:
    """Whether lock.<kind>.<pid>.<start_token>.<our pid_ns> exists and its holder is alive (a
    sealer's check that its owner, itself or its parent, holds the directory)."""
    holder = await _read_holder(fs, d, lock_name(kind, pid, start_token, info.pid_ns()))
    return holder is not None and holder_alive(info, holder)
