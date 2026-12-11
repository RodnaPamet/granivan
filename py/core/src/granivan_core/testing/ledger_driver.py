"""The Python side of the cross-language ledger tests (Step 0d2, spec 2.5.2). Tests only.

Started by tests/helpers/python-child.ts through tests/py/guarded_main.py (network guard
first). It reads one JSON command per line on stdin and writes one JSON reply per line on
stdout. A password never arrives here: a ``connect`` command names the role's secret file
(OD-91).

The decoder is stdlib ``json`` with duplicate keys and NaN/Infinity refused, not core's
``parse_json``: a float such as ``1.5`` and an integer such as ``2**53 + 1`` reach
``prepare_record`` unchanged, so the refusal a test sees is the ledger's own. Every refusal
names its stage: ``transport`` (the command line itself), ``prepare`` (prepare_record) or
``db`` (the database).
"""

from __future__ import annotations

import asyncio
import json
import os
import sys
from collections.abc import Awaitable, Callable, Mapping, Sequence
from pathlib import Path
from typing import Any, NoReturn, cast

import asyncpg

from granivan_core.canonical_json import CanonicalJsonError, canonical_json_text
from granivan_core.ledger import (
    LEDGER_CODES,
    LEDGER_RECORD_TYPES,
    LICENCE_CLASSES,
    MAX_SPOOL_LINE_BYTES,
    RECORD_HASH_DOMAIN,
    ZERO_HASH,
    LedgerError,
    LedgerRecordInput,
    PreparedRecord,
    RecordHashFields,
    append_prepared,
    connect_role,
    prepare_record,
    record_hash,
)

Reply = dict[str, object]
TRANSPORT_INVALID = "DRIVER_TRANSPORT_INVALID"


class TransportError(Exception):
    pass


def _refuse_constant(name: str) -> NoReturn:
    raise TransportError(f"constant {name}")


def _no_duplicates(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for k, v in pairs:
        if k in out:
            raise TransportError(f"duplicate key {k}")
        out[k] = v
    return out


def decode_command(line: str) -> dict[str, object]:
    """A command line: a JSON object, with no duplicate key and no NaN or Infinity."""
    try:
        value: object = json.loads(
            line, object_pairs_hook=_no_duplicates, parse_constant=_refuse_constant
        )
    except (ValueError, TransportError) as err:
        raise TransportError(str(err)) from None
    if not isinstance(value, dict):
        raise TransportError("a command is a JSON object")
    return cast("dict[str, object]", value)


def record_of(raw: object) -> LedgerRecordInput:
    if not isinstance(raw, dict):
        raise TransportError("record is an object")
    r = cast("dict[str, object]", raw)
    refs = r.get("payload_refs", [])
    return LedgerRecordInput(
        chain_id=cast("str", r.get("chain_id")),
        type=cast("str", r.get("type")),
        schema_version=cast("int", r.get("schema_version")),
        payload=r.get("payload"),
        payload_refs=cast("Sequence[object]", refs),
    )


def refusal(stage: str, err: BaseException) -> Reply:
    if isinstance(err, (LedgerError, CanonicalJsonError)):
        return {"ok": False, "stage": stage, "code": err.code}
    return {"ok": False, "stage": stage, "code": type(err).__name__}


def prepared_reply(p: PreparedRecord) -> Reply:
    return {"ok": True, "payload_text": p.payload_text, "payload_refs_text": p.payload_refs_text}


REPO_ROOT = Path(__file__).resolve().parents[5]
GUARDED_MAIN = str(REPO_ROOT / "tests" / "py" / "guarded_main.py")


class Driver:
    def __init__(self) -> None:
        self.creds: dict[str, object] = {}
        self.writer: Any = None
        self.child: Any = None
        self.events: list[object] = []
        self.conns: list[asyncpg.Connection] = []
        self.loops: list[tuple[asyncpg.Connection, list[PreparedRecord]]] = []
        self.lock_timeout_ms = 10_000
        self.extra: dict[str, Callable[[Mapping[str, object]], Awaitable[Reply]]] = {}

    async def connect(self, c: Mapping[str, object]) -> Reply:
        self.creds = dict(c)
        n = cast("int", c.get("count", 1))
        for _ in range(n):
            self.conns.append(
                await connect_role(
                    host=cast("str", c["host"]),
                    port=cast("int", c["port"]),
                    database=cast("str", c["database"]),
                    role_base=cast("str", c["role_base"]),
                    binding=cast("Any", c["binding"]),
                    password_file=cast("str", c["password_file"]),
                    ssl=False,
                    connect_timeout_ms=5000,
                    lock_wait_timeout_ms=10_000,
                    transaction_timeout_ms=60_000,
                )
            )
        return {"ok": True, "connections": len(self.conns)}

    async def seal_one(self, conn: asyncpg.Connection, p: PreparedRecord, spool_id: str) -> Reply:
        async with conn.transaction():
            s = await append_prepared(conn, p, spool_id, self.lock_timeout_ms)
        return {
            "ok": True,
            "seq": str(s.seq),
            "record_hash": s.record_hash,
            "written_at": s.written_at.to_canonical(),
            "spool_id": s.spool_id,
            "replayed": s.replayed,
        }

    async def seal(self, c: Mapping[str, object]) -> Reply:
        import uuid

        try:
            p = prepare_record(record_of(c.get("record")), LEDGER_RECORD_TYPES)
        except (LedgerError, CanonicalJsonError) as err:
            return refusal("prepare", err)
        conn = self.conns[cast("int", c.get("conn", 0))]
        try:
            return await self.seal_one(conn, p, cast("str", c.get("spool_id", str(uuid.uuid4()))))
        except LedgerError as err:
            return refusal("db", err)

    async def prepare_concurrent(self, c: Mapping[str, object]) -> Reply:
        self.loops = []
        self.lock_timeout_ms = cast("int", c.get("lock_timeout_ms", 10_000))
        for loop in cast("list[dict[str, object]]", c["loops"]):
            records = [
                prepare_record(record_of(r), LEDGER_RECORD_TYPES)
                for r in cast("list[object]", loop["records"])
            ]
            self.loops.append((self.conns[cast("int", loop["conn"])], records))
        return {"ok": True, "ready": True}

    async def go(self, _c: Mapping[str, object]) -> Reply:
        import uuid

        async def run(conn: asyncpg.Connection, records: list[PreparedRecord]) -> list[Reply]:
            return [await self.seal_one(conn, p, str(uuid.uuid4())) for p in records]

        results = await asyncio.gather(*(run(conn, recs) for conn, recs in self.loops))
        return {"ok": True, "results": cast("object", results)}

    async def prepare(self, c: Mapping[str, object]) -> Reply:
        try:
            return prepared_reply(prepare_record(record_of(c.get("record")), LEDGER_RECORD_TYPES))
        except (LedgerError, CanonicalJsonError) as err:
            return refusal("prepare", err)

    async def hash(self, c: Mapping[str, object]) -> Reply:
        out: list[str] = []
        for raw in cast("list[dict[str, object]]", c["rows"]):
            out.append(
                record_hash(
                    RecordHashFields(
                        chain_id=cast("str", raw["chain_id"]),
                        seq=int(cast("str", raw["seq"])),
                        prev_hash=cast("str", raw["prev_hash"]),
                        type=cast("str", raw["type"]),
                        schema_version=int(cast("str | int", raw["schema_version"])),
                        payload=cast("str", raw["payload"]),
                        payload_refs=cast("str", raw["payload_refs"]),
                        written_at=cast("str", raw["written_at"]),
                        spool_id=cast("str", raw["spool_id"]),
                    )
                )
            )
        return {"ok": True, "hashes": cast("object", out)}

    async def decimal_note(self, _c: Mapping[str, object]) -> Reply:
        """The X2 note, built from 0b2's Dec: each value differs between float and decimal forms."""
        from granivan_core.decimals import Dec, RoundingMode

        parts = [
            Dec.parse("0.1").plus(Dec.parse("0.2")).to_string(),
            Dec.parse("2.675").round_to(2, mode=RoundingMode.HALF_UP).to_string(),
            Dec.parse("1.005").round_to(2, mode=RoundingMode.HALF_UP).to_string(),
            Dec.parse("0.00000001").to_string(),
        ]
        return {"ok": True, "note": " ".join(parts)}

    async def prepare_native(self, c: Mapping[str, object]) -> Reply:
        """prepare_record of a payload holding a Python float or decimal.Decimal (no JSON form)."""
        from granivan_core.decimals import Dec

        value: object = 0.3 if c.get("which") == "float" else Dec.parse("0.3").as_decimal()
        record = LedgerRecordInput(
            "system", "ledger-synthetic", 1, {"kind": "SYNTHETIC", "note": "x", "n": value}, []
        )
        try:
            return prepared_reply(prepare_record(record, LEDGER_RECORD_TYPES))
        except (LedgerError, CanonicalJsonError) as err:
            return refusal("prepare", err)

    async def blob(self, c: Mapping[str, object]) -> Reply:
        """blob_put / blob_get / blob_has on connection ``conn``; bytes travel as hex."""
        from granivan_core.ledger.vendor_blob import BlobPresent, VendorBlobStore

        store = VendorBlobStore(self.conns[cast("int", c.get("conn", 0))])
        licence = cast("str", c["licence"])
        try:
            if c["cmd"] == "blob_put":
                return {
                    "ok": True,
                    "sha256": await store.put(licence, bytes.fromhex(cast("str", c["hex"]))),
                }
            sha = cast("str", c["sha256"])
            if c["cmd"] == "blob_has":
                return {"ok": True, "has": await store.has(licence, sha)}
            read = await store.get(licence, sha)
            if isinstance(read, BlobPresent):
                return {"ok": True, "status": "PRESENT", "hex": read.data.hex()}
            return {"ok": True, "status": read.status}
        except LedgerError as err:
            return refusal("db", err)

    async def _connect_again(self) -> asyncpg.Connection:
        c = self.creds
        return await connect_role(
            host=cast("str", c["host"]),
            port=cast("int", c["port"]),
            database=cast("str", c["database"]),
            role_base=cast("str", c["role_base"]),
            binding=cast("Any", c["binding"]),
            password_file=cast("str", c["password_file"]),
            ssl=False,
            connect_timeout_ms=5000,
            lock_wait_timeout_ms=10_000,
            transaction_timeout_ms=60_000,
        )

    async def spool_open(self, c: Mapping[str, object]) -> Reply:
        """This process becomes the owner of <spool_root>/<binding>/<process_name>."""
        from granivan_core.ledger.spool.writer import SpoolOptions, open_spool

        def wake() -> None:
            if self.child is not None:
                self.child.wake()

        def health(h: object) -> None:
            if self.child is not None:
                self.child.report_spool_health(h)

        try:
            self.writer = await open_spool(
                SpoolOptions(
                    spool_root=cast("str", c["spool_root"]),
                    binding=cast("Any", c["binding"]),
                    database=cast("str", c["database"]),
                    process_name=cast("str", c["process_name"]),
                    registry=LEDGER_RECORD_TYPES,
                    on_accepted=wake,
                    on_spool_health=health,
                )
            )
        except LedgerError as err:
            return refusal("spool", err)
        return {"ok": True, "pid": os.getpid()}

    async def spool_seal(self, c: Mapping[str, object]) -> Reply:
        """Seals each record through the spool; replies once every line is fsynced (acked)."""
        ids: list[str] = []
        try:
            for raw in cast("list[object]", c["records"]):
                ids.append((await self.writer.seal(record_of(raw))).spool_id)
        except (LedgerError, CanonicalJsonError) as err:
            return {**refusal("prepare", err), "acked": cast("object", ids)}
        return {"ok": True, "spool_ids": cast("object", ids)}

    async def spool_close(self, _c: Mapping[str, object]) -> Reply:
        await self.writer.close()
        return {"ok": True}

    async def sealer_start(self, c: Mapping[str, object]) -> Reply:
        """A child sealer for this process's spool, through the guarded entry (tests only)."""
        from granivan_core.ledger.sealer.child import (
            CHILD_MODULE,
            SealerChildDb,
            SealerChildOptions,
            start_sealer_child,
        )

        cr = self.creds
        options = SealerChildOptions(
            spool_root=cast("str", c["spool_root"]),
            binding=cast("Any", c["binding"]),
            database=cast("str", c["database"]),
            process_name=cast("str", c["process_name"]),
            lock_timeout_ms=cast("int", c.get("lock_timeout_ms", 2000)),
            pass_interval_ms=cast("int", c.get("pass_interval_ms", 50)),
            chains=cast("list[str]", c.get("chains", [])),
            db=SealerChildDb(
                host=cast("str", cr["host"]),
                port=cast("int", cr["port"]),
                database=cast("str", cr["database"]),
                role_base=cast("str", cr["role_base"]),
                password_file=cast("str", cr["password_file"]),
                ssl=False,
                connect_timeout_ms=5000,
                lock_wait_timeout_ms=2000,
                transaction_timeout_ms=7000,
            ),
        )
        self.events = []
        argv = [sys.executable, "-I", GUARDED_MAIN, CHILD_MODULE]
        try:
            self.child = await start_sealer_child(options, self.events.append, python_argv=argv)
        except LedgerError as err:
            return refusal("sealer", err)
        return {"ok": True, "pid": self.child.pid}

    async def sealer_events(self, _c: Mapping[str, object]) -> Reply:
        return {"ok": True, "events": cast("object", list(self.events))}

    async def sealer_stop(self, _c: Mapping[str, object]) -> Reply:
        e = await self.child.stop()
        return {"ok": True, "code": e.code, "signal": e.signal, "halt_code": e.halt_code}

    async def encode_line(self, c: Mapping[str, object]) -> Reply:
        """One spool line of the given context, for a test that plants it in a spool file."""
        import uuid

        from granivan_core.ledger.spool.line import SpoolContext, encode_spool_line

        p = prepare_record(record_of(c.get("record")), LEDGER_RECORD_TYPES)
        ctx = SpoolContext(
            process=cast("str", c["process"]),
            binding=cast("Any", c["binding"]),
            database=cast("str", c["database"]),
        )
        data, _ = encode_spool_line(p, str(uuid.uuid4()), ctx)
        return {"ok": True, "line": data.decode("utf-8")}

    async def read_writable(self, c: Mapping[str, object]) -> Reply:
        from granivan_core.ledger.status import LedgerWritableReader

        reader = LedgerWritableReader(
            connect=self._connect_again,
            process_name=cast("str", c["process_name"]),
            sealer_seen_limit_ms=cast("int", c["seen_ms"]),
            oldest_unsealed_limit_ms=cast("int", c["unsealed_ms"]),
        )
        r = await reader.read(cast("str", c["chain"]))
        return {"ok": True, "verdict": r.verdict, "reason": r.reason}

    async def constants(self, _c: Mapping[str, object]) -> Reply:
        from granivan_core.generated.ledger_record_types import LEDGER_RECORD_TYPE_TABLE

        return {
            "ok": True,
            "MAX_SPOOL_LINE_BYTES": MAX_SPOOL_LINE_BYTES,
            "ZERO_HASH": ZERO_HASH,
            "RECORD_HASH_DOMAIN": RECORD_HASH_DOMAIN,
            "LICENCE_CLASSES": list(LICENCE_CLASSES),
            "RECORD_TYPES": [[t, v] for t, v, _ in LEDGER_RECORD_TYPE_TABLE],
            "CODES": sorted(LEDGER_CODES),
            **await self.more_constants(),
        }

    async def more_constants(self) -> Reply:
        """Constants of the modules beside the foundation (the verifier, the spool, the blobs)."""
        out: Reply = {}
        from granivan_core.ledger import vendor_blob, verify
        from granivan_core.ledger.spool import line as spool_line
        from granivan_core.ledger.spool import writer as spool_writer

        out["PAGE_SIZE"] = verify.PAGE_SIZE
        out["VENDOR_BLOB_MAX_BYTES"] = vendor_blob.VENDOR_BLOB_MAX_BYTES
        out["ROTATE_AT_BYTES"] = spool_writer.ROTATE_AT_BYTES
        out["ROTATE_AT_LINES"] = spool_writer.ROTATE_AT_LINES
        out["SPOOL_LINE_DOMAIN"] = spool_line.SPOOL_LINE_FORMAT
        return out

    async def dispatch(self, c: Mapping[str, object]) -> Reply:
        cmd = c.get("cmd")
        handlers: dict[str, Callable[[Mapping[str, object]], Awaitable[Reply]]] = {
            "connect": self.connect,
            "seal": self.seal,
            "prepare_concurrent": self.prepare_concurrent,
            "go": self.go,
            "prepare": self.prepare,
            "hash": self.hash,
            "constants": self.constants,
            "decimal_note": self.decimal_note,
            "prepare_native": self.prepare_native,
            "blob_put": self.blob,
            "blob_get": self.blob,
            "blob_has": self.blob,
            "spool_open": self.spool_open,
            "spool_seal": self.spool_seal,
            "spool_close": self.spool_close,
            "sealer_start": self.sealer_start,
            "sealer_events": self.sealer_events,
            "sealer_stop": self.sealer_stop,
            "encode_line": self.encode_line,
            "read_writable": self.read_writable,
            **self.extra,
        }
        if not isinstance(cmd, str) or cmd not in handlers:
            return {"ok": False, "stage": "transport", "code": TRANSPORT_INVALID}
        return await handlers[cmd](c)

    async def close(self) -> None:
        for conn in self.conns:
            await conn.close()


def write(reply: Reply) -> None:
    sys.stdout.write(canonical_json_text(reply) + "\n")
    sys.stdout.flush()


def main() -> None:
    driver = Driver()
    with asyncio.Runner() as runner:
        try:
            for line in sys.stdin:
                try:
                    command = decode_command(line)
                except TransportError:
                    write({"ok": False, "stage": "transport", "code": TRANSPORT_INVALID})
                    continue
                if command.get("cmd") == "exit":
                    write({"ok": True})
                    break
                try:
                    write(runner.run(driver.dispatch(command)))
                except (LedgerError, CanonicalJsonError) as err:
                    write(refusal("db", err))
        finally:
            if driver.child is not None:
                runner.run(driver.child.stop())
            if driver.writer is not None:
                runner.run(driver.writer.close())
            runner.run(driver.close())


if __name__ == "__main__":
    main()
