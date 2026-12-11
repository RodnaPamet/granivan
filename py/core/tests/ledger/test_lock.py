"""Step 0d2, spec 2.1.5: the lock's judgement of a holder with an injected ProcessInfo (the
twin of 0d's lock.test.ts), and the lock file's name and content as TypeScript writes them."""

from __future__ import annotations

import asyncio
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import cast

import pytest

from granivan_core.canonical_json import canonical_json_text, parse_json
from granivan_core.ledger import LedgerError
from granivan_core.ledger.spool.fs import OS_SPOOL_FS
from granivan_core.ledger.spool.lock import (
    HeldLock,
    LockEvent,
    acquire_lock,
    lock_held_by,
    lock_name,
)
from granivan_core.ledger.spool.process_info import (
    LINUX_PROCESS_INFO,
    ProcessInfo,
    linux_start_token,
    pid_ns_key,
)


@dataclass
class World:
    boot: str = "boot-a"
    ns: str = "pid:[4026531836]"
    host: str = "h1"
    #: pid -> start token of the processes alive in our namespace.
    procs: dict[int, str] = field(default_factory=lambda: {100: "5000"})
    eperm: set[int] = field(default_factory=lambda: set())
    tokens: dict[int, str] = field(default_factory=lambda: {})


class Info:
    def __init__(self, w: World, pid: int) -> None:
        self._w = w
        self._pid = pid

    def pid(self) -> int:
        return self._pid

    def start_token(self, pid: int) -> str | None:
        return self._w.tokens.get(pid) or self._w.procs.get(pid)

    def boot_id(self) -> str:
        return self._w.boot

    def pid_ns(self) -> str:
        return self._w.ns

    def host(self) -> str:
        return self._w.host

    def signalable(self, pid: int) -> bool:
        return pid in self._w.procs or pid in self._w.eperm


def holder_file(
    d: Path,
    pid: int,
    token: str,
    *,
    boot: str = "boot-a",
    ns: str = "pid:[4026531836]",
    host: str = "h1",
) -> str:
    name = lock_name("owner", pid, token, ns)
    content = {
        "bootId": boot,
        "host": host,
        "kind": "owner",
        "pid": pid,
        "pidNs": ns,
        "processName": "worker-paper",
        "startToken": token,
    }
    (d / name).write_text(canonical_json_text(content), "utf-8")
    return name


def acquire(d: Path, info: ProcessInfo, events: list[LockEvent] | None = None) -> HeldLock:
    async def go() -> HeldLock:
        return await acquire_lock(
            fs=OS_SPOOL_FS,
            directory=str(d),
            info=info,
            kind="owner",
            process_name="worker-paper",
            on_event=None if events is None else events.append,
        )

    return asyncio.run(go())


def refused(d: Path, info: Info) -> LedgerError:
    with pytest.raises(LedgerError) as e:
        acquire(d, info)
    assert e.value.code == "LEDGER_SPOOL_LOCKED"
    return e.value


def test_a_live_holder_refuses_and_the_newcomer_removes_its_own_file(tmp_path: Path) -> None:
    w = World()
    w.procs[200] = "7000"
    name = holder_file(tmp_path, 200, "7000")
    err = refused(tmp_path, Info(w, 100))
    assert "pid 200 on host h1" in (err.detail or "")
    assert os.listdir(tmp_path) == [name]


@pytest.mark.parametrize(
    ("case", "setup", "holder"),
    [
        ("a dead pid (ESRCH)", {}, {"pid": 300, "token": "1"}),
        ("a reused pid, another start token", {300: "2"}, {"pid": 300, "token": "1"}),
        ("another boot", {300: "1"}, {"pid": 300, "token": "1", "boot": "boot-old"}),
        (
            "another PID namespace, same host",
            {},
            {"pid": 1, "token": "3", "ns": "pid:[4026532266]"},
        ),
    ],
)
def test_a_dead_holder_is_taken_over(
    tmp_path: Path, case: str, setup: dict[int, str], holder: dict[str, object]
) -> None:
    del case
    w = World()
    w.procs.update(setup)
    pid = holder["pid"]
    token = holder["token"]
    assert isinstance(pid, int) and isinstance(token, str)
    boot = holder.get("boot", "boot-a")
    ns = holder.get("ns", "pid:[4026531836]")
    assert isinstance(boot, str) and isinstance(ns, str)
    old = holder_file(tmp_path, pid, token, boot=boot, ns=ns)
    events: list[LockEvent] = []
    lock = acquire(tmp_path, Info(w, 100), events)
    assert os.listdir(tmp_path) == [lock.name]
    assert events == [{"type": "spool.stale_lock_removed", "file": old, "pid": pid, "host": "h1"}]
    asyncio.run(lock.release())
    assert os.listdir(tmp_path) == []


def test_eperm_counts_as_alive(tmp_path: Path) -> None:
    w = World()
    w.eperm.add(300)  # kill(300, 0) fails EPERM: another user's process
    w.tokens[300] = "1"
    holder_file(tmp_path, 300, "1")
    refused(tmp_path, Info(w, 100))


def test_another_namespace_on_another_host_refuses(tmp_path: Path) -> None:
    holder_file(tmp_path, 1, "3", ns="pid:[4026532999]", host="h2")
    err = refused(tmp_path, Info(World(), 100))
    assert "host h2" in (err.detail or "")


def test_a_damaged_lock_file_is_judged_by_its_name(tmp_path: Path) -> None:
    w = World()
    w.procs[200] = "7000"
    (tmp_path / lock_name("owner", 200, "7000", w.ns)).write_text("{", "utf-8")
    refused(tmp_path, Info(w, 100))


def test_two_acquirers_never_both_hold(tmp_path: Path) -> None:
    # Model: each acquirer is create, then list. All interleavings of the two step lists.
    orders = ["A1A2B1B2", "A1B1A2B2", "A1B1B2A2", "B1A1A2B2", "B1A1B2A2", "B1B2A1A2"]
    for order in orders:
        files: set[str] = set()
        held: dict[str, bool] = {}
        for i in range(0, len(order), 2):
            who, step = order[i], order[i + 1]
            other = "B" if who == "A" else "A"
            if step == "1":
                files.add(who)
            elif other in files:
                files.discard(who)
            else:
                held[who] = True
        assert not (held.get("A") and held.get("B")), order
    # And with the real code: a live second acquirer refuses while the first holds.
    w = World()
    w.procs[200] = "7000"
    first = acquire(tmp_path, Info(w, 100))
    refused(tmp_path, Info(w, 200))
    asyncio.run(first.release())

    # Two acquirers on one event loop, both created before either lists: at least one refuses.
    async def both() -> tuple[HeldLock | BaseException, ...]:
        async def one(pid: int) -> HeldLock:
            return await acquire_lock(
                fs=OS_SPOOL_FS,
                directory=str(tmp_path),
                info=Info(w, pid),
                kind="owner",
                process_name="worker-paper",
            )

        return await asyncio.gather(one(100), one(200), return_exceptions=True)

    results = asyncio.run(both())
    held_locks = [r for r in results if isinstance(r, HeldLock)]
    assert len(held_locks) <= 1
    assert all(
        isinstance(r, HeldLock) or (isinstance(r, LedgerError) and r.code == "LEDGER_SPOOL_LOCKED")
        for r in results
    )
    for h in held_locks:
        asyncio.run(h.release())


def test_the_real_lock_file_has_the_typescript_name_and_keys(tmp_path: Path) -> None:
    lock = acquire(tmp_path, LINUX_PROCESS_INFO)
    pid = os.getpid()
    token = LINUX_PROCESS_INFO.start_token(pid)
    assert token is not None and token.isdigit()
    ns = os.readlink("/proc/self/ns/pid")
    assert lock.name == f"lock.owner.{pid}.{token}.{pid_ns_key(ns)}"
    assert pid_ns_key(ns).isdigit()
    parsed = parse_json((tmp_path / lock.name).read_text("utf-8"))
    assert isinstance(parsed, dict)
    content = cast("dict[str, object]", parsed)
    assert sorted(content) == [
        "bootId",
        "host",
        "kind",
        "pid",
        "pidNs",
        "processName",
        "startToken",
    ]
    assert content["pid"] == pid and content["startToken"] == token and content["pidNs"] == ns
    assert oct((tmp_path / lock.name).stat().st_mode & 0o777) == "0o600"
    assert asyncio.run(
        lock_held_by(OS_SPOOL_FS, str(tmp_path), LINUX_PROCESS_INFO, "owner", pid, token)
    )
    assert not asyncio.run(
        lock_held_by(OS_SPOOL_FS, str(tmp_path), LINUX_PROCESS_INFO, "owner", pid, "1")
    )
    asyncio.run(lock.release())


def test_linux_start_token_reads_field_22_after_the_last_paren() -> None:
    stat = "1234 (a) b (c)) S " + " ".join(str(i) for i in range(4, 30))
    assert linux_start_token(stat) == "22"
    assert linux_start_token("no paren") is None
    assert linux_start_token("1 (x) S 4 5") is None
