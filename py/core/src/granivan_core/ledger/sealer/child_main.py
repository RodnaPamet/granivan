"""The entry of a child sealer (Step 0d2, the twin of child-run.ts and child-main.ts), started by
start_sealer_child as ``python -I -m granivan_core.ledger.sealer.child_main``.

The options arrive as the first stdin line, never in argv or the environment; the password is
read from the file they name (OD-91). The owner is the parent: ``os.getppid()`` and the start
token from the options line. Exit codes: 0 stopped (SIGTERM or stdin EOF), 3 halted, 1 a
refused start. ``run_sealer_child(hooks)`` is apart from ``main`` so a crash-test child can run
it with a port hook.
"""

from __future__ import annotations

import asyncio
import os
import signal
import sys
from collections.abc import Mapping
from typing import cast

import asyncpg

from granivan_core.canonical_json import canonical_json_text, parse_json
from granivan_core.clock import SYSTEM_CLOCK
from granivan_core.ledger.codes import LedgerError
from granivan_core.ledger.config import binding_option
from granivan_core.ledger.db import connect_role
from granivan_core.ledger.record_types import LEDGER_RECORD_TYPES
from granivan_core.ledger.sealer.child import validate_sealer_child_options
from granivan_core.ledger.sealer.db_port import PortHooks, PostgresSealerDbPort
from granivan_core.ledger.sealer.sealer import Sealer, SealerEvent, SealerOptions, create_sealer
from granivan_core.ledger.spool.writer import SPOOL_OK, SPOOL_UNWRITABLE, SpoolOwner

EXIT_STOPPED = 0
EXIT_REFUSED = 1
EXIT_HALTED = 3


def _send(message: Mapping[str, object]) -> None:
    try:
        sys.stdout.buffer.write((canonical_json_text(message) + "\n").encode("utf-8"))
        sys.stdout.buffer.flush()
    except (OSError, ValueError):
        pass  # the parent is gone; stdin EOF ends the child


def _str(o: Mapping[str, object], key: str) -> str:
    v = o.get(key)
    if not isinstance(v, str):
        raise LedgerError("LEDGER_CONFIG_INVALID", f"{key} must be a string")
    return v


def _int(o: Mapping[str, object], key: str) -> int:
    v = o.get(key)
    if isinstance(v, bool) or not isinstance(v, int):
        raise LedgerError("LEDGER_CONFIG_INVALID", f"{key} must be an integer")
    return v


async def run_sealer_child(hooks: PortHooks | None = None) -> int:
    loop = asyncio.get_running_loop()
    stop_requested = asyncio.Event()
    halted = asyncio.Event()
    loop.add_signal_handler(signal.SIGTERM, stop_requested.set)
    stdin = asyncio.StreamReader()
    await loop.connect_read_pipe(lambda: asyncio.StreamReaderProtocol(stdin), sys.stdin)

    first = await stdin.readline()
    if not first:
        return EXIT_STOPPED  # the parent went away before it sent the options
    port: PostgresSealerDbPort | None = None
    sealer: Sealer | None = None
    try:
        parsed = parse_json(first.decode("utf-8").rstrip("\n"))
        if not isinstance(parsed, dict):
            raise LedgerError("LEDGER_CONFIG_INVALID", "the options line is not an object")
        o = validate_sealer_child_options(cast("dict[str, object]", parsed))
        owner = o.get("owner")
        if not isinstance(owner, dict):
            raise LedgerError("LEDGER_CONFIG_INVALID", "owner must be an object")
        token = _str(cast("dict[str, object]", owner), "startToken")
        db = cast("dict[str, object]", o["db"])
        binding = binding_option(o["binding"])
        process_name = _str(o, "process_name")
        lock_timeout_ms = _int(o, "lock_timeout_ms")
        ssl = db.get("ssl") is True

        async def connect() -> asyncpg.Connection:
            return await connect_role(
                host=_str(db, "host"),
                port=_int(db, "port"),
                database=_str(db, "database"),
                role_base=_str(db, "role_base"),
                binding=binding,
                password_file=_str(db, "password_file"),
                ssl=ssl,
                connect_timeout_ms=_int(db, "connect_timeout_ms"),
                lock_wait_timeout_ms=_int(db, "lock_wait_timeout_ms"),
                transaction_timeout_ms=_int(db, "transaction_timeout_ms"),
            )

        port = PostgresSealerDbPort(connect, process_name, lock_timeout_ms, hooks)

        def events(event: SealerEvent) -> None:
            _send({"type": "event", "event": event})
            if event["type"] == "sealer.halted":
                _send({"type": "halted", "code": event["code"]})
                halted.set()

        chains = cast("list[str]", o["chains"])
        sealer = create_sealer(
            SealerOptions(
                spool_root=_str(o, "spool_root"),
                binding=binding,
                database=_str(o, "database"),
                process_name=process_name,
                owner=SpoolOwner(os.getppid(), token),
                db=port,
                lock_timeout_ms=lock_timeout_ms,
                pass_interval_ms=_int(o, "pass_interval_ms"),
                chains=chains,
                registry=LEDGER_RECORD_TYPES,
                clock=SYSTEM_CLOCK,
                events=events,
            )
        )
        await sealer.start()
    except Exception as err:
        code = err.code if isinstance(err, LedgerError) else type(err).__name__
        _send({"type": "start-failed", "code": code, "message": str(err)})
        if port is not None:
            await port.close()
        return EXIT_HALTED if sealer is not None and sealer.state == "HALTED" else EXIT_REFUSED
    _send({"type": "started"})
    running: Sealer = sealer
    open_port: PostgresSealerDbPort = port

    async def control() -> None:
        while True:
            raw = await stdin.readline()
            if not raw:
                stop_requested.set()  # the parent is gone
                return
            line = raw.rstrip(b"\n")
            if line == b"w":
                running.wake()
            elif line == b"h OK":
                running.report_spool_health(SPOOL_OK)
            elif line == b"h UNWRITABLE":
                running.report_spool_health(SPOOL_UNWRITABLE)

    reader = loop.create_task(control())
    stop_wait = loop.create_task(stop_requested.wait())
    halt_wait = loop.create_task(halted.wait())
    await asyncio.wait({stop_wait, halt_wait}, return_when=asyncio.FIRST_COMPLETED)
    code = EXIT_HALTED if halted.is_set() else EXIT_STOPPED
    for t in (reader, stop_wait, halt_wait):
        t.cancel()
    await running.stop()
    await open_port.close()
    return code


def main() -> None:
    sys.exit(asyncio.run(run_sealer_child()))


if __name__ == "__main__":
    main()
