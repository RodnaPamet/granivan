# Step 0d2 design spec: Python ledger client and the cross-language chain

Status: draft for the implementer, written 2026-12-09. It replaces the draft of 20:32
(kept at `prep2/history-0d2/0d2-spec.2032.md`). It is aligned with the final 0c spec
(`prep2/0c-spec.md`, 21:04) and the final 0d spec (`prep2/0d-spec.md`, 21:11).

Base: granivan `main` at `306a098`, read from `/home/user/granivan-main-ro`. Steps 0a2,
0b2, 0c and 0d are not merged. Where this spec relies on one of them, it says "depends on
0X as merged". The implementer re-reads each such point before writing code. If a point
differs, the step prompt says stop and report.

Short references used below:

| Short form | Full reference |
|---|---|
| `phase-00:N` | `docs/roadmap/phases/phase-00-foundation.md` line N, at `306a098` |
| `plan:N` | `docs/plans/phase-0-plan.md` line N, at `306a098` |
| `arch:N` | `docs/roadmap/02-architecture.md` line N, at `306a098` |
| `0c:N` | `prep2/0c-spec.md` line N (this workflow, final draft) |
| `0d:N` | `prep2/0d-spec.md` line N (this workflow, final draft) |
| `0b2:N` | `prep/0b2-spec.md` line N (the other workflow's pack, read only) |
| `P1` … `P8` | probes run today, listed in 1.3 |

Every fact carries its source, the date read (2026-12-09 unless stated) and a confidence.

---

## 1. Read-as-built checks

### 1.1 What the prompt tells the implementer to check (`phase-00:1426-1434`)

| # | Check | Answer at `306a098` | Evidence | Confidence |
|---|---|---|---|---|
| C1 | `arch` §4.13, §11 (G1, G3, G25, G43), §13.6 and OD-86 exist as the prompt assumes | Yes. §4.13 at `arch:517-537`; G1 `arch:1248`, G3 `arch:1258`, G25 `arch:1345`, G43 `arch:1424`; §13.6 at `arch:1529` (`packages/ledger`: "tamper tests; kill mid-append; the verify CLI on a fixed chain"); OD-86 row at `docs/roadmap/00-decisions.md:238`, full text in `docs/decisions/OD-86.md` ("the Python twin reads the same row") | `sed -n` on each file | high |
| C2 | `ledger_append` is a SQL function taking the fields of Step 0d and computing `record_hash` inside the database | Not at `306a098`: `packages/ledger/src/index.ts:1` is a placeholder ("No product code yet"); no migration exists. **Depends on 0d as merged.** 0d designs `public.ledger_append(p_chain_id text, p_type text, p_schema_version integer, p_payload text, p_payload_refs text, p_spool_id text, p_lock_timeout_ms integer) RETURNS TABLE (seq bigint, record_hash text, written_at text, replayed boolean)`, SECURITY DEFINER, computing the hash in SQL (`0d:200-221`, `0d:298-383`). Check at implementation: `\df+ public.ledger_append` and its body. | `git -C /home/user/granivan-main-ro ls-files packages/ledger` (three files) | high (absence); medium (0d design) |
| C3 | The spool line format carries a line hash | Not at `306a098`. **Depends on 0d as merged.** 0d's line has `line_hash = contentId('granivan.ledger-spool-line/1', <object without line_hash>)` (`0d:562-598`). `py/core/src/granivan_core/content_id.py` already admits that domain (its regex), and refuses only `RESERVED_LEDGER_RECORD_KIND` (`content_id.py:24,40-43`). | read | high (core); medium (0d) |
| C4 | `readLedgerWritable` returns `WRITABLE`, `UNWRITABLE` or `UNKNOWN` | Not at `306a098`. **Depends on 0d as merged.** 0d: `type LedgerWritable = 'WRITABLE' \| 'UNWRITABLE' \| 'UNKNOWN'`, read through `public.ledger_writable(chain, process, seen_ms, unsealed_ms)` (`0d:930-969`). | read | medium |
| C5 | Item 6's stop rule: the hash is computed by a separate pure SQL function of the record fields | Not at `306a098`. **Depends on 0d as merged.** 0d designs `public.ledger_record_hash(…)`, `public.ledger_hash_field(text)` and `public.ledger_instant_text(timestamptz)` as pure functions with EXECUTE to the five roles (`0d:254`), and `ledger_append` calls `ledger_record_hash`. If the merged 0d inlines the hash instead, stop and report (prompt item 6). | read | medium |
| C6 | `canonical_json` exists in `py/core` and refuses float | Yes. `py/core/src/granivan_core/canonical_json.py`: `CanonicalJsonError` at :37, float refused at :108-109, lone surrogate at :61, `parse_json` at :316, `MAX_CANONICAL_INTEGER` at :24. | read | high |
| C7 | The schema pipeline of Step 0b generates pydantic models | Yes, for one schema. `packages/core/scripts/schema-pipeline.ts` (`generate` :67, `check` :122, `compareDirs` :103) runs `datamodel-codegen` through `uv run --frozen --no-sync`. `packages/core/schemas/index.ts` lists only `pipeline-sample`. The licence enum and `ledger-synthetic` arrive with 0d (`0d:57`, `0d:971-984`). | read | high |
| C8 | `deploy/licence-allowlist.yaml` (Step 0a2) exists | No at `306a098`. **Depends on 0a2 as merged.** The 0a2 build in progress (not merged, read only on 2026-12-09) lists `MIT`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `ISC`, `0BSD`, `PSF-2.0` as `use: any` and `MPL-2.0` as `dependency-only`. The list matches `0b2:88`. | `cat /home/user/granivan-0a2/deploy/licence-allowlist.yaml` (read only) | medium |
| C9 | Step 0f's Python egress scanner exists | No. `py/core/src/granivan_core/egress_scan.py` is not in the tree (`git ls-files py/core`). It is planned at `plan:517`. See 2.9. | read | high |
| C10 | Step 0b2's `decimal.Decimal` with a fixed context, and the Python `Instant` | No at `306a098`. **Depends on 0b2 as merged.** 0b2 designs `granivan_core.decimals.Dec` (the only importer of `decimal`, `0b2:103,116`), and `Instant(epoch_micros: int)` with snake_case methods (`0b2:211`). Python `canonical_json` refuses `Decimal` (`0b2:1283`). | read | medium |
| C11 | The shared harness (real Postgres, roles) | No at `306a098`: `tests/py/` has only `netguard.py` and `test_network_guard.py`. **Depends on 0c as merged** (`0c:961-1028`). | `git ls-files tests/py` | high |
| C12 | The prompt's path `py/core/granivan_core/ledger` | As built the package uses a src layout: `py/core/src/granivan_core/`. Plan §5.6 adapts the path (`plan:423-451`). This spec uses `py/core/src/granivan_core/ledger/`. | `py/core/pyproject.toml`; `git ls-files py/core` | high |

### 1.2 Other facts as built that shape the design

| Fact | Evidence | Confidence | Effect |
|---|---|---|---|
| `granivan-core` requires `==3.12.*` and has one runtime dependency, `pydantic==2.14.4`. | `py/core/pyproject.toml` | high | asyncpg comes from 0c (2.10). |
| The root dev group pins `datamodel-code-generator==0.110.0`, `hypothesis==6.170.35`, `pip-audit==2.10.1`, `pytest==9.2.0`, `ruff==0.17.6`. | `pyproject.toml:7-14` | high | 0c adds `asyncpg-stubs==0.32.0` (`0c:83`). |
| pyright runs in strict mode over `py`, `tests/py` and `conftest.py`. | `pyproject.toml:37-43` | high | All new Python is strict-typed; asyncpg needs its stubs. |
| pytest uses `testpaths = ["py", "tests/py"]`, `pythonpath = ["tests/py"]` and importlib mode. | `pyproject.toml:46-49` | high | Tests go under `py/core/tests/ledger/` and are discovered there. |
| The root `conftest.py` imports `netguard` and calls `install()`. | `conftest.py:16-19` | high | In-process pytest code is guarded. Child processes are not (G49, `arch:1448`). See 2.5.2. |
| The CI test population counts `test_*.py` under `py/` or `tests/py/`. | `scripts/ci/lib/population.ts:7` | high | New Python tests are counted with no change. |
| The quarantine money path lists `services/executor`, `services/validator`, `packages/ledger`, `py/broker_*` and not the Python ledger. | `tests/guards/lib/quarantine.ts:4`; G51 at `arch:1456-1459` | high | Owner decision O1 (8.1). |
| The generated pydantic models set `ConfigDict(strict=True, frozen=True, extra="forbid")` through `GeneratedModel`. A Zod `.optional()` field is emitted as `x: T \| None = None`. | `py/core/src/granivan_core/schema_base.py`; `generated/pipeline_sample.py` | high | 2.12 (the no-optional rule). |
| `test-ts` already installs Python (`python: 'true'`). Every job has `timeout-minutes: 10`, except `required-checks`, which has 5. | `.github/workflows/ci.yml:66,71` and the `timeout-minutes` lines | high | No new job (section 6). |
| The setup action installs uv from hashed requirements, then runs `uv sync --all-packages --frozen`. | `.github/actions/setup/action.yml:34-42` | high | `uv run --frozen --no-sync` works in both test jobs. |
| `typing-extensions 4.16.0` is already in `uv.lock`. | `uv.lock:800-801` | high | asyncpg-stubs adds no new transitive package. |

### 1.3 Facts read today (2026-12-09)

| Id | Fact | Source | Confidence |
|---|---|---|---|
| P1 | asyncpg 0.32.0 is the latest release (uploaded 2026-10-06). It has `license_expression` `Apache-2.0` and `requires_python >=3.9.0`. cp312 wheel sha256: manylinux_2_28 x86_64 `54851411bee2aa51a30d0911524201fbb05f82cc0f7c248b140203db637c723d`; manylinux aarch64 `14ff79ca2574182ce258159c48978a086f9026fc121d935017b5d10c64fa3c72`; musllinux x86_64 `4dbe0982cb3ded878de0867dfaeae3116faf471d484ea28b3e3da942f01fb778`; musllinux aarch64 `8592f0ed9c315b2117dbdc707cf3292f09a89d5b07661016a84dd881326965cf`; macOS arm64 `7cb31f7a8472ddc6b6f5c9da1290e901d5c77c8441c7213bd13b13ef6fe6359c`; macOS x86_64 `643d8d6e955a355045dddfe827d74f4f0d1dc4a18e06963a08260af838fbf093`. sdist `45e64e56714d888330b884aad1dfb363d0bf43fb343e3d1a8968525f3bade478`. | `https://pypi.org/pypi/asyncpg/json`, saved under `prep2/dl/0d2b/`, parsed by `prep2/scripts-0d2/pypi_now.py` with `python3 -I` | high |
| P2 | asyncpg-stubs 0.32.0 is `BSD-3-Clause`, with `requires_python <4.0,>=3.9`. It requires `asyncpg<0.33,>=0.32` and `typing-extensions<5.0.0,>=4.16.0`. Wheel `a7fb5e07caeb5c4e8c53306525190cc48b64a09fba19d4b7db0d95baa19691ea`, sdist `0c6644e41e2756b49ba0ce95eba289450e3a3a6ee54cc4faf20d218705734630`. | `https://pypi.org/pypi/asyncpg-stubs/json`, same script | high |
| P3 | psycopg 3.3.10 (uploaded 2026-12-08) is `LGPL-3.0-only`, which is outside the allowlist (C8). | `https://pypi.org/pypi/psycopg/json` | high |
| P4 | 0d's exact SQL `ledger_hash_field`, `ledger_record_hash` and `ledger_instant_text` (loaded into PG 16.15) and a stdlib Python twin give identical hashes for four cases: genesis on `system`; `seq` 9223372036854775807 with `schema_version` 2147483647, the `\u0000` escape, `é`, `中`, `😀` and an IBKR ref; a 70,008-byte payload; the escapes `"\\\b\f\n\r\t\u001f`, raw U+007F and U+2028, and `/`. Hashes start `2e3916c8`, `7f0d2bd2`, `f5713d67`, `2de00f9a`. `ledger_instant_text` under `TimeZone` America/New_York and `lc_time` C gives `2028-02-29T00:00:00.999999Z`. | `prep2/probe-0d2b/hash0d.sql`, `prep2/scripts-0d2/probe_0d_hash.py`, cluster `prep2/pgprobe-0d2b/` (port 55464, stopped after) | high (PG 16.15; 18.7 not run, no Docker daemon) |
| P5 | With asyncpg 0.32.0 on PG 16.15: `is_in_transaction()` is false outside a transaction and true inside one. The default transaction isolation is read committed. Binding a Python `str` to `$1::timestamptz` fails with `DataError`; `$1::text::timestamptz` works. `ANY($1::text[])` takes a Python list. The epoch-micros text query returns `'1796846400000001'`. `e.message` holds the `RAISE` text alone (the code), and `e.detail` holds the DETAIL. Exception classes: 22023 → `InvalidParameterValueError`, 25001 → `ActiveSQLTransactionError`, 42501 → `InsufficientPrivilegeError`, 23505 → `UniqueViolationError`, 22008 → `DatetimeFieldOverflowError`. A `timeout=` raises `TimeoutError`. A query on a closed connection raises `InterfaceError` with no `sqlstate`. | `prep2/scripts-0d2/probe_asyncpg_0d.py`, `probe_asyncpg_msg.py` | high |
| P6 | pydantic 2.14.4, strict model: `tag: str \| None = None` accepts an explicit `null`. A nullable required field refuses absence. A float or int for a `str` field is refused (`string_type`). `strict` stays on after a child `model_config` override. | `prep2/scripts-0d2/probe_pydantic_null.py`, venv `prep2/dl/venv-0d2b` (Python 3.13; 3.12 not available here) | high |
| P7 | Zod 4.6.7: `z.string().optional()` refuses `null` (`invalid_type`). `.nullable()` refuses absence. In JSON Schema an optional field is left out of `required`, while a nullable field is in `required` with `type ["string","null"]`. **This makes Python and TS disagree on `{"tag": null}`.** | `node` over `/home/user/granivan/node_modules/zod` (read only) | high |
| P8 | Earlier probes today: netguard refuses asyncpg dials to `192.0.2.1` and `db.example.invalid`. asyncpg reads `PGSSLMODE`, `PGDATABASE` and `PGPASSWORD` for missing arguments. 1,000 interleaved appends from Node and asyncpg were gap-free. Two prototype verifiers agreed on tampered chains. The text-alias `ORDER BY` trap gives a false `LEDGER_SEQ_GAP` at seq 10. A 100,000-record verify takes about 0.65 s in each language. `canonical_json` over 100,000 payloads takes 2.02 s. | `prep2/scripts-0d2/` (20:16-20:27 runs) | high (PG 16.15) |

What could not run here: PostgreSQL 18.7 (no Docker daemon), Python 3.12 (3.13.18 only), and
macOS. The PR's CI runs all three that matter (18.7, 3.12, Linux).

---

## 2. Design

### 2.0 Layout (paths per §10, `arch:1201-1239`; py/core row `arch:1219`)

```
py/core/src/granivan_core/ledger/
  __init__.py            public API (re-exports only)
  __main__.py            `python -m granivan_core.ledger verify …`
  codes.py               LedgerCode, LedgerError, LedgerDbError, the code constants
  config.py              option validation (LEDGER_CONFIG_INVALID)
  record_hash.py         RECORD_HASH_DOMAIN, ZERO_HASH, RecordHashFields, record_hash_preimage, record_hash
  record_types.py        RecordTypeDefinition, RecordTypeRegistry, LEDGER_RECORD_TYPES (from generated)
  licence.py             LICENCE_CLASSES, LicenceClass (from generated)
  record.py              PayloadRef, LedgerRecordInput, PreparedRecord, prepare_record
  db.py                  connect_role, ledger_error_of, classify_db_error
  append.py              seal_in_transaction (the Python caller of ledger_append outside the sealer)
  status.py              LedgerWritableReader, is_ledger_writable, status writes
  vendor_blob.py         VendorBlobStore, BLOB_ABSENT, BlobRead
  verify.py              PAGE_SIZE, StoredRecordRow, ChainPageSource, verify_chain, PostgresChainSource
  spool/
    line.py              SPOOL_LINE_FORMAT, MAX_SPOOL_LINE_BYTES, encode_spool_line, decode_spool_line
    fs.py                SpoolFs protocol, OsSpoolFs
    process_info.py      ProcessInfo protocol, LinuxProcessInfo, MacProcessInfo
    lock.py              acquire_lock, release_lock
    reader.py            SpoolReader (torn tail, corrupt, ownership, binding)
    writer.py            open_spool, SpoolWriter, SealAccepted
  sealer/
    sealer.py            create_sealer, Sealer, SealerOptions, SealerState, SealerEvent
    db_port.py           SealerDbPort protocol, PostgresSealerDbPort
    child.py             start_sealer_child, SealerChildHandle, SealerChildExit
    child_main.py        the child entry: `python -I -m granivan_core.ledger.sealer.child_main`
py/core/src/granivan_core/generated/
  licence_class.py       (0d) RootModel[Literal[...]]
  ledger_synthetic.py    (0d) the synthetic record type
  ledger_record_types.py (0d2, new pipeline output) the (type, version, model) table
py/core/src/granivan_core/testing/
  postgres.py            (0c) + open_role_connection (async, 2.10)
  ledger_driver.py       test driver child: seal / prepare / verify commands over stdin (2.5.2)
  ledger_crash_child.py  writer and sealer with crash points, for the crash tests (3.3)
py/core/tests/ledger/    unit tests (no database) and db/ (Postgres through 0c's fixtures)
packages/core/schemas/ledger-record-types.ts   the one table of record types (2.1.4)
packages/ledger/tests/cross-language/          Jest tests that run both languages
packages/ledger/tests/tamper/verifiers-agree.test.ts
tests/helpers/python-child.ts                  the one way a TS test starts Python (2.5.2)
tests/py/guarded_main.py                       netguard first, then runpy of the named module
scripts/evals/derive_ledger_chain_v1.py        stdlib-only author of evals/ledger/chain-v1.jsonl
evals/ledger/chain-v1.jsonl                    the golden fixture (2.6)
```

All Python code is async on asyncpg (2.10). There is no sync facade in product code. Tests
use `asyncio.run(...)` inside plain pytest functions, as 0c does (no pytest-asyncio,
`0c:1018`).

### 2.1 Item 1: seal, the spool, record types

#### 2.1.1 Codes (`codes.py`)

```python
LedgerCode = Literal[
    "LEDGER_LOCK_TIMEOUT", "LEDGER_LICENCE_UNKNOWN", "LEDGER_PAYLOAD_NOT_CANONICAL",
    "LEDGER_PAYLOAD_INVALID", "LEDGER_PAYLOAD_REFS_INVALID", "LEDGER_PAYLOAD_SCHEMA_INVALID",
    "LEDGER_TYPE_UNKNOWN", "LEDGER_CHAIN_UNKNOWN", "LEDGER_CLOCK_REGRESSION",
    "LEDGER_ISOLATION_INVALID", "LEDGER_ARGUMENT_INVALID", "LEDGER_RECORD_TOO_LARGE",
    "LEDGER_SPOOL_UNWRITABLE", "LEDGER_SPOOL_CORRUPT", "LEDGER_SPOOL_BINDING_MISMATCH",
    "LEDGER_SPOOL_NOT_OWNED", "LEDGER_SPOOL_DIR_UNSAFE", "LEDGER_SPOOL_LOCKED",
    "LEDGER_STATUS_NOT_OWNER", "LEDGER_SEQ_GAP", "LEDGER_PREV_HASH_MISMATCH",
    "LEDGER_HASH_MISMATCH", "VENDOR_BLOB_IMMUTABLE", "LEDGER_PAYLOAD_SECRET",
    "LEDGER_CONFIG_INVALID", "LEDGER_DATABASE_NOT_UTF8", "LEDGER_VERIFY_ARGS_INVALID",
]
class LedgerError(Exception):
    code: LedgerCode; detail: str | None; spool_id: str | None   # str(e) == f"{code}: …"
class LedgerDbError(LedgerError):
    sqlstate: str | None       # code holds "DB_<SQLSTATE>" or "DB_CONNECTION" (see below)
```

- The set is 0d's set exactly (`0d:1222-1260`). **0d2 adds no new code.** The draft of
  20:32 proposed `LEDGER_TRANSACTION_REQUIRED`. It is dropped. A call to
  `seal_in_transaction` outside a transaction is `LEDGER_ARGUMENT_INVALID`, detail
  `NO_TRANSACTION`.
- `LedgerDbError` mirrors 0d's TS class. Its `code` field holds the string `DB_<SQLSTATE>`
  or `DB_CONNECTION`, the same strings 0d writes to `ledger_status.failure_code`. Its type
  is therefore `str`, not `LedgerCode` (mirror the TS type as merged).
- `CANONICAL_VALUE_REFUSED` is core's code (`canonical_json.py:37`). It passes through
  unchanged. It is not re-wrapped.
- A test compares the Python set with the TS set through the constants test (3.3, X8).

§6.3.1 (`arch:820`): 0d adds the rows. 0d2 adds `py/core` to the "Raised by" cell of each row
the Python client raises (every row of 0d's table except `LEDGER_DATABASE_NOT_UTF8`, which
only the migration raises). `LEDGER_PAYLOAD_SECRET` (`arch:897`) gets `py/core` when it is
wired (2.9).

#### 2.1.2 Record input and preparation (`record.py`)

```python
@dataclass(frozen=True, slots=True)
class PayloadRef:
    sha256: str                  # ^[0-9a-f]{64}$
    licence: LicenceClass

@dataclass(frozen=True, slots=True)
class LedgerRecordInput:
    chain_id: str
    type: str
    schema_version: int
    payload: object              # a JSON value as canonical_json accepts it
    payload_refs: Sequence[PayloadRef]

@dataclass(frozen=True, slots=True)
class PreparedRecord:
    chain_id: str; type: str; schema_version: int
    payload_text: str            # canonical JSON, exactly what ledger_append receives
    payload_refs_text: str       # canonical JSON array, sorted by (licence, sha256)

def prepare_record(record: LedgerRecordInput, registry: RecordTypeRegistry) -> PreparedRecord: ...
```

`prepare_record` checks in this order. The first failure raises.

1. `(type, schema_version)` is registered. Else `LEDGER_TYPE_UNKNOWN`.
2. `payload_text = canonical_json_text(payload)`. A float, a `decimal.Decimal`, a non-string
   key, NaN or an integer beyond `MAX_CANONICAL_INTEGER` raises core's
   `CANONICAL_VALUE_REFUSED` (`canonical_json.py:108-109`). G1: "no float reaches a payload".
3. `model.model_validate_json(payload_text)` with the registered generated model (strict,
   `extra="forbid"`). Else `LEDGER_PAYLOAD_SCHEMA_INVALID`. The detail carries error `loc`
   and `type` only, never `input` (pydantic's `errors(include_input=False)`).
4. `canonical_json_text(parse_json(model.model_dump_json(by_alias=True))) == payload_text`.
   Else `LEDGER_PAYLOAD_NOT_CANONICAL`. This catches a model that coerces, strips or adds
   a default. No `exclude_unset`: a default value would add a key and fail here, which is
   the wanted fail-closed result.
5. Refs: each is a `PayloadRef` with a licence in `LICENCE_CLASSES` (else
   `LEDGER_LICENCE_UNKNOWN`) and a sha256 matching `^[0-9a-f]{64}$` (else
   `LEDGER_ARGUMENT_INVALID`). They are sorted by `(licence, sha256)`. A duplicate is
   refused with `LEDGER_ARGUMENT_INVALID`. `payload_refs_text` is the canonical JSON array of
   `{"licence","sha256"}` objects.
6. Size: the encoded spool line (2.1.5) must be at most `MAX_SPOOL_LINE_BYTES` (1,048,576).
   Else `LEDGER_RECORD_TOO_LARGE`. This applies to `seal_in_transaction` too, so both paths
   accept the same records.
7. 0f's egress scan, when wired (2.9). Else `LEDGER_PAYLOAD_SECRET`.

**Order differs from 0d's TS draft.** 0d puts the schema before canonicalisation
(`0d:1129-1135`), so in TS a non-integer number gets `LEDGER_PAYLOAD_SCHEMA_INVALID` where
Python gets `CANONICAL_VALUE_REFUSED`. The prompt fixes Python's code ("a float in a Python
payload is refused with CANONICAL_VALUE_REFUSED", `phase-00:1495`). Technical default T1
(8.2): both languages canonicalise first. If 0d merges with the schema first, 0d2's PR
moves TS's step 2 ahead of its schema step. It is one reorder on a soak-frozen path, it
changes only which refusal code wins, and `prepare-agrees.test.ts` (3.3, X7) pins the
agreement.

Python decimals: a payload carries a decimal as a `DecimalString` made by 0b2's
`Dec.to_string()` or `Dec.to_fixed(n)` (`0b2:257-340`), never as a `Decimal` or float. Step 2
refuses both. Depends on 0b2 as merged.

#### 2.1.3 The two ways to seal

```python
@dataclass(frozen=True, slots=True)
class AppendOptions:
    lock_timeout_ms: int                       # required, 1..60000, no default (G12)

@dataclass(frozen=True, slots=True)
class SealedRecord:
    chain_id: str; seq: int; record_hash: str; written_at: Instant; spool_id: str; replayed: bool

async def seal_in_transaction(conn: asyncpg.Connection, record: LedgerRecordInput,
                              registry: RecordTypeRegistry, options: AppendOptions) -> SealedRecord: ...
```

- **`seal_in_transaction`** is the prompt's `seal(conn, …)`. It calls `ledger_append`
  inside the caller's transaction and writes no spool line, as TS's `sealInTransaction`
  does (`0d:1150-1170`). It first checks `conn.is_in_transaction()` (P5). If false, it
  raises `LEDGER_ARGUMENT_INVALID`, detail `NO_TRANSACTION`, before any statement. A
  `SELECT` outside a transaction would autocommit the record and break the caller's
  atomicity.
- The SQL casts every parameter, because asyncpg binds by the type it infers:

  ```sql
  SELECT a.seq::text AS seq_text, a.record_hash, a.written_at, a.replayed
  FROM public.ledger_append($1::text, $2::text, $3::integer, $4::text, $5::text, $6::text, $7::integer) a
  ```

  `spool_id` is `str(uuid.uuid4())`. `written_at` (text) is parsed with 0b2's
  `Instant.parse`. That parse is strict, so it doubles as a check that SQL's format equals
  0b2's. `seq` is `int(seq_text)`.
- **The spool path** is `SpoolWriter.seal(record) -> SealAccepted` (2.1.5). A sealer (2.1.7)
  later calls the same `ledger_append`.
- Error mapping (`db.py`, `ledger_error_of(exc)`), mirroring `0d:770-784`:
  - an `asyncpg.PostgresError` with `sqlstate == "55P03"` becomes `LEDGER_LOCK_TIMEOUT`;
  - an `asyncpg.PostgresError` whose `e.message` (not `str(e)`, which appends `DETAIL`, P5)
    is a known `LedgerCode` becomes that code, with `e.detail` kept as the detail;
  - any other `PostgresError` becomes `LedgerDbError("DB_<SQLSTATE>")`;
  - `asyncpg.InterfaceError`, `ConnectionError`, `OSError` and `TimeoutError` become
    `LedgerDbError("DB_CONNECTION", sqlstate=None)`.

  Any error aborts the caller's transaction (PostgreSQL semantics). The caller must treat it
  as its own write failing.

#### 2.1.4 Record types (`record_types.py`, generated registry)

The prompt says "Record types are the ones registered in TypeScript, read through the
pydantic models the pipeline of Step 0b generates". 0d registers types in
`packages/ledger` (`LEDGER_RECORD_TYPES`, `0d:1121`). The pipeline emits models per schema,
but nothing tells Python which `(type, version)` maps to which model. 0d2 adds one source
table:

```ts
// packages/core/schemas/ledger-record-types.ts
export const LEDGER_RECORD_TYPE_TABLE = [
  { type: 'ledger-synthetic', schemaVersion: 1, schema: 'ledger-synthetic' },
] as const satisfies readonly { type: string; schemaVersion: number; schema: keyof typeof SCHEMAS }[];
```

- 0d's `LEDGER_RECORD_TYPES` is built from this table (`schema` → `SCHEMAS[schema]`). It is
  no longer a second list.
- `schema-pipeline.ts` gets one more output:
  `py/core/src/granivan_core/generated/ledger_record_types.py`, holding
  `LEDGER_RECORD_TYPE_TABLE: tuple[tuple[str, int, type[GeneratedModel]], ...]`. Each model
  class is imported from its generated module. The class name is read from the emitted JSON
  Schema's `title`, so `ledger-synthetic` needs `.meta({ title: 'LedgerSynthetic' })`
  (check 0d as merged). The file carries the pipeline's "generated, do not edit" header.
- `schemas:check` compares it like every other generated file (`compareDirs`,
  `schema-pipeline.ts:103`). `schema-drift` runs it.
- `record_types.py` builds `LEDGER_RECORD_TYPES = RecordTypeRegistry(LEDGER_RECORD_TYPE_TABLE)`.
  A duplicate `(type, version)` raises at import.
- An unregistered pair is `LEDGER_TYPE_UNKNOWN` in `prepare_record` and in the spool reader,
  as in TS.

#### 2.1.5 Spool writer (`spool/line.py`, `spool/fs.py`, `spool/lock.py`, `spool/writer.py`)

This is a twin of 0d's 2.4.1-2.4.5, byte for byte on disk:

- Directory `<spool_root>/<binding>/<process_name>/`, mode `0700`. A symlinked, foreign-owned
  or group/other-accessible directory is `LEDGER_SPOOL_DIR_UNSAFE` (checked with
  `os.lstat`).
- Files `<process_name>.<file_seq:016d>.jsonl` are opened with
  `os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_APPEND | os.O_NOFOLLOW | os.O_CLOEXEC`, mode
  `0o600`. Reads use `os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC`. Directory fsync uses
  `os.open(dir, os.O_RDONLY | os.O_DIRECTORY)` then `os.fsync`.
- A line is `canonical_json_text(obj) + "\n"`, encoded UTF-8. Its keys are `format`
  (`"granivan.ledger-spool-line/1"`), `spool_id`, `process`, `binding`, `database`,
  `chain_id`, `type`, `schema_version`, `payload` (the payload text as a JSON string),
  `payload_refs` (likewise) and `line_hash` = `content_id("granivan.ledger-spool-line/1",
  <obj without line_hash>)`.
- `SpoolOptions` (all required, G12): `spool_root` (absolute), `binding`
  (`"paper" | "live"`), `database`, `process_name` (`^[a-z][a-z0-9]*(-[a-z0-9]+)*$`, ≤ 63
  bytes), `registry`; plus optional `fs`, `process_info`, `on_accepted`. A missing or invalid
  key is `LEDGER_CONFIG_INVALID` naming the key. `database` must match `binding` by 0c's
  name rules. Use the same check and code as 0d's TS as merged.
- `open_spool(options) -> SpoolWriter`: validate, check directories, take the owner lock,
  create `max(file_seq) + 1`, fsync the file, fsync the directory. A new owner never appends
  to an old file.
- `SpoolWriter.seal(record) -> SealAccepted` (async): `prepare_record`, encode, enqueue. One
  flusher task drains the queue. It writes each queued line, then calls fsync once, through
  `asyncio.to_thread(os.write …)` and `asyncio.to_thread(os.fsync …)`. Only then does it
  resolve each queued future (group commit, queue order), and then it calls `on_accepted`.
  Rotation happens at `ROTATE_AT_BYTES = 67_108_864` or `ROTATE_AT_LINES = 100_000`.
- Failure: a short write, `ENOSPC`, `EIO` or an fsync error refuses every line of that flush
  with `LEDGER_SPOOL_UNWRITABLE` (carrying its `spool_id`). The active file is closed for
  good, and the next `seal` starts a new file. Nothing is acknowledged on an error path.
  After `close()`, `seal` raises `LEDGER_SPOOL_UNWRITABLE` with detail `CLOSED`.
- `SpoolFs` is the same narrow surface as TS: `open`, `write`, `fsync`, `truncate`, `close`,
  `open_dir`/`fsync`, `listdir`, `lstat`, `realpath`, `unlink`, `read_file`. Tests wrap
  `OsSpoolFs` with named failure or kill points: `before_write`, `after_write`,
  `after_fsync`, `before_dir_fsync`.
- Lock (`lock.py`, create-then-list, 0d 2.4.5): the file is
  `lock.<kind>.<pid>.<start_token>`, with content
  `canonical_json_text({"bootId","kind","pid","processName","startToken"})`. The keys are
  the TS camelCase names, because the file is shared across languages. `pid` is a JSON
  integer. A holder is alive when `bootId` matches, `os.kill(pid, 0)` succeeds or raises
  `PermissionError`, and its current start token equals the recorded one.
  `ProcessLookupError` means dead: the file is removed and the event
  `spool.stale_lock_removed` is emitted. A live holder makes the caller remove its own file
  and fail with `LEDGER_SPOOL_LOCKED`.
- `process_info.py`:
  - Linux `start_token(pid)` is field 22 of `/proc/<pid>/stat`, parsed after the last `)`,
    as decimal ASCII. `boot_id` is `/proc/sys/kernel/random/boot_id`, stripped.
  - macOS runs `ps -o lstart= -p <pid>` and `sysctl -n kern.boottime` with
    `env={"LC_ALL": "C", "PATH": "/bin:/usr/bin:/usr/sbin"}`, whitespace collapsed to single
    spaces. These are the same token strings as 0d's TS. Not probed (no macOS); the
    cross-language lock test (3.3, X3) proves agreement on Linux.

#### 2.1.6 Shared spool-line vectors

Python reads 0d's `evals/ledger/spool-line-v1.json` (`0d:1296-1298`). It does not write
its own file, so there is one author.

- For every valid line, Python's `encode_spool_line` of the case's inputs (with the case's
  `spool_id`) gives the vector bytes.
- For every reader case, Python's classification equals the vector's: `OK`, `TORN`,
  `CORRUPT`, `NOT_OWNED` or `BINDING_MISMATCH`.

#### 2.1.7 Sealer (`sealer/sealer.py`, `sealer/db_port.py`)

This is a twin of 0d 2.4.6-2.4.8. The API is the same in snake_case:

```python
@dataclass(frozen=True, slots=True)
class SealerOptions:
    spool_root: str; binding: Binding; database: str; process_name: str
    owner: SpoolOwner                       # pid, start_token of the spool owner
    db: SealerDbPort
    lock_timeout_ms: int                    # 1..60000
    pass_interval_ms: int                   # 10..60000
    chains: Sequence[str]                   # rows kept besides "system"
    registry: RecordTypeRegistry
    clock: Clock                            # 0b2; monotonic_ns only
    events: Callable[[SealerEvent], None]
    fs: SpoolFs | None = None; process_info: ProcessInfo | None = None
SealerState = Literal["IDLE", "RUNNING", "STOPPING", "STOPPED", "HALTED"]
class Sealer(Protocol):
    async def start(self) -> None: ...
    async def stop(self) -> None: ...
    def wake(self) -> None: ...
    @property
    def state(self) -> SealerState: ...
    @property
    def halt_code(self) -> str | None: ...
def create_sealer(options: SealerOptions) -> Sealer: ...

class SealerDbPort(Protocol):
    async def db_time(self) -> str: ...
    async def append_and_record(self, line: SpoolLineRecord, oldest_unsealed_at: str | None,
                                lock_timeout_ms: int) -> AppendResult: ...
    async def record_status(self, chain_id: str, event: Literal["SEEN", "FAILURE"],
                            failure_code: str | None, oldest_unsealed_at: str | None) -> None: ...
    async def count_sealed(self, spool_ids: Sequence[str]) -> int: ...
```

`PostgresSealerDbPort(connect: Callable[[], Awaitable[asyncpg.Connection]], process_name)`
holds one connection and reconnects through `connect` after a `DB_CONNECTION` error. Its
SQL:

| Call | SQL |
|---|---|
| `db_time` | `SELECT public.ledger_instant_text(pg_catalog.clock_timestamp())` |
| `append_and_record` | in `async with conn.transaction():` (read committed by default, P5): the `ledger_append` query of 2.1.3 with the line's `spool_id`, then `SELECT public.ledger_status_write($1::text, $2::text, 'SUCCESS', $3::bigint, NULL, $4::text::timestamptz)` |
| `record_status` | its own transaction: `SELECT public.ledger_status_write($1::text, $2::text, $3::text, NULL, $4::text, $5::text::timestamptz)` |
| `count_sealed` | `SELECT count(*)::text FROM public.ledger_record r WHERE r.spool_id = ANY($1::text[])` |
| binding check at start | `SELECT pg_catalog.current_database() AS db, b.binding FROM public.database_binding b` |

- Every instant goes in as text through `$n::text::timestamptz`. Binding a `str` directly
  to `timestamptz` fails (P5).
- `database_binding.binding` holds `'PAPER'` or `'LIVE'` (`0c:512`). The spool holds
  `paper` or `live`. The comparison maps through one function, `binding_of_db_value`. A
  mismatch is `LEDGER_SPOOL_BINDING_MISMATCH` at `start()`. Mirror 0d's TS mapping as
  merged.
- A pass, the error classes (terminal halts; retryable backs off at `pass_interval_ms ×
  2^n`, capped at `16 × pass_interval_ms`, and retries the same line), the HALTED state,
  `SEEN` on every owned row at pass end (always including `system`), and deletion of
  closed, fully sealed files all follow 0d 2.4.6-2.4.7 exactly. The classification table is
  one Python dict that mirrors `0d:777-780`. A unit test walks it.
- `oldest_unsealed_at` is the `db_time()` of the pass on which the sealer first read the
  chain's oldest unsealed line (OD-86). It is never a process clock (G3).
- Back-off bookkeeping reads only `clock.monotonic_ns()`. Waits use
  `asyncio.wait_for(wake_event.wait(), timeout)`. No wall-clock call is made, so 0b2's ruff
  `TID251` ban needs no per-file ignore in `ledger/` (`0b2:1260-1322`).
- Events: `spool.torn_tail_cut`, `spool.stale_lock_removed`, `sealer.sealed`,
  `sealer.halted`, with the same field names as TS.

**Child process** (`sealer/child.py`, `sealer/child_main.py`), OD-86's "the sealer may run
as a child process":

```python
@dataclass(frozen=True, slots=True)
class SealerChildExit:
    code: int | None; signal: int | None; halt_code: str | None
class SealerChildHandle(Protocol):
    pid: int
    exited: asyncio.Future[SealerChildExit]
    async def stop(self) -> SealerChildExit: ...      # SIGTERM, then the child runs stop() and exits 0
    def wake(self) -> None: ...                       # coalesced
async def start_sealer_child(options: SealerChildOptions, on_event: Callable[[SealerEvent], None]) -> SealerChildHandle: ...
```

- It starts `asyncio.create_subprocess_exec(*argv, stdin=PIPE, stdout=PIPE, stderr=None,
  env=<minimal>)`, where `argv = [sys.executable, "-I", "-m",
  "granivan_core.ledger.sealer.child_main"]`.
- `SealerChildOptions` holds the sealer options minus the injected parts, plus `db`:
  `{host, port, database, role_base, password_file, connect_timeout_ms}`. The options go as
  one canonical JSON line on stdin. **The password never goes in argv, the environment or
  stdin. Only the file path does** (OD-91). The child reads the file.
- The parent keeps stdin open as the wake channel. `wake()` writes `"w\n"` only when the
  transport's write buffer is empty (`get_write_buffer_size() == 0`). So a SIGSTOPped child
  cannot make the parent buffer without bound, and the parent's writer never waits on the
  child.
- The child writes each event as one canonical JSON line on stdout. The parent parses each
  line with `parse_json` and drops none.
- On SIGTERM, or on stdin EOF (parent gone), the child runs `stop()` and exits 0. A halt
  exits 3, with the halt code in its last event line. Any other exit is a crash. 0d2 does
  not restart a crashed child; 0e/0f decide the policy, as in TS.
- `start_sealer_child` takes a keyword-only `python_argv: Sequence[str] | None` used only by
  tests, which pass the guarded entry (2.5.2). A unit test asserts that no module under
  `granivan_core/` other than the testing package passes it.
- Editable installs: `-I` drops `PYTHONPATH` and the user site, but not the venv's
  site-packages `.pth` files, so the workspace package still imports. This was not probed
  here; the PR's first test run proves it.

### 2.2 Item 2: the Python verifier and `python -m granivan_core.ledger verify`

```python
PAGE_SIZE: Final = 10_000
@dataclass(frozen=True, slots=True)
class StoredRecordRow:
    seq: str; prev_hash: str; record_hash: str; type: str; schema_version: int
    payload: str; payload_refs: str; written_at_micros: str; spool_id: str
class ChainPageSource(Protocol):
    async def read_page(self, chain_id: str, after_seq: int, limit: int) -> Sequence[StoredRecordRow]: ...
    async def max_seq(self, chain_id: str) -> int | None: ...
    async def next_chains(self, after: str | None, limit: int) -> Sequence[str]: ...
VerifyCode = Literal["LEDGER_SEQ_GAP", "LEDGER_PREV_HASH_MISMATCH", "LEDGER_HASH_MISMATCH", "LEDGER_PAYLOAD_NOT_CANONICAL"]
@dataclass(frozen=True, slots=True)
class VerifyOk:    chain_id: str; records: int; last_hash: str | None
@dataclass(frozen=True, slots=True)
class VerifyBreak: chain_id: str; seq: int; code: VerifyCode; detail: str
async def verify_chain(source: ChainPageSource, chain_id: str, page_size: int = PAGE_SIZE) -> VerifyOk | VerifyBreak: ...
class PostgresChainSource:
    def __init__(self, conn: asyncpg.Connection) -> None: ...
```

- **The SQL is TS's, character for character** (`0d:1062-1069`), with `$n` placeholders:

  ```sql
  SELECT r.seq::text AS seq_text, r.prev_hash, r.record_hash, r.type, r.schema_version,
         r.payload, r.payload_refs,
         ((EXTRACT(EPOCH FROM r.written_at) * 1000000)::numeric(30,0))::text AS written_at_us,
         r.spool_id
  FROM public.ledger_record r
  WHERE r.chain_id = $1::text AND r.seq > $2::bigint
  ORDER BY r.seq LIMIT $3::integer
  ```

  `max_seq` is `SELECT max(r.seq)::text FROM public.ledger_record r WHERE r.chain_id =
  $1::text`. `next_chains` is `SELECT DISTINCT r.chain_id FROM public.ledger_record r
  WHERE r.chain_id > $1::text ORDER BY r.chain_id LIMIT $2::integer` (the first call passes
  `''`). The qualified `r.seq` in `ORDER BY` avoids the text-alias trap (P8). An unqualified
  sort would report a false gap at seq 10.
- `written_at` is rebuilt as `Instant.from_epoch_micros(int(written_at_us)).to_string()`
  (0b2's Python names as merged). It is never read as an asyncpg `datetime`.
- `verify_chain` reads `max_seq` first, then pages with a keyset on `seq`, each page in its
  own short read. It holds at most `page_size` rows and ignores appends made after it
  started.
- Checks per row, in TS's fixed order (`0d:1077-1086`):
  1. `int(seq)` equals the expected value (1, 2, …), and `seq` is canonical decimal. Else
     `LEDGER_SEQ_GAP`.
  2. `prev_hash` equals the previous `record_hash`, or `ZERO_HASH` at seq 1. Else
     `LEDGER_PREV_HASH_MISMATCH`.
  3. `record_hash(RecordHashFields(...))` equals the stored `record_hash`. Else
     `LEDGER_HASH_MISMATCH`. The Python hash is computed in Python (`record_hash.py`); only
     the epoch read is SQL.
  4. `payload` and `payload_refs` are canonical, and the refs pass TS's check 4 as merged.
     Else `LEDGER_PAYLOAD_NOT_CANONICAL`.

  Detail strings may differ between languages. The agreement tests compare
  `{result, seq, code}` only.
- `record_hash.py` implements 0d's 2.2 frozen definition: SHA-256 over the raw 24-byte tag
  `granivan.ledger-record/1`, then each field as a big-endian uint32 of its UTF-8 byte
  length followed by the bytes, in the order `chain_id`, `seq`, `prev_hash`, `type`,
  `schema_version`, `payload`, `payload_refs`, `written_at`, `spool_id`. `seq` and
  `schema_version` are decimal ASCII. `ZERO_HASH = "0" * 64`. Only `hashlib` and `struct`
  are used. P4 proves it equals 0d's SQL.

**CLI** (`__main__.py`):

```
python -m granivan_core.ledger verify --database <name> (--chain <id> | --all)
    --host <h> --port <p> --role <worker|validator|executor|registrar|updater> --password-file <path>
```

- The flags are the same as TS's `granivan-ledger verify` (`0d:1092-1095`), and all are
  required (G12).
- The binding comes from the database name by 0c's rules. The LOGIN role is
  `<role>_<binding>`. The password is read from the file (OD-91).
- `connect_role` passes every asyncpg argument explicitly (`host`, `port`, `user`,
  `password`, `database`, `ssl`, `timeout`), so no `PG*` variable can fill a gap (P8).
- Output is one JSON line per chain, the same objects as TS: `{"chain":…, "result":"OK",
  "records":"123"}` or `{"chain":…, "result":"BREAK", "seq":"17", "code":…, "detail":…}`,
  written with `canonical_json_text`. Tests compare parsed objects without `detail`, so key
  order and detail wording do not matter.
- Exit codes: **0** when every chain verifies; **2** on at least one break; **1** on any
  error. Argparse exits 2 on a usage error by default, which would collide with "break".
  `ArgumentParser.error` is overridden to print `LEDGER_VERIFY_ARGS_INVALID: …` to stderr
  and exit 1. Connection and permission errors also exit 1.
- The same entry point is reachable as `uv run --frozen --no-sync python -m
  granivan_core.ledger verify …`. No console script is added: TS has a bin, and Python's
  `-m` form is what the prompt names.

### 2.3 Item 3: `read_ledger_writable` and the Python sealer's `ledger_status` rows

```python
LedgerWritable = Literal["WRITABLE", "UNWRITABLE", "UNKNOWN"]
LedgerWritableReason = Literal["OK", "LATEST_ATTEMPT_FAILED", "SEALER_STALE", "UNSEALED_TOO_OLD",
                               "NO_ROW", "LIMIT_INVALID", "READ_FAILED"]
@dataclass(frozen=True, slots=True)
class LedgerWritableReading:  verdict: LedgerWritable; reason: LedgerWritableReason
class LedgerWritableReader:
    def __init__(self, *, connect: Callable[[], Awaitable[asyncpg.Connection]], process_name: str,
                 sealer_seen_limit_ms: int, oldest_unsealed_limit_ms: int, read_timeout_ms: int) -> None: ...
    async def read(self, chain_id: str) -> LedgerWritableReading: ...
    async def read_ledger_writable(self, chain_id: str) -> LedgerWritable: ...
def is_ledger_writable(v: LedgerWritable) -> bool: ...        # True only for "WRITABLE"
```

- `read` runs `SELECT w.verdict, w.reason FROM public.ledger_writable($1::text, $2::text,
  $3::integer, $4::integer) w` with `timeout = read_timeout_ms / 1000`. It does not
  re-implement 0d's rule (`0d:930-944`): the database decides, on its own clock (G3).
- Any exception, a timeout, a closed connection, or a result that is not one row with a
  known verdict and reason gives `UNKNOWN` / `READ_FAILED`. `is_ledger_writable("UNKNOWN")`
  is false: the prompt's "UNKNOWN treated as UNWRITABLE by the exported helper".
- `process_name` is the calling process's own (OD-86). A Python service's readyz (0e/0f)
  calls `read_ledger_writable("system")`.
- All three limits are required, with no default (G12). `read_timeout_ms` has no TS
  counterpart in 0d's draft (`0d:952-957`). Recommend 0d add it for parity, or both rely on
  0c's statement timeout (T6).
- **Sealer rows.** The Python sealer writes through `public.ledger_status_write` (2.1.7)
  under its own LOGIN role. 0d's function binds a row to `session_user` and raises
  `LEDGER_STATUS_NOT_OWNER` for another role. Rows are keyed `(chain_id, process_name)`.
  `system` is always among them. `SEEN` at every pass end keeps them fresh. A Python sealer
  and a TS sealer on one chain have different process names, so they have two rows.

### 2.4 Item 4: `vendor_blob` and the licence enum

```python
BLOB_ABSENT: Final = "BLOB_ABSENT"
@dataclass(frozen=True, slots=True)
class BlobPresent:  data: bytes
@dataclass(frozen=True, slots=True)
class BlobAbsent:   status: Literal["BLOB_ABSENT"] = "BLOB_ABSENT"
BlobRead = BlobPresent | BlobAbsent
class VendorBlobStore:
    def __init__(self, conn: asyncpg.Connection) -> None: ...
    async def put(self, licence: LicenceClass, data: bytes) -> str: ...      # sha256 hex; idempotent
    async def get(self, licence: LicenceClass, sha256: str) -> BlobRead: ...
    async def has(self, licence: LicenceClass, sha256: str) -> bool: ...
VENDOR_BLOB_MAX_BYTES: Final = 67_108_864
```

- The table is chosen from a fixed two-entry mapping: `IBKR` goes to
  `public.vendor_blob_ibkr`, everything else to `public.vendor_blob`. The table name is never
  built from input.
- `put` computes `hashlib.sha256(data).hexdigest()`, then runs `INSERT INTO <table> (licence,
  sha256, bytes) VALUES ($1::text, $2::text, $3::bytea) ON CONFLICT (licence, sha256) DO
  NOTHING` and returns the hash. The table CHECK re-proves the hash (`0d:997-999`).
- `get` selects `bytes`, re-hashes them, and compares with the stored hash. On a mismatch it
  raises the same code as TS's `get` as merged.
- A licence outside `LICENCE_CLASSES` is `LEDGER_LICENCE_UNKNOWN`. Bytes over the cap, or a
  bad sha256 pattern, are `LEDGER_ARGUMENT_INVALID`. A database refusal is
  `LedgerDbError("DB_42501")` for a role without grants (worker, model_read and others,
  `0d:1020-1023`).
- **The licence enum is generated, not written by hand.** `licence.py` reads
  `LICENCE_CLASSES = get_args(<generated RootModel>.model_fields["root"].annotation)` from
  `granivan_core/generated/licence_class.py`, which the pipeline emits from 0d's
  `packages/core/schemas/licence-class.ts` (`0d:971-984`). It holds no literal list. A test
  asserts it is the generated tuple (3.1). A hand edit to the generated file fails
  `schemas:check` in `schema-drift` (3.4, G3 guard).

### 2.5 Item 5: the cross-language chain test

#### 2.5.1 Test shape (`packages/ledger/tests/cross-language/interleaved-chain.test.ts`)

All 1,200 records go onto the one chain `system` of one PAPER test database, built by 0c's
harness. There are three phases:

| Phase | Records | Shape |
|---|---|---|
| A, strict alternation | 400 | TS seals one with `sealInTransaction`, then the Python driver child seals one with `seal_in_transaction`; repeat. The test asserts the stored `seq` order alternates TS/Python exactly (by `spool_id`, which each side reports). |
| B, contention | 600 | Two TS connections and two Python connections (two asyncpg connections in one driver child) each seal 150 records concurrently, `lock_timeout_ms` 10000. The test asserts seq 401..1000 has no gap, each `spool_id` appears once, and the origin switches at least 20 times (proof of real interleaving). |
| C, spools | 200 | A TS spool writer with an in-process TS sealer (process `xl-ts`) and a Python spool writer with a Python child sealer (process `xl-py`) each seal 100 records concurrently. |

Then:

- `verifyChain` (TS, in process) and `python -m granivan_core.ledger verify --chain system`
  (child) both return OK with the same record count (1,200) and the same last hash.
- For every stored row, three hashes agree: TS `recordHash`, Python `record_hash` (the
  driver child's `hash` command over all rows) and `SELECT public.ledger_record_hash(...)`.
  The prompt's "three implementations" is checked on live rows, not only on the golden file.

Runtime: P8 measured 1,000 appends at well under a minute on PG 16.15. Child start-up
through `uv run` is about 1 s. The test's budget is 60 s (section 6).

#### 2.5.2 Spawning Python (`tests/helpers/python-child.ts`, `tests/py/guarded_main.py`)

G49's network guard does not reach child processes (`arch:1448`). Every Python child a TS
test starts goes through one helper:

```ts
export interface PythonChildOptions { readonly module: string; readonly args: readonly string[]; readonly stdin?: string }
export function pythonChildArgv(o: PythonChildOptions): readonly string[];
  // ['uv', 'run', '--frozen', '--no-sync', 'python', '-I', '<repo>/tests/py/guarded_main.py', o.module, ...o.args]
export function pythonChildEnv(source: NodeJS.ProcessEnv): Record<string, string>;
export function spawnPythonChild(o: PythonChildOptions): ChildProcessWithoutNullStreams;
export async function runPythonChild(o: PythonChildOptions & { readonly timeoutMs: number }): Promise<{ code: number; stdout: string; stderr: string }>;
```

- `guarded_main.py` loads `tests/py/netguard.py` by file path
  (`importlib.util.spec_from_file_location`), because `-I` keeps the script's directory off
  `sys.path`. It calls `install(os.environ)`, then runs `runpy.run_module(module,
  run_name="__main__", alter_sys=True)`. Whether `-I` also implies `-P` on 3.12 is to read in the Python documentation at implementation; loading by path works either way.
- `pythonChildEnv` is an **allowlist**: `PATH`, `HOME`, `TMPDIR`, `TZ`, `UV_CACHE_DIR`,
  `UV_PYTHON_INSTALL_DIR` and `GRANIVAN_TEST_DB_HOST` (netguard's loopback host), when set.
  It also sets `LANG=C.UTF-8`. Nothing else passes. 0c's guard forbids naming the
  privileged variables outside its allowed files (`0c:1029-`), so the helper names none of
  them. It names only what it keeps.
- The database password reaches a child only as a path into 0c's `roleSecretsDir`
  (`db-<base>-<binding>`, OD-91), passed in the JSON on stdin or as `--password-file`. It is
  never a variable.
- `granivan_core.testing.ledger_driver` is the driver child. It reads newline-delimited JSON
  commands on stdin and writes one JSON reply per command on stdout. Commands: `connect`,
  `seal`, `seal_many_concurrent`, `prepare` (no database), `hash` (no database), `verify`,
  `constants`, `blob_put`, `blob_get`, `blob_has`, `exit`.
- Guard G2 (3.4) keeps any other spawn of `uv` or `python` out of TS tests.

#### 2.5.3 The float/decimal fixture (`decimal-forms.test.ts`)

The Python driver seals a `ledger-synthetic` record. Its `note` is built from 0b2's `Dec`:

- `Dec.parse("0.1") + Dec.parse("0.2")` gives `"0.3"`. Float arithmetic gives
  `0.30000000000000004`.
- `Dec.parse("2.675")` rounded to 2 places HALF_UP gives `"2.68"`. Float formatting gives
  `2.67` (`0b2:68`, F13).
- `Dec.parse("1.005")` rounded the same way gives `"1.01"`, where float formatting gives
  `1.00`.
- `Dec.parse("0.00000001").to_string()` gives `"0.00000001"`, where `str(Decimal)` gives
  `1E-8`.

The note is `"0.3 2.68 1.01 0.00000001"`. The test then checks:

1. The stored `payload` contains exactly that text.
2. TS `verifyChain` passes and TS `recordHash` of the stored fields equals the stored hash.
3. TS builds the same note from decimal.js through 0b2's TS `Dec`, and `prepareRecord`
   gives byte-identical `payload_text`.

In the same file, the Python driver's `prepare` of a payload holding a Python `float`, and
of one holding a `decimal.Decimal`, both return `CANONICAL_VALUE_REFUSED`. The spool
directory of a Python writer that was asked to seal them holds zero bytes (`lstat` size 0
on the active file).

### 2.6 Item 6: the golden fixture `evals/ledger/chain-v1.jsonl`

- **Content.** It has 20 lines, one record each, all on chain `system`, seq 1..20, linked.
  Each line is a canonical JSON object with keys `chain_id`, `seq` (string),
  `prev_hash`, `type`, `schema_version` (string), `payload` (the stored text),
  `payload_refs` (the stored text), `written_at`, `spool_id` and `record_hash`. One chain
  keeps the file insertable as stored rows without depending on an account id (8.2 T9).
- **Variety**, chosen so a wrong length prefix, escape or time format shows:
  - ASCII notes;
  - `é`, `中` and `😀`;
  - the six-character escape `\u0000` inside the payload text;
  - `"\\\b\f\n\r\t\u001f` escapes, raw U+007F and U+2028, and `/`;
  - a note of 300 bytes and one of 32,768 characters (multi-byte length prefixes);
  - zero, one and two refs (IBKR, THETADATA, sorted);
  - the decimal strings of 2.5.3;
  - `written_at` values with `.000000` and `.999999`, the leap day
    `2028-02-29T00:00:00.999999Z`, and a year boundary, increasing along the chain;
  - `schema_version` `1` only, because the registry has one type. The large-version case
    is in 0d's `record-hash-v1.json`.
- **Author.** `scripts/evals/derive_ledger_chain_v1.py` is stdlib only (`argparse`,
  `hashlib`, `json`, `pathlib`, `struct`, `sys`). It does not import `granivan_core` or any
  TS output. It holds the 20 inputs as literals, builds payload texts with `json.dumps(…,
  sort_keys=True, ensure_ascii=False, separators=(",", ":"))` over a value set where that
  equals canonical JSON (ASCII keys, strings and small integers only), and hashes with its
  own 20-line length-prefix loop. This is plan §5.6's "derived independently"
  (`plan:423-451`). It is not 0d's `buildChain` (`0d:1326`), which would make the fixture a
  copy of the TS implementation. 8.2 T8 records the choice.
- **Checks on the author.**
  - `py/core/tests/ledger/test_golden_chain.py` loads the script with `runpy.run_path` and
    asserts with `ast` that it imports only the stdlib modules listed above.
  - It runs `derive()` and compares the output byte for byte with the committed file.
  - It asserts every payload text is canonical by core's rule
    (`canonical_json_text(parse_json(t)) == t`). That cross-checks the `json.dumps`
    shortcut.
- **Three implementations, the same 20 hashes:**
  - Python unit: `record_hash` of each line equals `record_hash`, and Python `verify_chain`
    over an in-memory source returns OK with 20 records.
  - TS unit (`packages/ledger/src/golden-chain.test.ts`): TS `recordHash` of each line, and
    TS `verifyChain` over an in-memory source, give the same.
  - SQL (`packages/ledger/tests/db/golden-chain-sql.test.ts`, as role `worker`): `SELECT
    public.ledger_record_hash($1::text, …)` with each line's fields gives the same. If the
    merged 0d has no separate pure hash function, stop (C5).
  - Stored (`packages/ledger/tests/tamper/verifiers-agree.test.ts`): the 20 rows are
    inserted as stored rows with 0c's `withSuperuserForTamperTest`, and both verifiers
    return OK on them.

### 2.7 Item 7: the driver licence fact

- The driver is **asyncpg 0.32.0**, `Apache-2.0` (P1). The licence is on the allowlist as
  `use: any` (C8), so no exception is needed. Its stubs, asyncpg-stubs 0.32.0, are
  `BSD-3-Clause` (P2), also allowed. psycopg 3 is `LGPL-3.0-only` (P3), which is why it was
  not chosen. 0c chose asyncpg (plan Q9).
- The fact goes into `docs/facts/12-ci-and-toolchain.md` with the `CI` prefix (plan §7). Its
  id comes from `node scripts/roadmap/build-facts.mjs --next CI` at implementation. CI-1 and
  CI-2 are taken at `306a098`, and 0a2/0b2/0c may take more. Proposed row text:
  "asyncpg 0.32.0 declares `license_expression` `Apache-2.0` on PyPI; asyncpg-stubs 0.32.0
  declares `BSD-3-Clause`; psycopg 3.3.10 declares `LGPL-3.0-only`. Read on <date>." Source
  `https://pypi.org/pypi/<name>/<version>/json`. Confidence high. Step 0d2.
- If 0c already recorded this fact, 0d2 cites that id and adds nothing.
- The licence check in `audit` (0a2's `scripts/ci/check-licences.ts`) proves it on every run.

### 2.8 Item 8: binding

- Each Python spool line carries `binding` and `database` (2.1.5). The reader's check 5
  refuses a line whose `binding` or `database` differs from the sealer's options with
  `LEDGER_SPOOL_BINDING_MISMATCH`. The sealer halts, writes `FAILURE` with that code on
  every owned row, and keeps the file.
- At `start()` the Python sealer compares `current_database()` and
  `database_binding.binding` with its options (2.1.7). A mismatch is
  `LEDGER_SPOOL_BINDING_MISMATCH` before any pass.
- `open_spool` refuses a `database` that does not belong to `binding` by 0c's name rules,
  with 0d's code as merged.
- One binding per spool and per chain (G41, `arch:1410`): the directory path holds the
  binding, and a chain lives in one database.

### 2.9 Item 9: `LEDGER_PAYLOAD_SECRET`

- If 0f has merged when 0d2 is implemented, `prepare_record` step 7 calls 0f's
  `granivan_core.egress_scan` (`plan:517`), with the vectors in `evals/egress-scan/vectors.json`. A hit raises `LEDGER_PAYLOAD_SECRET` (the
  existing code, `arch:897`) before any spool write or database call. The detail carries
  the rule id only, never the matched text. The test seals a payload whose note holds a
  name-anchored raw-hex secret (OD-87's rule) from Python, expects the code, and asserts
  the spool is empty. A second case runs the same input through TS `prepareRecord` and
  expects the same code (`prepare-agrees.test.ts`).
- If 0f has not merged, 0d2 leaves step 7 out, and 0f wires it with that test (prompt item
  9; `plan:48`, `plan:549` item 14; `phase-00:1807`, `1833`). No deferral marker is needed in 0d2: the prompt assigns
  the work to 0f.
- Whichever of the two merges second does the wiring. The PR description says which case
  applied.

### 2.10 Shared driver with 0c

- 0c puts `asyncpg==0.32.0` into `granivan-core` and `asyncpg-stubs==0.32.0` into the root
  dev group (`0c:83`, `0c:1024`). 0d2 adds neither if 0c merged them. Otherwise 0d2 adds
  both with the pins of section 5.
- 0d2 adds `open_role_connection` to 0c's testing module:

  ```python
  async def open_role_connection(db: TestDatabase, base: str, *, secrets_dir: Path,
                                 role_bases: frozenset[str]) -> asyncpg.Connection: ...
  ```

  It applies the same checks as `connect_as` (`HARNESS_PRIVILEGED_ROLE_REFUSED` for a base
  outside `role_bases`), so ledger tests get a raw async connection without a second
  harness.
- Product code connects through `granivan_core.ledger.db.connect_role(host, port, database,
  role_base, binding, password_file, ssl, connect_timeout_ms)`. Every parameter is required
  and passed to `asyncpg.connect` explicitly (P8). The SSL policy mirrors 0c's TS
  `DbClientOptions` as merged.

### 2.11 Other changes

- `packages/ledger/CLAUDE.md` (written by 0d): add the Python twin's paths, the rule that a
  change to the hash, the spool line or the verifier's checks lands in both languages in one
  PR, and the agreement tests that prove it.
- `py/core` gets no `CLAUDE.md` in this step. The ledger module's docstring points to
  `packages/ledger/CLAUDE.md`.
- `arch` §13.6 (`arch:1529`): add `py/core` ledger to the `packages/ledger` row ("the same
  tests in Python; the cross-language chain and the golden fixture").
- `evals/README.md`: one line for `evals/ledger/chain-v1.jsonl` and its author script.

### 2.12 The no-optional rule for ledger payload schemas

P6 and P7 together show a real divergence. A Zod `.optional()` field refuses `null`, while
its generated pydantic twin (`x: T | None = None`) accepts `null`. A payload `{"n": null}`
would seal from Python and be refused by TS. The two languages would then disagree on which
records are valid, which is the risk the prompt names.

Rule: **every property of every registered ledger record type's schema is required, with no
default.** Absence is written as `.nullable()`, which both languages treat the same (P6,
P7). Enforced by guard G1 (3.4) over the emitted JSON Schemas. Consequence for 0d: its
synthetic `n: z.int().min(0).optional()` (`0d:1140`) becomes `n: z.int().min(0).nullable()`.
No production chain exists, so v1 changes in place (8.2 T10).

---

## 3. Tests

All database tests run on real Postgres through 0c's harness (depends on 0c as merged).
Python tests use the `granivan_databases` and `db_as` fixtures plus `open_role_connection`.
TS tests use `connectAs`, `dbClientAs`, `testDatabase` and, under `tests/tamper/` only,
`withSuperuserForTamperTest`.

### 3.1 Python unit tests (no database), `py/core/tests/ledger/`

| File | Asserts |
|---|---|
| `test_record_hash_vectors.py` | Each case of 0d's `evals/ledger/record-hash-v1.json`: `record_hash_preimage` equals `preimage_hex` where given, and `record_hash` equals `record_hash`. |
| `test_golden_chain.py` | 2.6: imports of the author script, byte equality of `derive()` output with the file, canonical payloads, the 20 hashes, in-memory `verify_chain` OK. |
| `test_spool_line_vectors.py` | 2.1.6: encoding equals the vector bytes; every reader case gets the vector's classification. |
| `test_prepare.py` | Order and codes of 2.1.2 (one case per step, plus "the first failure wins" pairs). A float and a `Decimal` raise `CANONICAL_VALUE_REFUSED`, and a spy `SpoolFs` saw zero `write` calls. The `LEDGER_PAYLOAD_SCHEMA_INVALID` message holds no payload value (a sentinel string is absent). Refs are sorted, duplicates refused. A 20,000-ref record raises `LEDGER_RECORD_TOO_LARGE`. |
| `test_record_types.py` | `LEDGER_RECORD_TYPES` is built from the generated table; a duplicate raises; an unknown pair raises `LEDGER_TYPE_UNKNOWN`. |
| `test_licence.py` | `LICENCE_CLASSES` is the generated tuple (`is` the `get_args` result of the generated model) and equals the six classes. |
| `test_writer.py` | Group commit: futures resolve only after the injected fsync returns. Failure at each named point refuses the whole flush with `LEDGER_SPOOL_UNWRITABLE` and starts a new file. Rotation at both limits (limits injected small). `close()` then `seal` gives `CLOSED`. Files are mode 0600 and the directory 0700. A symlinked directory gives `LEDGER_SPOOL_DIR_UNSAFE`. |
| `test_lock.py` | Injected `ProcessInfo`: a reused PID with a new start token is stale; a live holder gives `LEDGER_SPOOL_LOCKED` and removes the caller's own file; another boot id is stale; two acquirers in one loop, at least one refused. |
| `test_reader.py` | Torn tail of a closed file is cut and fsynced, with the event emitted. The active file's tail is left. A corrupt middle line stops with `LEDGER_SPOOL_CORRUPT`. A `\r\n` line is corrupt. A file named for another process, a symlink and a realpath outside the directory each give `LEDGER_SPOOL_NOT_OWNED`. |
| `test_sealer_unit.py` | With a fake `SealerDbPort`: lines sealed in order; the classification table walked row by row (terminal → HALTED with the code on every row; retryable → back-off capped at 16 × interval, the same line retried); `SEEN` on every owned row including `system` at pass end; deletion only of closed, fully sealed files; `stop()` waits for the append in flight and writes nothing after. |
| `test_verify_unit.py` | In-memory source with `page_size` 3: each tamper kind from 0d's list gives its expected `{seq, code}`; breaks at a page boundary; appends after `max_seq` ignored. |
| `test_status_unit.py` | `READ_FAILED` for a raising connect, a timeout, zero rows, two rows, an unknown verdict; `is_ledger_writable` true only for WRITABLE; each required limit removed gives `LEDGER_CONFIG_INVALID`. |
| `test_db_error_mapping.py` | `ledger_error_of` over asyncpg exception instances (`LockNotAvailableError` → `LEDGER_LOCK_TIMEOUT`; a 22023 with message `LEDGER_CHAIN_UNKNOWN` → that code; 42501 → `DB_42501`; `InterfaceError` → `DB_CONNECTION`). |
| `test_config.py` | Every constructor: each required key removed in turn gives `LEDGER_CONFIG_INVALID` naming it. |
| `test_child_protocol.py` | `start_sealer_child` builds argv and env without the password, and with no `PG*` key. The options line carries `password_file`, never a password. `wake()` writes nothing while the write buffer is non-empty. |
| `test_cli_args.py` | A usage error exits 1 with `LEDGER_VERIFY_ARGS_INVALID`, never 2. Every flag is required. |

### 3.2 Python database tests, `py/core/tests/ledger/db/`

| File | Asserts |
|---|---|
| `test_seal_in_transaction_db.py` | A seal returns seq, hash and a parsed `Instant`. A rollback leaves no row. Outside a transaction it raises `LEDGER_ARGUMENT_INVALID` / `NO_TRANSACTION`. REPEATABLE READ gives `LEDGER_ISOLATION_INVALID`. A second connection blocked by an open append on the same chain, with `lock_timeout_ms` 50, gives `LEDGER_LOCK_TIMEOUT`. The same `spool_id` replays with `replayed=True` and one row. An unknown chain gives `LEDGER_CHAIN_UNKNOWN`. |
| `test_spool_sealer_db.py` | 100 lines written and sealed; files deleted; rows `SUCCESS`. A line on an unknown chain halts with that code and `FAILURE` on every owned row, and the file is kept. The connection is closed mid-pass: `DB_CONNECTION` is recorded, then sealing resumes after reconnect with no duplicate. |
| `test_status_db.py` | Reader verdicts through the real function: `NO_ROW`, `OK`, `LATEST_ATTEMPT_FAILED`, `SEALER_STALE` (limits 300 ms, a real wait), `UNSEALED_TOO_OLD`. Another role writing this process's row gets `LEDGER_STATUS_NOT_OWNER`. |
| `test_vendor_blob_db.py` | As `validator`: `put` is idempotent and returns the hash; `get` returns the bytes; `has`; an absent hash gives `BLOB_ABSENT`. As `worker`: `DB_42501`. A non-IBKR `put` refused per 0d's grants (`DB_42501`). |
| `test_verify_db.py` | Python `verify_chain` and the CLI (in-process `main([...])`) on a 25-record chain return OK, exit 0. A bad password file exits 1. |
| `test_instant_text_db.py` | For 200 rows: Python's epoch-micros formatting equals `public.ledger_instant_text(r.written_at)` read in the same query. |
| `test_binding_db.py` | A Python sealer configured `paper` against the live test database refuses at start with `LEDGER_SPOOL_BINDING_MISMATCH`. A valid line with `binding: "live"` in a paper spool halts with the same code. |

### 3.3 Cross-language tests (Jest, `test-ts`)

All in `packages/ledger/tests/cross-language/` unless stated. Python runs only through
`tests/helpers/python-child.ts`.

| Id | File | Asserts |
|---|---|---|
| X1 | `interleaved-chain.test.ts` | 2.5.1: 1,200 records, three phases; both verifiers OK with the same count and last hash; three hashes agree on every row. |
| X2 | `decimal-forms.test.ts` | 2.5.3. |
| X3 | `spool-ownership.test.ts` | A Python writer's 50 lines are sealed by the Python child sealer; TS verifies the chain. A TS sealer (`xl-ts`) refuses a Python file copied into its directory, and a file renamed to `xl-ts.*` whose lines say `process: "xl-py"`, both with `LEDGER_SPOOL_NOT_OWNED`. A Python sealer refuses a TS file the same way. A live Python owner lock makes TS `openSpool` on that directory fail `LEDGER_SPOOL_LOCKED`, and the reverse. After the Python owner is killed (SIGKILL), TS removes its lock as stale (`spool.stale_lock_removed`). |
| X4 | `crash-replay.test.ts` | Python child `ledger_crash_child` (a) is killed at `after_fsync`, after it printed the ack and before any seal; a fresh Python sealer seals the line once (`count(*) = 1` for the `spool_id`, `replayed` false). (b) It is killed after `append_and_record` committed and before the cursor advanced; the restart's append returns `replayed: true`, still one row. (c) The same as (a), resealed by a TS sealer started as the same process name after the Python owner is dead (ownership is by name and lock, not by language). |
| X5 | `status-stall.test.ts` | A TS sealer (`xl-ts`, in process) and a Python child sealer (`xl-py`) keep rows on `system`, pass interval 100 ms, seen limit 1,500 ms. SIGSTOP the Python child. Within 5 s, `ledger_writable('system', 'xl-py', …)` reads `UNWRITABLE` / `SEALER_STALE` while `xl-ts` reads `WRITABLE`; also through the Python reader (driver child) for both names. SIGCONT, and `xl-py` reads `WRITABLE` again within 5 s. |
| X6 | `binding-spool.test.ts` | A line of the other binding, written by TS, halts the Python sealer with `LEDGER_SPOOL_BINDING_MISMATCH`; and the reverse. |
| X7 | `prepare-agrees.test.ts` | About 30 JSON-expressible inputs through TS `prepareRecord` and the Python driver's `prepare`: the same outcome, either `{payloadText, payloadRefsText}` or the same code. Cases: valid; unknown type; wrong version; missing field; extra key; `null` for a nullable field; a non-integer number (`CANONICAL_VALUE_REFUSED` in both, T1); integer beyond 2^53; bad licence; unsorted refs; duplicate ref; 20,000 refs; and, once 0f is wired, a secret. Excluded and stated in the file: `2.0`, which is a float in Python and the integer 2 in JS. That is an input-language difference, not a ledger one. |
| X8 | `constants-agree.test.ts` | The driver's `constants` reply equals TS: `PAGE_SIZE`, `MAX_SPOOL_LINE_BYTES`, `ROTATE_AT_BYTES`, `ROTATE_AT_LINES`, `ZERO_HASH`, the record and spool-line domains, `VENDOR_BLOB_MAX_BYTES`, the lock-timeout and pass-interval bounds, the licence classes, the record-type table, and the code set. |
| X9 | `vendor-blob.test.ts` | A Python `put` (validator) is read by TS `get`/`has`; a TS `put` is read by Python; absent gives `BLOB_ABSENT` in both. |
| X10 | `packages/ledger/tests/tamper/verifiers-agree.test.ts` | Each fixture of 0d's `chain-fixtures.ts` (`editPayload`, `deleteRow`, `swapSeq`, `editAndRehash`, `nonCanonicalTail`) and the intact chain are inserted as stored rows on a fresh chain, as the superuser. TS `verifyChain` and the Python CLI (as `worker`) report the same `{result, seq, code}`, equal to the fixture's expected value. The CLI exits 2 on each break and 0 on the intact chain. Plus: a 10,005-row chain from `buildChain` with row 10,001 edited (a break just past the first page) gives the same seq and code in both; and the golden chain (2.6) is OK in both. |

### 3.4 Guards (`tests/guards/`, each with a planted failure, G35/G36)

| Id | File | Invariant | Planted failure (in memory; the guard's own file builds plants at run time) |
|---|---|---|---|
| G1 | `ledger-payload-schemas-require-every-field.test.ts` | Every schema named in `LEDGER_RECORD_TYPE_TABLE` emits a JSON Schema in which, at every object level, `required` equals the keys of `properties`, no property has `default`, and `additionalProperties` is `false`. | A JSON Schema with one optional property is flagged; one with a `default` is flagged; one with a nested optional object property is flagged. True negative: a nullable required property passes. Mutation case: the real table with 0d's original `.optional()` `n` is flagged. |
| G2 | `python-test-children-start-through-the-guarded-helper.test.ts` | Every file under `packages/**/tests/`, `tests/` and `services/**/tests/` (population from `repoFiles()`) that spawns `uv` or `python` (via `child_process` `spawn`, `execFile`, `exec`, `fork`, or their sync forms with a string or array naming them) is `tests/helpers/python-child.ts`. | A planted `spawn('uv', ['run', 'python', …])` in `packages/ledger/tests/x.test.ts` is flagged; `execFileSync('python3', …)` is flagged. True negative: a call to `spawnPythonChild` passes. Population check: the helper itself is found. |
| G3 | 0b's `generated-schemas-match-sources.test.ts` (extended) | The generated `licence_class.py` and `ledger_record_types.py` match their sources. | A copy directory with a hand edit to `licence_class.py` (a seventh member added) makes `schemas:check --py-dir <copy>` exit 1 with a `changed:` line naming the file. The same for `ledger_record_types.py`. This is the prompt's "a hand edit to the generated licence enum fails the drift job". |
| G4 | 0d's `ledger-writes-only-through-the-ledger-package.test.ts` (extended) | Only the two seams write ledger tables. | New mutation case: with the `py/core/src/granivan_core/ledger/**` exclusion removed, the classifier reports `append.py`, `status.py` and `sealer/db_port.py`, so the Python population reaches the seam. A planted `"SELECT * FROM public.ledger_append($1…)"` in `py/core/src/granivan_core/testing/x.py` is flagged (the testing package is not the seam). |
| G5 | the quarantine guard over `tests/guards/lib/quarantine.ts` (extended, if O1 is yes) | Money-path tests are never quarantined (G51). | A quarantine entry for `py/core/tests/ledger/test_prepare.py` is refused. |

Python type checks (`pyright --strict`) and `ruff` cover the new code with no per-file
ignore in `granivan_core/ledger/`. The testing modules import `decimal` only through 0b2's
`decimals` module, so no `TID251` ignore is needed there either.

---

## 4. Hardening map (`phase-00:1502-1512`)

| Hardening item | Ticked by |
|---|---|
| A chain with records sealed from both languages passes both verifiers. | X1 (1,200 records, three phases), X2. |
| Both verifiers report the same first failing seq and code on every tampered fixture. | X10 (every `chain-fixtures.ts` builder, a page-boundary break, the golden chain); `test_verify_unit.py`. |
| The golden ledger fixture gives the same 20 hashes in both languages without a database, and in `ledger_append` in a database test. | `test_golden_chain.py`, `golden-chain.test.ts`, `golden-chain-sql.test.ts` (calls `ledger_record_hash`, the function `ledger_append` uses, C5). X1 also checks all three on 1,200 live rows. |
| The Python sealer refuses a spool line of the other binding. | `test_binding_db.py`, X6. |
| The Python Postgres driver's licence passes the allowlist or carries a recorded exception. | Fact row (2.7); the `audit` job's licence check (0a2) on every run. No exception needed: Apache-2.0. |
| A float in a Python payload is refused before sealing. | `test_prepare.py` (spy fs, zero writes), X2. |
| A Python kill between fsync and seal replays exactly once. | X4 (a) and (b). |
| The Python sealer keeps its own `ledger_status` rows; a stalled one reads UNWRITABLE while a TypeScript sealer's row on the same chain is fresh (OD-86). | X5; `test_status_db.py`; `test_sealer_unit.py` (`SEEN` on `system`). |
| The licence enum in Python is generated, and a hand edit fails the drift check. | `test_licence.py`; G3. |

Nothing is deferred.

---

## 5. Dependencies and pins

| Package | Where | Version | Licence | Source (read 2026-12-09) | Confidence |
|---|---|---|---|---|---|
| `asyncpg` | `granivan-core` dependencies (0c adds it; 0d2 only if 0c did not) | `0.32.0` | Apache-2.0 | P1 | high |
| `asyncpg-stubs` | root dev group (same rule) | `0.32.0` | BSD-3-Clause | P2 | high |
| `typing-extensions` | transitive, already locked | `4.16.0` | PSF-2.0 (to read from `uv.lock` metadata at implementation) | `uv.lock:800-801` (version) | high (version); licence to read |
| `pydantic` | unchanged | `2.14.4` | MIT (as locked by 0b; unchanged) | `py/core/pyproject.toml` | high |
| npm | none | — | — | 0d uses 0c's client; the cross-language tests use only `node:child_process` | high |

- The lockfile (`uv.lock`) is regenerated by whichever PR merges second (plan §2.1).
- Python 3.12 is required by `granivan-core`. asyncpg ships cp312 wheels for every platform
  the repository runs on (P1).
- psycopg is not used: `LGPL-3.0-only` (P3).

---

## 6. CI

- **No new job and no new required check.** The required checks stay, by name: `lint`,
  `typecheck`, `test-ts`, `test-py`, `roadmap`, `audit`, `schema-drift`, `required-checks`
  (`ci.yml:27-136`). After the PR, re-verify by name that each ran and succeeded.
- `test-ts`: the cross-language Jest tests need Python, which is already installed there
  (`ci.yml:71`), and Postgres 18.7, which 0c adds as a service
  (`postgres:18.7-trixie@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328`,
  `0c:1392`). Estimated added time: X1 under 60 s, X10 under 30 s (the 10,005-row insert is
  one multi-row statement), X4 and X5 under 20 s each, the rest under 10 s each. Total under
  3 min.
- `test-py`: Python unit tests under 10 s; database tests under 60 s. 0c gives `test-py` the
  Postgres service and `npm-install: 'true'` (`0c:1392`).
- `schema-drift`: checks the two generated files (G3).
- `audit`: `pip-audit` and the licence check cover asyncpg.
- Every job keeps `timeout-minutes: 10` (G50, `arch:1453`). If the measured `test-ts` time
  passes 7 minutes, split the cross-language directory into a Jest project of its own in the
  same job before touching the timeout.
- G51: the Python ledger tests are money-path tests if O1 is yes; none may be quarantined.

---

## 7. Port notes (inflect-compliance, read only)

The Python client mirrors granivan's own TS ledger of 0d. inflect is TypeScript and
contributes ideas only (`phase-00:118`).

| inflect file | Take, adapt or leave | Why |
|---|---|---|
| `src/lib/audit/verify.ts` | **Adapt (idea).** Take: recompute from stored columns only, never mutate a row, read in one total order. Leave: tenant enumeration, collecting many breaks (granivan reports the first per chain), the erasure tolerance (`collectPseudonymizationTolerances`, `verify.ts:22,224`), and the `"createdAt", "id"` order (`verify.ts:168`; granivan orders by `seq`). | A ledger record is never amended (§4.13). |
| `scripts/verify-audit-chain.ts` | **Leave.** It exits 2 on errors (`:51`, `:57`, `:249`) and 0 on success (`:65`). granivan uses 2 for a break and 1 for an error. | This clash is why `__main__.py` overrides argparse's usage exit. |
| `src/lib/audit/canonical-hash.ts` | **Leave the code; take the lesson.** The #5069 note (`:175`) is about hashing one form and storing another. | granivan hashes the stored text forms, length-prefixed, with microseconds; X1 compares three implementations on stored rows. |
| `src/lib/audit/audit-writer.ts` | **Leave** for Python. | The lock lives in `ledger_append`; the Python client only calls it. |
| `src/lib/audit/audit-outbox.ts` | **Take (idea).** A failed append is never dropped: `recorded: 'chain'` (`:119`), `recorded: 'queued'` (`:161`), `AuditNotRecordedError` (`:173`). | The Python sealer halts at a refused line and keeps the file. |
| `src/lib/audit/event-schema.ts` | **Adapt (idea): one schema per event type. Leave** `.passthrough()` (`:78`) and `z.record` (`:24-25`). | granivan schemas are strict and every field is required (2.12). |
| `tests/integration/audit-chain-stored-form-and-order.test.ts` | **Adapt (idea).** Every stored row re-hashes to its stored hash. | X1 checks every stored row against three implementations. |
| `tests/integration/audit-outbox-no-silent-drop.test.ts` | **Adapt (idea).** | `test_spool_sealer_db.py`'s halt-and-keep case. |
| `tests/guards/audit-chain-order-is-total.test.ts` | **Take (idea).** | The verifier orders by the qualified bigint `r.seq` (P8's text-alias trap). |
| `src/lib/audit/org-canonical-hash.ts`, `org-audit-writer.ts`, `erasure-record.ts` | **Leave.** | Reference only, as 0d says. |

The spool lock and log come from TauricResearch/TradingAgents, Apache-2.0 (`phase-00:121`),
by way of 0d. It was not read here (only RodnaPamet repositories may be read). If 0d copied
its code, the Python twin is a derivative too. In that case keep the SPDX header in
`spool/writer.py`, `spool/lock.py` and `spool/reader.py`, and name them in whatever notice
0d wrote (plan:382 notes there is no `THIRD_PARTY_LICENSES` yet). If 0d implemented it from
the description, write the Python version the same way. Depends on 0d as merged.

---

## 8. Risks and open questions

### 8.1 Owner decisions (each with a recommended answer)

| Id | Question | Recommended answer | Why it needs the owner |
|---|---|---|---|
| O1 | Should G51's money path (`arch:1456-1459`, and `MONEY_PATH` in `tests/guards/lib/quarantine.ts:4`) add `py/core/src/granivan_core/ledger/` and `py/core/tests/ledger/`? | **Yes.** The Python ledger seals into the same chain as `packages/ledger`, which is already on the list. A quarantined Python sealer test would hide a break in the shared record. | G51's list is the owner's text in §11. Until it is ruled, 0d2 leaves both unchanged, and the PR description says so. |

No other point needs the owner. OD-86 settles the status rows, OD-91 the passwords, OD-87
the secret rule.

### 8.2 Technical defaults (decided here, with the reason)

| Id | Default | Reason |
|---|---|---|
| T1 | Canonicalise before the schema, in both languages. | The prompt fixes `CANONICAL_VALUE_REFUSED` for a Python float. Agreement needs the same order in TS. |
| T2 | No new error code. `LEDGER_ARGUMENT_INVALID` / `NO_TRANSACTION` for a seal outside a transaction. | One fewer row in §6.3.1. The case is a programming error, not a state an operator reads. |
| T3 | The Python client is async only, on asyncpg. | 0c chose asyncpg, which is async only. A sync facade would add a second event-loop owner in product code. |
| T4 | The Python spool writer uses group commit through `asyncio.to_thread`. | It matches TS's acknowledgement rule (ack only after fsync) without blocking the loop. |
| T5 | The child sealer talks over stdin/stdout JSON lines. The password is a file path. | Python has no Node-style IPC channel. OD-91 forbids secrets in variables or argv. |
| T6 | `read_timeout_ms` is a required reader option in Python. | A hung read must become `READ_FAILED`. Recommend 0d add the same option for parity. |
| T7 | Python reuses 0d's two vector files and writes none of its own. | One author per vector set. |
| T8 | The golden chain is written by a stdlib-only script, not by `buildChain`. | Plan §5.6 says "derived independently". A fixture produced by TS would test TS against itself. The 0d spec says `buildChain`; this spec follows the plan. |
| T9 | The golden chain has one chain, `system`, 20 records. | Stored rows on an account chain would depend on 0c's account ids. Per-chain sequencing is covered by 0d's tests. |
| T10 | The no-optional rule (2.12) changes 0d's synthetic `n` to `.nullable()` in place at v1. | No production chain exists (rollback note). 0H, which seeds synthetic records, comes later. |
| T11 | Lock files use TS's camelCase keys. | The file is shared across languages; one form. |
| T12 | No console script; the CLI is `python -m granivan_core.ledger`. | The prompt names that form. |
| T13 | The Python status reader calls `public.ledger_writable` and does not re-implement the rule. | One rule, on the database clock (G3). |
| T14 | Agreement tests compare `{result, seq, code}`, not `detail`. | Detail wording is free per language; the verdict is not. |

### 8.3 Risks

| Risk | Control |
|---|---|
| The two verifiers disagree on one record (the prompt's named risk). | X1, X10, the golden fixture in three implementations, X7, X8. |
| A schema accepts in one language and refuses in the other (P6/P7). | The no-optional rule (2.12) with guard G1; X7. |
| A Python test child dials the network (G49 does not reach children). | `guarded_main.py` installs netguard first; guard G2. |
| A secret reaches a child through the environment. | The allowlist environment; `test_child_protocol.py`; 0c's literal guard. |
| An asyncpg default fills a missing connection argument from `PG*` (P8). | `connect_role` passes every argument; `test_child_protocol.py` checks no `PG*` in the child env. |
| `-I` hides the editable workspace install from the child. | The first PR run proves it. Fallback: pass `-s -E` instead of `-I`, keeping `-P`. |
| PG 18.7 differs from 16.15 on the probed points. | CI runs 18.7. All SQL uses only functions present in both. |
| macOS start tokens differ between languages. | Both use the same `ps` and `sysctl` strings. Not probed (no macOS). Development only (OD-32). |
| Flaky timing in X5 (stall). | Limits 1,500 ms against a 100 ms pass; polls up to 5 s; G51 forbids quarantine, so it must be made stable, not skipped. |

### 8.4 What could not run here

PostgreSQL 18.7 (no Docker daemon), Python 3.12 (3.13.18 only) and macOS. Every probe ran
on PG 16.15 and Python 3.13. CI runs the real versions.

### 8.5 Rollback plan and risk note (for the PR)

- Rollback: revert the PR. No production chain exists, and the Python client has no
  migration of its own. The only schema change is to the synthetic type's `n` field (T10)
  and the new generated table file, both reverted with the PR.
- Risk to state: the two verifiers disagreeing on one record. The golden fixture, the
  interleaved test and the tamper agreement test are the controls.
