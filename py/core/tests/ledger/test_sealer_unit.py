"""Step 0d2, spec 2.1.7 (the twin of 0d's sealer.test.ts): the sealer with an in-memory port
and the real file system. Lines seal in order; the classification table is walked row by row;
the back-off doubles to 16 x the interval and stays there; SEEN reaches every owned row
including "system"; only closed, fully sealed files are deleted; stop() waits for the append in
flight and writes nothing after it."""

from __future__ import annotations

import asyncio
import os
from collections.abc import Awaitable, Callable, Coroutine, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pytest

from granivan_core.clock import SYSTEM_CLOCK, Clock
from granivan_core.instant import Instant
from granivan_core.ledger import LEDGER_RECORD_TYPES, LedgerDbError, LedgerError, LedgerRecordInput
from granivan_core.ledger.sealer.db_port import AppendResult, DatabaseIdentity, OwnedRow
from granivan_core.ledger.sealer.sealer import Sealer, SealerEvent, SealerOptions, create_sealer
from granivan_core.ledger.spool.fs import OsSpoolFs
from granivan_core.ledger.spool.line import SpoolLineRecord
from granivan_core.ledger.spool.writer import (
    SPOOL_OK,
    SPOOL_UNWRITABLE,
    SpoolOptions,
    SpoolOwner,
    SpoolWriter,
    open_spool,
)

A = "6f1c2a3b-4d5e-4f60-8a71-92b3c4d5e6f7"
B = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"


def rec(n: int, chain: str = "system") -> LedgerRecordInput:
    return LedgerRecordInput(
        chain, "ledger-synthetic", 1, {"kind": "SYNTHETIC", "note": f"r{n}", "n": n}, []
    )


class DbErr:
    @staticmethod
    def lock_timeout() -> LedgerDbError:
        return LedgerDbError("LEDGER_LOCK_TIMEOUT", "55P03", ledger_code="LEDGER_LOCK_TIMEOUT")

    @staticmethod
    def revoked() -> LedgerDbError:
        return LedgerDbError("DB_42501", "42501")

    @staticmethod
    def chain_unknown() -> LedgerDbError:
        return LedgerDbError("LEDGER_CHAIN_UNKNOWN", "22023", ledger_code="LEDGER_CHAIN_UNKNOWN")

    @staticmethod
    def clock_regression() -> LedgerDbError:
        return LedgerDbError(
            "LEDGER_CLOCK_REGRESSION", "22008", ledger_code="LEDGER_CLOCK_REGRESSION"
        )

    @staticmethod
    def not_owner() -> LedgerDbError:
        return LedgerDbError(
            "LEDGER_STATUS_NOT_OWNER", "42501", ledger_code="LEDGER_STATUS_NOT_OWNER"
        )

    @staticmethod
    def connection() -> LedgerDbError:
        return LedgerDbError("DB_CONNECTION", None)

    @staticmethod
    def sqlstate(s: str) -> LedgerDbError:
        return LedgerDbError(f"DB_{s}", s)


@dataclass(frozen=True)
class StatusWrite:
    chain_id: str
    event: str
    code: str | None
    oldest: str | None
    at: str


@dataclass
class AppendCall:
    spool_id: str
    oldest: str | None
    spool_failure: bool


@dataclass
class FakePort:
    """A database clock that moves forward on every read, chains, rows, scripted refusals."""

    tick: int = 0
    identity_value: DatabaseIdentity = field(
        default_factory=lambda: DatabaseIdentity("granivan_paper", "paper")
    )
    sealed: dict[str, tuple[str, int]] = field(default_factory=lambda: {})
    order: list[str] = field(default_factory=lambda: [])
    seqs: dict[str, int] = field(default_factory=lambda: {})
    writes: list[StatusWrite] = field(default_factory=lambda: [])
    append_calls: list[AppendCall] = field(default_factory=lambda: [])
    foreign: set[str] = field(default_factory=lambda: set())
    owned_rows_value: list[OwnedRow] = field(default_factory=lambda: [])
    #: Consumed one per append attempt: an exception to raise, or None to succeed.
    append_script: list[Exception | None] = field(default_factory=lambda: [])
    append_gate: Callable[[], Awaitable[None]] | None = None
    count_calls: int = 0

    def now(self) -> str:
        self.tick += 1000
        return Instant.parse("2026-12-10T00:00:00.000000Z").plus_micros(self.tick).to_canonical()

    async def db_time(self) -> str:
        return self.now()

    async def identity(self) -> DatabaseIdentity:
        return self.identity_value

    async def owned_rows(self, process_name: str) -> Sequence[OwnedRow]:
        del process_name
        return self.owned_rows_value

    def _write(self, chain: str, event: str, code: str | None, oldest: str | None) -> None:
        if chain in self.foreign:
            raise DbErr.not_owner()
        self.writes.append(StatusWrite(chain, event, code, oldest, self.now()))

    async def append_and_record(
        self, line: SpoolLineRecord, oldest_unsealed_at: str | None, spool_failure: bool
    ) -> AppendResult:
        self.append_calls.append(AppendCall(line.spool_id, oldest_unsealed_at, spool_failure))
        scripted = self.append_script.pop(0) if self.append_script else None
        if scripted is not None:
            raise scripted
        if self.append_gate is not None:
            await self.append_gate()
        if line.chain_id in self.foreign:
            raise DbErr.not_owner()
        old = self.sealed.get(line.spool_id)
        if old is not None:
            seq = old[1]
        else:
            seq = self.seqs.get(line.chain_id, 0) + 1
            self.seqs[line.chain_id] = seq
            self.sealed[line.spool_id] = (line.chain_id, seq)
            self.order.append(line.spool_id)
        self._write(line.chain_id, "SUCCESS", None, oldest_unsealed_at)
        if spool_failure:
            self._write(line.chain_id, "FAILURE", "LEDGER_SPOOL_UNWRITABLE", oldest_unsealed_at)
        return AppendResult(seq, "0" * 64, old is not None)

    async def record_status(
        self, chain_id: str, event: Any, failure_code: str | None, oldest_unsealed_at: str | None
    ) -> None:
        self._write(chain_id, str(event), failure_code, oldest_unsealed_at)

    async def count_sealed(self, spool_ids: Sequence[str]) -> int:
        self.count_calls += 1
        return sum(1 for s in spool_ids if s in self.sealed)

    def writes_for(self, chain: str) -> list[StatusWrite]:
        return [w for w in self.writes if w.chain_id == chain]


class ManualClock:
    """monotonic_ns moves only when the test moves it."""

    def __init__(self) -> None:
        self.t = 0

    def now(self) -> Instant:
        raise AssertionError("the sealer never reads the wall clock")

    def monotonic_ns(self) -> int:
        return self.t


class RecordingFs(OsSpoolFs):
    def __init__(self) -> None:
        self.calls: list[str] = []

    async def unlink(self, path: str) -> None:
        await super().unlink(path)
        self.calls.append(f"unlink {os.path.basename(path)}")

    async def open_dir(self, path: str) -> Any:
        inner = await super().open_dir(path)
        calls = self.calls

        class Dir:
            async def fsync(self) -> None:
                await inner.fsync()
                calls.append("fsyncdir")

            async def close(self) -> None:
                await inner.close()

        return Dir()


async def until(cond: Callable[[], bool], what: str, seconds: float = 5.0) -> None:
    """Polls until ``cond`` holds (sleeps only; no clock read)."""
    waited = 0.0
    while not cond():
        if waited >= seconds:
            raise AssertionError(f"timed out waiting for {what}")
        await asyncio.sleep(0.01)
        waited += 0.01


@dataclass
class Rig:
    root: Path
    dir: Path
    port: FakePort
    writer: SpoolWriter
    sealer: Sealer
    events: list[SealerEvent]
    fs: RecordingFs


def options(
    root: Path,
    owner: SpoolOwner,
    port: FakePort,
    events: list[SealerEvent],
    *,
    chains: Sequence[str] = (),
    pass_interval_ms: int = 20,
    clock: Clock = SYSTEM_CLOCK,
    fs: OsSpoolFs | None = None,
) -> SealerOptions:
    return SealerOptions(
        spool_root=str(root),
        binding="paper",
        database="granivan_paper",
        process_name="worker-paper",
        owner=owner,
        db=port,
        lock_timeout_ms=1000,
        pass_interval_ms=pass_interval_ms,
        chains=list(chains),
        registry=LEDGER_RECORD_TYPES,
        clock=clock,
        events=events.append,
        fs=fs,
    )


def run_rig(
    tmp_path: Path,
    body: Callable[[Rig], Coroutine[Any, Any, None]],
    *,
    port: FakePort | None = None,
    chains: Sequence[str] = (),
    pass_interval_ms: int = 20,
    start: bool = True,
    clock: Clock = SYSTEM_CLOCK,
) -> None:
    async def main() -> None:
        holder: list[Sealer] = []
        writer = await open_spool(
            SpoolOptions(
                spool_root=str(tmp_path),
                binding="paper",
                database="granivan_paper",
                process_name="worker-paper",
                registry=LEDGER_RECORD_TYPES,
                on_accepted=lambda: holder[0].wake() if holder else None,
                on_spool_health=lambda h: holder[0].report_spool_health(h) if holder else None,
            )
        )
        p = port or FakePort()
        events: list[SealerEvent] = []
        fs = RecordingFs()
        sealer = create_sealer(
            options(
                tmp_path,
                writer.owner,
                p,
                events,
                chains=chains,
                pass_interval_ms=pass_interval_ms,
                clock=clock,
                fs=fs,
            )
        )
        holder.append(sealer)
        r = Rig(tmp_path, tmp_path / "paper" / "worker-paper", p, writer, sealer, events, fs)
        try:
            if start:
                await sealer.start()
            await body(r)
        finally:
            await sealer.stop()
            await writer.close()

    asyncio.run(main())


def test_seals_in_order_and_writes_seen_on_system_every_pass(tmp_path: Path) -> None:
    async def body(r: Rig) -> None:
        ids = [(await r.writer.seal(rec(i, A))).spool_id for i in range(5)]
        await until(lambda: len(r.port.order) == 5, "five sealed")
        assert r.port.order == ids
        before = len(r.port.writes_for("system"))
        await until(lambda: len(r.port.writes_for("system")) >= before + 3, "system rounds")
        assert all(w.event == "SEEN" for w in r.port.writes_for("system"))
        sealed = [e for e in r.events if e["type"] == "sealer.sealed"]
        assert sealed[0] == {"type": "sealer.sealed", "chainId": A, "seq": "1", "replayed": False}

    run_rig(tmp_path, body)


TERMINAL = [
    ("LEDGER_CHAIN_UNKNOWN", DbErr.chain_unknown),
    ("LEDGER_STATUS_NOT_OWNER", DbErr.not_owner),
    ("DB_22P02", lambda: DbErr.sqlstate("22P02")),
    ("DB_22023", lambda: DbErr.sqlstate("22023")),
    ("DB_XX000", lambda: DbErr.sqlstate("XX000")),
    ("LEDGER_ARGUMENT_INVALID", lambda: LedgerError("LEDGER_ARGUMENT_INVALID", "x")),
]
RETRYABLE = [
    ("LEDGER_LOCK_TIMEOUT", DbErr.lock_timeout),
    ("LEDGER_CLOCK_REGRESSION", DbErr.clock_regression),
    ("DB_42501", DbErr.revoked),
    ("DB_CONNECTION", DbErr.connection),
    *[
        (f"DB_{s}", (lambda s=s: DbErr.sqlstate(s)))
        for s in ("40001", "40P01", "57014", "25P04", "23505", "08006", "57P01", "53300")
    ],
]


@pytest.mark.parametrize(("code", "make"), TERMINAL, ids=[c for c, _ in TERMINAL])
def test_a_terminal_refusal_halts_at_that_line_with_failure_on_every_owned_row(
    tmp_path: Path, code: str, make: Callable[[], Exception]
) -> None:
    port = FakePort(append_script=[None, make()])

    async def body(r: Rig) -> None:
        for i in (1, 2, 3):
            await r.writer.seal(rec(i, A))
        await until(lambda: r.sealer.state == "HALTED", "HALTED")
        assert r.sealer.halt_code == code
        assert len(port.order) == 1
        for chain in ("system", A, B):
            last = port.writes_for(chain)[-1]
            assert (last.event, last.code) == ("FAILURE", code)
        halted = [e for e in r.events if e["type"] == "sealer.halted"]
        assert len(halted) == 1 and halted[0]["code"] == code
        assert halted[0]["file"] is not None and halted[0]["line"] is not None
        await until(
            lambda: not any(n.startswith("lock.sealer.") for n in os.listdir(r.dir)),
            "the sealer lock released",
        )
        assert any(n.endswith(".jsonl") for n in os.listdir(r.dir))  # the file is kept

    run_rig(tmp_path, body, port=port, chains=[B])


@pytest.mark.parametrize(("code", "make"), RETRYABLE, ids=[c for c, _ in RETRYABLE])
def test_a_retryable_refusal_retries_the_same_line_never_skipping_it(
    tmp_path: Path, code: str, make: Callable[[], Exception]
) -> None:
    port = FakePort(append_script=[make(), make()])

    async def body(r: Rig) -> None:
        a = await r.writer.seal(rec(1))
        b = await r.writer.seal(rec(2))
        await until(lambda: len(port.order) == 2, "both sealed")
        assert port.order == [a.spool_id, b.spool_id]
        assert [c.spool_id for c in port.append_calls[:3]] == [a.spool_id] * 3
        failures = [w.code for w in port.writes_for("system") if w.event == "FAILURE"]
        assert failures == [code, code]
        assert r.sealer.state == "RUNNING"
        assert port.sealed[a.spool_id][1] == 1

    run_rig(tmp_path, body, port=port)


def test_the_back_off_doubles_to_16_times_the_interval_and_stays_there(tmp_path: Path) -> None:
    clock = ManualClock()
    port = FakePort(append_script=[DbErr.lock_timeout() for _ in range(7)])
    interval_ns = 60_000 * 1_000_000

    async def body(r: Rig) -> None:
        await r.writer.seal(rec(1))
        await until(lambda: len(port.append_calls) == 1, "first attempt")
        for n, factor in enumerate((1, 2, 4, 8, 16, 16), start=2):
            due = clock.t + interval_ns * factor
            clock.t = due - 1
            idle = sum(1 for e in r.events if e["type"] == "sealer.idle")
            r.sealer.wake()
            await until(
                lambda idle=idle: sum(1 for e in r.events if e["type"] == "sealer.idle") > idle,
                "a pass",
            )
            assert len(port.append_calls) == n - 1, f"retried before {factor} x the interval"
            clock.t = due
            r.sealer.wake()
            await until(lambda n=n: len(port.append_calls) == n, f"attempt {n}")
        clock.t += interval_ns * 16
        r.sealer.wake()
        await until(lambda: len(port.order) == 1, "sealed at last")
        assert r.sealer.state == "RUNNING"

    run_rig(tmp_path, body, port=port, pass_interval_ms=60_000, clock=clock)


def test_status_not_owner_on_the_start_row_halts_at_once(tmp_path: Path) -> None:
    port = FakePort(foreign={"system"})

    async def body(r: Rig) -> None:
        with pytest.raises(LedgerError) as e:
            await r.sealer.start()
        assert e.value.code == "LEDGER_STATUS_NOT_OWNER"
        assert r.sealer.state == "HALTED"
        assert port.append_calls == [] and port.writes_for("system") == []

    run_rig(tmp_path, body, port=port, start=False)


def test_a_binding_mismatch_at_start_refuses_before_any_pass(tmp_path: Path) -> None:
    port = FakePort(identity_value=DatabaseIdentity("granivan_live", "live"))

    async def body(r: Rig) -> None:
        with pytest.raises(LedgerError) as e:
            await r.sealer.start()
        assert e.value.code == "LEDGER_SPOOL_BINDING_MISMATCH"
        assert r.sealer.state == "STOPPED" and port.writes == []
        assert not any(n.startswith("lock.sealer.") for n in os.listdir(r.dir))

    run_rig(tmp_path, body, port=port, start=False)


def test_a_sealer_without_a_live_owner_lock_refuses_not_owned(tmp_path: Path) -> None:
    async def main() -> None:
        w = await open_spool(
            SpoolOptions(
                spool_root=str(tmp_path),
                binding="paper",
                database="granivan_paper",
                process_name="worker-paper",
                registry=LEDGER_RECORD_TYPES,
            )
        )
        events: list[SealerEvent] = []
        wrong = SpoolOwner(w.owner.pid, "1")
        s = create_sealer(options(tmp_path, wrong, FakePort(), events))
        with pytest.raises(LedgerError) as e:
            await s.start()
        assert e.value.code == "LEDGER_SPOOL_NOT_OWNED" and s.state == "STOPPED"
        await w.close()
        # No directory at all: the same code.
        s2 = create_sealer(options(tmp_path / "none", w.owner, FakePort(), events))
        with pytest.raises(LedgerError) as e2:
            await s2.start()
        assert e2.value.code == "LEDGER_SPOOL_NOT_OWNED"

    asyncio.run(main())


def test_status_not_owner_from_an_append_halts_without_a_retry(tmp_path: Path) -> None:
    port = FakePort(foreign={A})

    async def body(r: Rig) -> None:
        await r.writer.seal(rec(1, A))
        await until(lambda: r.sealer.state == "HALTED", "HALTED")
        assert r.sealer.halt_code == "LEDGER_STATUS_NOT_OWNER"
        assert len(port.append_calls) == 1 and port.writes_for(A) == []

    run_rig(tmp_path, body, port=port)


def test_oldest_unsealed_at_is_the_first_seen_pass_time(tmp_path: Path) -> None:
    port = FakePort(append_script=[DbErr.lock_timeout() for _ in range(3)])

    async def body(r: Rig) -> None:
        await r.writer.seal(rec(1, A))
        await until(lambda: len(port.append_calls) >= 1, "first attempt")
        await until(lambda: any(w.event == "FAILURE" for w in port.writes_for(A)), "FAILURE")
        first_seen = next(w.oldest for w in port.writes_for(A) if w.event == "FAILURE")
        assert first_seen is not None and first_seen.endswith("Z")
        await r.writer.seal(rec(2, A))
        await until(lambda: len(port.order) == 2, "both sealed", 8)
        backlog = {w.oldest for w in port.writes_for(A) if w.event != "SUCCESS" and w.oldest}
        assert backlog == {first_seen}
        calls = [c for c in port.append_calls if c.spool_id in port.sealed]
        assert calls[-1].oldest is None
        assert port.writes_for(A)[-1].oldest is None

    run_rig(tmp_path, body, port=port, pass_interval_ms=30)


def test_a_back_off_on_an_account_chain_keeps_seen_on_system(tmp_path: Path) -> None:
    port = FakePort(append_script=[DbErr.lock_timeout() for _ in range(20)])

    async def body(r: Rig) -> None:
        await r.writer.seal(rec(1, A))
        await until(lambda: len(port.append_calls) >= 5, "five attempts", 8)
        seen = [w for w in port.writes_for("system") if w.event == "SEEN"]
        assert len(seen) >= 10
        assert r.sealer.state == "RUNNING"

    run_rig(tmp_path, body, port=port)


def test_owned_rows_outside_chains_and_the_spool_get_seen(tmp_path: Path) -> None:
    port = FakePort(owned_rows_value=[OwnedRow(B, None)])

    async def body(r: Rig) -> None:
        await until(lambda: len(port.writes_for(B)) >= 3, "B rows")
        assert all(w.event == "SEEN" for w in port.writes_for(B))

    run_rig(tmp_path, body, port=port)


def test_a_restart_with_a_stored_oldest_never_writes_a_later_value(tmp_path: Path) -> None:
    stored = "2026-12-09T23:00:00.000000Z"
    port = FakePort(
        owned_rows_value=[OwnedRow(A, stored)],
        append_script=[DbErr.revoked() for _ in range(50)],
    )

    async def body(r: Rig) -> None:
        await r.writer.seal(rec(1, A))
        await r.sealer.start()
        await until(lambda: len(port.writes_for(A)) >= 3, "A writes")
        assert all(w.oldest == stored for w in port.writes_for(A))

    run_rig(tmp_path, body, port=port, start=False)


def test_spool_unwritable_writes_failure_on_every_row_and_ok_restores_seen(
    tmp_path: Path,
) -> None:
    port = FakePort()

    async def body(r: Rig) -> None:
        r.sealer.report_spool_health(SPOOL_UNWRITABLE)
        await r.writer.seal(rec(1, A))
        await until(lambda: len(port.order) == 1, "sealed")
        assert port.append_calls[-1].spool_failure is True

        def all_failed() -> bool:
            return all(
                port.writes_for(c) and port.writes_for(c)[-1].code == "LEDGER_SPOOL_UNWRITABLE"
                for c in ("system", A, B)
            )

        await until(all_failed, "FAILURE rows")
        r.sealer.report_spool_health(SPOOL_OK)
        mark = len(port.writes)
        await until(
            lambda: all(
                any(w.chain_id == c and w.event == "SEEN" for w in port.writes[mark:])
                for c in ("system", A, B)
            ),
            "SEEN again",
        )

    run_rig(tmp_path, body, port=port, chains=[B])


def test_a_backlog_pass_longer_than_the_interval_writes_seen_between_appends(
    tmp_path: Path,
) -> None:
    port = FakePort()
    n = [0]

    async def gate() -> None:
        n[0] += 1
        await asyncio.sleep(0.015)

    port.append_gate = gate

    async def body(r: Rig) -> None:
        for i in range(12):
            await r.writer.seal(rec(i))
        await r.sealer.start()
        await until(lambda: len(port.order) == 12, "backlog sealed", 8)
        events = [w.event for w in port.writes]
        first = events.index("SUCCESS")
        last = len(events) - 1 - events[::-1].index("SUCCESS")
        assert any(e == "SEEN" for e in events[first:last])
        assert n[0] == 12

    run_rig(tmp_path, body, port=port, start=False)


def test_a_closed_file_is_deleted_only_once_sealed_then_the_directory_fsynced(
    tmp_path: Path,
) -> None:
    port = FakePort()

    async def body(r: Rig) -> None:
        await r.writer.seal(rec(1))
        await until(lambda: len(port.order) == 1, "sealed")
        # The owner is alive: its only file is the active one and is never deleted.
        await asyncio.sleep(0.1)
        assert any(n.endswith(".jsonl") for n in os.listdir(r.dir))
        await r.writer.close()  # the owner is gone: its last file is closed

        def unlink_then_sync() -> bool:
            calls = r.fs.calls
            u = next((i for i, c in enumerate(calls) if c.startswith("unlink worker-paper.")), -1)
            return u >= 0 and "fsyncdir" in calls[u + 1 :]

        await until(unlink_then_sync, "unlink, then the directory fsync")
        assert not any(n.endswith(".jsonl") for n in os.listdir(r.dir))
        assert len(port.order) == 1
        await until(lambda: any(e["type"] == "sealer.file_deleted" for e in r.events), "event")

    run_rig(tmp_path, body, port=port)


def test_a_file_whose_lines_are_not_all_confirmed_is_kept(tmp_path: Path) -> None:
    port = FakePort()

    async def body(r: Rig) -> None:
        await r.writer.seal(rec(1))
        await until(lambda: len(port.order) == 1, "sealed")
        port.sealed.clear()  # countSealed now says 0 of 1
        await r.writer.close()
        before = port.count_calls
        await until(lambda: port.count_calls >= before + 2, "two deletion checks")
        assert any(n.endswith(".jsonl") for n in os.listdir(r.dir))

    run_rig(tmp_path, body, port=port)


def test_stop_waits_for_the_append_in_flight_and_writes_nothing_after(tmp_path: Path) -> None:
    port = FakePort()
    release = asyncio.Event()

    async def gate() -> None:
        await release.wait()

    port.append_gate = gate

    async def body(r: Rig) -> None:
        await r.writer.seal(rec(1))
        await r.writer.seal(rec(2))
        await until(lambda: len(port.append_calls) == 1, "append in flight")
        stopped = asyncio.create_task(r.sealer.stop())
        await asyncio.sleep(0.03)
        assert r.sealer.state == "STOPPING"
        release.set()
        await stopped
        after = len(port.writes)
        await asyncio.sleep(0.08)
        assert len(port.writes) == after
        assert len(port.order) == 1
        assert r.sealer.state == "STOPPED"
        assert not any(n.startswith("lock.sealer.") for n in os.listdir(r.dir))

    run_rig(tmp_path, body, port=port)


def test_a_torn_tail_of_a_dead_owners_file_is_cut_and_reported(tmp_path: Path) -> None:
    port = FakePort()

    async def body(r: Rig) -> None:
        await r.writer.seal(rec(1))
        await until(lambda: len(port.order) == 1, "sealed")
        await r.sealer.stop()
        await r.writer.close()
        files = sorted(n for n in os.listdir(r.dir) if n.endswith(".jsonl"))
        with open(r.dir / files[-1], "ab") as f:
            f.write(b'{"binding":"pa')
        events: list[SealerEvent] = []
        # A new owner (this process again) and a new sealer: the old file is closed now.
        w2 = await open_spool(
            SpoolOptions(
                spool_root=str(tmp_path),
                binding="paper",
                database="granivan_paper",
                process_name="worker-paper",
                registry=LEDGER_RECORD_TYPES,
            )
        )
        s2 = create_sealer(options(tmp_path, w2.owner, port, events))
        await s2.start()
        try:
            await until(lambda: any(e["type"] == "spool.torn_tail_cut" for e in events), "cut")
            cut = next(e for e in events if e["type"] == "spool.torn_tail_cut")
            assert cut["bytes"] == len(b'{"binding":"pa')
        finally:
            await s2.stop()
            await w2.close()

    run_rig(tmp_path, body, port=port)


def test_each_required_option_is_named(tmp_path: Path) -> None:
    owner = SpoolOwner(os.getpid(), "1")
    events: list[SealerEvent] = []
    good = options(tmp_path, owner, FakePort(), events)
    cases: dict[str, dict[str, object]] = {
        "spool_root": {"spool_root": None},
        "binding": {"binding": None},
        "database": {"database": None},
        "process_name": {"process_name": None},
        "owner": {"owner": None},
        "owner.pid": {"owner": SpoolOwner(0, "1")},
        "owner.start_token": {"owner": SpoolOwner(1, "")},
        "db": {"db": None},
        "lock_timeout_ms": {"lock_timeout_ms": None},
        "pass_interval_ms": {"pass_interval_ms": 9},
        "chains": {"chains": None},
        "registry": {"registry": None},
        "clock": {"clock": None},
        "events": {"events": None},
    }
    from dataclasses import replace

    for key, change in cases.items():
        with pytest.raises(LedgerError) as e:
            create_sealer(replace(good, **change))  # pyright: ignore[reportArgumentType]
        assert e.value.code == "LEDGER_CONFIG_INVALID", key
        assert (e.value.detail or "").startswith(key), (key, e.value.detail)
    with pytest.raises(LedgerError) as e2:
        create_sealer(replace(good, chains=["not-a-chain"]))
    assert e2.value.code == "LEDGER_CONFIG_INVALID"
