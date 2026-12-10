# Step 0d2 design spec: Python ledger client and the cross-language chain

Status: draft for the implementer, written 2026-12-09. This revision (after the checker's
findings) replaces the draft of 21:29, kept at `prep2/history-0d2/0d2-spec.2129.md`; the
draft of 20:32 is kept at `prep2/history-0d2/0d2-spec.2032.md`. Line references to the 0c
and 0d specs are re-anchored to the revised files (`prep2/0c-spec.md` of 22:31 and
`prep2/0d-spec.md` of 22:33). The checker's findings that were rejected are listed, with
evidence, in the last section.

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
| `P9` … `P13` | probes run in this revision, listed in 1.3 |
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
| C2 | `ledger_append` is a SQL function taking the fields of Step 0d and computing `record_hash` inside the database | Not at `306a098`: `packages/ledger/src/index.ts:1` is a placeholder ("No product code yet"); no migration exists. **Depends on 0d as merged.** 0d designs `public.ledger_append(p_chain_id text, p_type text, p_schema_version integer, p_payload text, p_payload_refs text, p_spool_id text, p_lock_timeout_ms integer) RETURNS TABLE (seq bigint, record_hash text, written_at text, replayed boolean)`, SECURITY DEFINER, computing the hash in SQL (`0d:223-238`, `0d:380-425`). Check at implementation: `\df+ public.ledger_append` and its body. | `git -C /home/user/granivan-main-ro ls-files packages/ledger` (three files) | high (absence); medium (0d design) |
| C3 | The spool line format carries a line hash | Not at `306a098`. **Depends on 0d as merged.** 0d's line has `line_hash = contentId('granivan.ledger-spool-line/1', <object without line_hash>)` (`0d:658-700`). `py/core/src/granivan_core/content_id.py` already admits that domain (its regex), and refuses only `RESERVED_LEDGER_RECORD_KIND` (`content_id.py:24,40-43`). | read | high (core); medium (0d) |
| C4 | `readLedgerWritable` returns `WRITABLE`, `UNWRITABLE` or `UNKNOWN` | Not at `306a098`. **Depends on 0d as merged.** 0d: `type LedgerWritable = 'WRITABLE' \| 'UNWRITABLE' \| 'UNKNOWN'`, read through `public.ledger_writable(chain, process, seen_ms, unsealed_ms)` (`0d:1088-1160`). | read | medium |
| C5 | Item 6's stop rule: the hash is computed by a separate pure SQL function of the record fields | Not at `306a098`. **Depends on 0d as merged.** 0d designs `public.ledger_record_hash(…)`, `public.ledger_hash_field(text)` and `public.ledger_instant_text(timestamptz)` as pure functions with EXECUTE to the five roles (`0d:306`), and `ledger_append` calls `ledger_record_hash`. If the merged 0d inlines the hash instead, stop and report (prompt item 6). | read | medium |
| C6 | `canonical_json` exists in `py/core` and refuses float | Yes. `py/core/src/granivan_core/canonical_json.py`: `CANONICAL_VALUE_REFUSED` defined at :20, `CanonicalJsonError` at :37, float refused at :108-109, lone surrogate at :61, `parse_json` at :316, `MAX_CANONICAL_INTEGER` at :24. | read | high |
| C7 | The schema pipeline of Step 0b generates pydantic models | Yes, for one schema. `packages/core/scripts/schema-pipeline.ts` (`generate` :67, `check` :122, `compareDirs` :103) runs `datamodel-codegen` through `uv run --frozen --no-sync`. `packages/core/schemas/index.ts` lists only `pipeline-sample`. The licence enum and `ledger-synthetic` arrive with 0d (`0d:132-134`, `0d:1163-1180`). | read | high |
| C8 | `deploy/licence-allowlist.yaml` (Step 0a2) exists | No at `306a098`. **Depends on 0a2 as merged.** The 0a2 build in progress (not merged, read only on 2026-12-09) lists `MIT`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `ISC`, `0BSD`, `PSF-2.0` as `use: any` and `MPL-2.0` as `dependency-only`. The list matches `0b2:88`. | `cat /home/user/granivan-0a2/deploy/licence-allowlist.yaml` (read only) | medium |
| C9 | Step 0f's Python egress scanner exists | No. `py/core/src/granivan_core/egress_scan.py` is not in the tree (`git ls-files py/core`). It is planned at `plan:517`. See 2.9. | read | high |
| C10 | Step 0b2's `decimal.Decimal` with a fixed context, and the Python `Instant` | No at `306a098`. **Depends on 0b2 as merged.** 0b2 designs `granivan_core.decimals.Dec` (the only importer of `decimal`, `0b2:103,116`), and `Instant(epoch_micros: int)` with snake_case methods (`0b2:211`). Python `canonical_json` refuses `Decimal` (`0b2:1283`). | read | medium |
| C11 | The shared harness (real Postgres, roles) | No at `306a098`: `tests/py/` has only `netguard.py` and `test_network_guard.py`. **Depends on 0c as merged** (`0c:970-1200`). | `git ls-files tests/py` | high |
| C12 | The prompt's path `py/core/granivan_core/ledger` | As built the package uses a src layout: `py/core/src/granivan_core/`. Plan §5.6 adapts the path (`plan:423-451`). This spec uses `py/core/src/granivan_core/ledger/`. | `py/core/pyproject.toml`; `git ls-files py/core` | high |

### 1.2 Other facts as built that shape the design

| Fact | Evidence | Confidence | Effect |
|---|---|---|---|
| `granivan-core` requires `==3.12.*` and has one runtime dependency, `pydantic==2.14.4`. | `py/core/pyproject.toml` | high | asyncpg comes from 0c (2.10). |
| The root dev group pins `datamodel-code-generator==0.110.0`, `hypothesis==6.170.35`, `pip-audit==2.10.1`, `pytest==9.2.0`, `ruff==0.17.6`. | `pyproject.toml:7-14` | high | 0c adds `asyncpg-stubs==0.32.0` (`0c:96`). |
| pyright runs in strict mode over `py`, `tests/py` and `conftest.py`. | `pyproject.toml:37-43` | high | All new Python is strict-typed; asyncpg needs its stubs. |
| pytest uses `testpaths = ["py", "tests/py"]`, `pythonpath = ["tests/py"]` and importlib mode. | `pyproject.toml:46-49` | high | Tests go under `py/core/tests/ledger/` and are discovered there. |
| The root `conftest.py` imports `netguard` and calls `install()`. | `conftest.py:16-19` | high | In-process pytest code is guarded. A child process is not guarded unless it installs the guard itself (`plan:433`: "G49 does not reach child processes"; G49 itself, `arch:1448`, says nothing about children). See 2.5.2. |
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
| P6 | pydantic 2.14.4, strict model with hand-written fields: `tag: str \| None = None` accepts an explicit `null`. A nullable required field refuses absence. A float or int for a `str` field is refused (`string_type`). `strict` stays on after a child `model_config` override. **Superseded for constrained nullable fields by P9**, which ran the real pipeline. | `prep2/scripts-0d2/probe_pydantic_null.py`, venv `prep2/dl/venv-0d2b` (Python 3.13) | high (hand-written models only) |
| P7 | Zod 4.6.7: `z.string().optional()` refuses `null` (`invalid_type`). `.nullable()` refuses absence. In JSON Schema an optional field is left out of `required`; a nullable field stays in `required`. **The shape of a nullable field depends on its constraints:** a plain `z.string().nullable()` or `z.boolean().nullable()` emits `type: ["string","null"]`, but `z.int().min(0).nullable()` emits `anyOf: [{"type":"integer","minimum":0,"maximum":9007199254740991},{"type":"null"}]`, and `z.string().min(1).nullable()` emits `anyOf` too. The `anyOf` form is what makes datamodel-codegen emit a `RootModel` (P9). Optional vs nullable makes Python and TS disagree on `{"tag": null}` (2.12). | `node` over `/home/user/granivan/node_modules/zod` (read only), `prep2/scripts-0d2r/emit.mjs` (2026-12-09) | high |
| P9 | **The real pipeline coerces in a constrained nullable field.** The schema of P7 run through `datamodel-codegen` 0.110.0 with the exact `CODEGEN_ARGS` of `packages/core/scripts/schema-pipeline.ts:32-56` (`--base-class granivan_core.schema_base.GeneratedModel` included) emits `class N(RootModel[int])` and `class Sc(RootModel[str])`, which do not inherit `GeneratedModel`, and fields `n: N \| None`, `sc: Sc \| None`, `s: str \| None`, `b: bool \| None`. With pydantic 2.14.4 on Python 3.12.13, `{"n":"5"}` and `{"n":true}` validate to `5` and `1`; absence of `n` is refused (`missing`); a JSON `5` for `s` or `sc` is refused (`string_type`); `1` and `"true"` for `b` are refused (`bool_type`). `N.model_config` has no `strict`. `--collapse-root-models` does not change the output. | `prep2/scripts-0d2r/ls_out.py`, `rt_real.py`, run with `/home/user/granivan/.venv/bin/python -I` (3.12.13) | high |
| P10 | **Two fixes both close P9.** (a) Adding `--strict-types str int bool` to `CODEGEN_ARGS` emits `RootModel[StrictInt]` / `RootModel[StrictStr]` and `StrictStr`/`StrictBool` fields; `"5"` and `true` for `n` are then refused (`int_type`). (b) An emitter that writes `{"type":["integer","null"],"minimum":0,…}` instead of `anyOf` makes codegen emit `n: Annotated[int \| None, Field(ge=0, le=…)]` inline under the strict parent; `"5"` and `true` are refused. A walker over each class's `__pydantic_core_schema__` that flags an `int`, `str` or `bool` node with neither its own `strict` nor an enclosing model config `strict` flags `N`, `Sc` and the parent's `n`/`sc` in the P9 output, and nothing in (a), (b) or the committed `generated/pipeline_sample.py`. Fix (a) applied to the committed `pipeline-sample.schema.json` changes only `str`→`StrictStr` and `int`→`StrictInt` in the class bodies (before the pipeline's ruff pass), the golden sample still dumps to its vector bytes, and `"1"` and `true` for `count` are still refused. | `prep2/scripts-0d2r/ls_st.py`, `ls_ta.py`, `walk.py`, `ps_strict.py`, `ps_check.py` | high |
| P11 | pyright 1.1.414 strict reports `reportIncompatibleVariableOverride` when `LedgerDbError(LedgerError)` redeclares `code: str` over the base's `code: LedgerCode`. A base declaring `code: str`, with `LedgerError.__init__(code: LedgerCode, …)` and `LedgerDbError.__init__(failure_code: str, sqlstate: str \| None)`, reports 0 errors. | `/home/user/granivan/node_modules/.bin/pyright` over `prep2/check-0d2/probe/pyr/errs.py` (the checker's) and `prep2/scripts-0d2r/pyr/errs2.py` | high |
| P12 | Python 3.12.13 (`/home/user/granivan/.venv/bin/python3.12`): `-I` sets `sys.flags.safe_path` true (so `-I` implies `-P`), `isolated`, `ignore_environment` and `no_user_site`, and `import granivan_core` still works through the venv's editable `granivan_core.pth`. The asyncpg probe of P5 re-run on 3.12.13 with asyncpg 0.32.0 (venv `prep2/dl/venv-0d2r312`) against PG 16.15 printed the same results as on 3.13 (`prep2/scripts-0d2r/p5_312.out`). | commands above, 2026-12-09 | high |
| P13 | In a plpgsql function that calls `public.ledger_record_hash(…)` (0d's SQL, `prep2/probe-0d2b/hash0d.sql`): `pg_depend` holds **0** rows from the caller to `ledger_record_hash`; `pg_get_functiondef` of the caller contains `public.ledger_record_hash(`; after `CREATE OR REPLACE` of `ledger_record_hash` with a body returning 64 `f`s, the caller returns the new value in the same session and in a new one. | `prep2/scripts-0d2r/dep.sql`, PG 16.15 cluster `prep2/pgprobe-0d2r/` (port 55471, stopped after) | high (16.15) |
| P8 | Earlier probes today: netguard refuses asyncpg dials to `192.0.2.1` and `db.example.invalid`. asyncpg reads `PGSSLMODE`, `PGDATABASE` and `PGPASSWORD` for missing arguments. 1,000 interleaved appends from Node and asyncpg were gap-free. Two prototype verifiers agreed on tampered chains. The text-alias `ORDER BY` trap gives a false `LEDGER_SEQ_GAP` at seq 10. A 100,000-record verify takes about 0.65 s in each language. `canonical_json` over 100,000 payloads takes 2.02 s. | `prep2/scripts-0d2/` (20:16-20:27 runs) | high (PG 16.15) |

What could not run here: PostgreSQL 18.7 (no Docker daemon) and macOS. Python 3.12.13 is
available in the repository's venv; P9-P12 ran on it. The PR's CI runs 18.7, 3.12 and Linux.

### 1.4 0d revisions since this spec's 21:29 draft, which 0d2 mirrors

The 0d spec was revised at 22:33. Depends on 0d as merged; each point is re-read at
implementation.

| 0d revision | Where | 0d2's twin |
|---|---|---|
| Lock files are `lock.<kind>.<pid>.<startToken>.<pidNsInode>`, content `{bootId, host, kind, pid, pidNs, processName, startToken}`; liveness is judged by boot id, then PID namespace, then host. | `0d:776-800` | 2.1.5 (lock bullet). |
| The reader's reasons add `NOT_OWNER` (a row bound to another LOGIN role). | `0d:1129-1141` | 2.3. |
| The child handle adds `reportSpoolHealth`; a refused flush makes the sealer write `FAILURE LEDGER_SPOOL_UNWRITABLE` on every owned row until the writer reports `OK`. | `0d:750-760`, `0d:963` | 2.1.7 (child) and the writer's `on_spool_health` option. |
| The verify CLI adds a tail cross-check against `max(ledger_status.last_sealed_seq)`, reported as `LEDGER_SEQ_GAP` / `TAIL_BELOW_STATUS` beside `verifyChain`. | `0d:1289-1297` | 2.2 (CLI). |
| `prepareRecord` still checks the schema before canonicalising, and `ledger-synthetic`'s `n` is still `.optional()`. | `0d:1344-1355` | Requests R1 and R2 below. |

### 1.5 Requests to the 0d spec (settle before 0d is built)

0d2 should cite 0d, not override it. These points are 0d's to state. If 0d merges without
one of them, 0d2's PR makes the change and its description says so.

| Id | Request | Why |
|---|---|---|
| R1 | `prepareRecord` canonicalises before it parses the schema (T1). | The prompt fixes `CANONICAL_VALUE_REFUSED` for a Python float (`phase-00:1495`); the two languages must refuse with the same code. |
| R2 | `ledger-synthetic`'s `n` is `z.int().min(0).nullable()`, and every ledger payload schema follows the no-optional rule (2.12, T10). | P6, P7, P9. |
| R3 | Delete the sentence "its 20-record `evals/ledger/chain-v1.jsonl` is produced by `buildChain`" (`0d:1568-1569`). The fixture is 0d2's (prompt item 6), written by a stdlib script (2.6, T8). | Plan §5.6: "derived independently" (`plan:423-451`). |
| R4 | No client-side read timeout in either reader (T6 revised). Both readers' connections carry the server-side `transaction_timeout` that 0c's client options set (`0c:247-249`, `0c:267-268`), so a hung read ends in an error and `READ_FAILED`. If 0d adds a client-side `readTimeoutMs` instead, 0d2 adds `read_timeout_ms` with the same meaning. | One rule in both languages. |
| R5 | The sealer's start check reads `database_binding` (`0d:900-903`), but 0c grants no role SELECT on it until 0e (`0c:589`, `0c:1304`), and 0c's `database-binding.test.ts` asserts every role is refused (`0c:1495`). 0d must grant SELECT on `database_binding` to the five ledger roles (and change that 0c test), or read the binding through a function on its `SECURITY_DEFINER_FUNCTIONS` list. | Otherwise every sealer start, TS and Python, fails `42501` before any binding comparison. 0d2's binding tests (3.2, X6) depend on it. |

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
`0c:1187`).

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
    code: str                  # a LedgerCode; on LedgerDbError "DB_<SQLSTATE>" or "DB_CONNECTION"
    detail: str | None; spool_id: str | None                     # str(e) == f"{code}: …"
    def __init__(self, code: LedgerCode, detail: str | None = None, spool_id: str | None = None) -> None: ...
class LedgerDbError(LedgerError):
    sqlstate: str | None
    def __init__(self, failure_code: str, sqlstate: str | None) -> None: ...
```

- The set is 0d's set exactly (`0d:1462-1500`). **0d2 adds no new code.** The draft of
  20:32 proposed `LEDGER_TRANSACTION_REQUIRED`. It is dropped. A call to
  `seal_in_transaction` outside a transaction is `LEDGER_ARGUMENT_INVALID`, detail
  `NO_TRANSACTION`.
- `LedgerDbError` mirrors 0d's TS class. Its `code` holds `DB_<SQLSTATE>` or
  `DB_CONNECTION`, the strings 0d writes to `ledger_status.failure_code`. So the attribute
  is declared once, on the base, as `str`. Only the constructors differ: `LedgerError`
  takes a `LedgerCode`, `LedgerDbError` takes the failure string and the SQLSTATE. A
  subclass must not redeclare `code` with another type: pyright strict refuses it
  (`reportIncompatibleVariableOverride`, P11). The `ledger/` package passes pyright strict
  with no per-file ignore (P11 shows the shape above does).
- `CANONICAL_VALUE_REFUSED` is core's code (defined at `canonical_json.py:20`; the exception
  class `CanonicalJsonError` is at `:37`). It passes through unchanged. It is not re-wrapped.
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
(`0d:1344-1351`), so in TS a non-integer number gets `LEDGER_PAYLOAD_SCHEMA_INVALID` where
Python gets `CANONICAL_VALUE_REFUSED`. The prompt fixes Python's code ("a float in a Python
payload is refused with CANONICAL_VALUE_REFUSED", `phase-00:1495`). Technical default T1
(8.2): both languages canonicalise first. This is request R1 to 0d (1.5); the revised 0d
spec still parses the schema first. If 0d merges with the schema first, 0d2's PR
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
  does (`0d:1361-1385`). It first checks `conn.is_in_transaction()` (P5). If false, it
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
- Error mapping (`db.py`, `ledger_error_of(exc)`), mirroring `0d:930-945`:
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
`packages/ledger` (`LEDGER_RECORD_TYPES`, `0d:1331`). The pipeline emits models per schema,
but nothing tells Python which `(type, version)` maps to which model. 0d2 adds one source
table:

```ts
// packages/core/schemas/ledger-record-types.ts
export const LEDGER_RECORD_TYPE_TABLE = [
  { type: 'ledger-synthetic', schemaVersion: 1, schema: 'ledger-synthetic' },
] as const satisfies readonly { type: string; schemaVersion: number; schema: keyof typeof SCHEMAS }[];
```

- **`keyof typeof SCHEMAS` is only a check once `SCHEMAS` has literal keys.** At `306a098`
  `packages/core/schemas/index.ts` declares `export const SCHEMAS: Readonly<Record<string,
  z.ZodType>> = {…}`, so `keyof typeof SCHEMAS` is `string` and an unknown name compiles.
  0d2 changes the declaration to `export const SCHEMAS = { … } as const satisfies
  Readonly<Record<string, z.ZodType>>;`. `Object.entries(SCHEMAS)` in `schema-pipeline.ts`
  (`generate`, :67) keeps working. A type test in `ledger-record-types.test.ts` holds a
  `// @ts-expect-error` on a table entry naming `'no-such-schema'`, so a later widening of
  `SCHEMAS` back to `Record<string, …>` fails `typecheck`. The pipeline also throws when an
  entry names a schema `SCHEMAS` lacks, and a unit test feeds it such a table.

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
  bytes), `registry`, `on_spool_health` (the callback that reports `UNWRITABLE` after a
  refused flush and `OK` after the next good one, as 0d's `onSpoolHealth`, `0d:750-760`);
  plus optional `fs`, `process_info`, `on_accepted`. A missing or invalid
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
  `after_fsync`, `before_dir_fsync`. All four fire before any future resolves, so a kill at
  any of them leaves the line **unacknowledged**. A kill after an acknowledgement is a
  point of the crash child, not of `SpoolFs` (3.3, X4).
- Lock (`lock.py`, create-then-list, 0d 2.4.5 as revised, `0d:776-800`; depends on 0d as
  merged): the file is `lock.<kind>.<pid>.<start_token>.<pid_ns_inode>`, with content
  `canonical_json_text({"bootId","host","kind","pid","pidNs","processName","startToken"})`.
  The keys are the TS camelCase names, because the file is shared across languages. `pid`
  is a JSON integer; `pidNs` is `os.readlink("/proc/self/ns/pid")` (the constant `macos` on
  macOS); `host` is `socket.gethostname()`. A holder is judged in 0d's order: another
  `bootId` is dead; the same `pidNs` is alive when `os.kill(pid, 0)` succeeds or raises
  `PermissionError` and its current start token equals the recorded one
  (`ProcessLookupError` or another token is dead); another `pidNs` on the same `host` is
  dead; another `pidNs` on another `host` is alive. Dead: the file is removed and the
  event `spool.stale_lock_removed` is emitted. Alive: the caller removes its own file and
  fails with `LEDGER_SPOOL_LOCKED`, with the holder's `host` and `pid` in the detail.
- `process_info.py`:
  - Linux `start_token(pid)` is field 22 of `/proc/<pid>/stat`, parsed after the last `)`,
    as decimal ASCII. `boot_id` is `/proc/sys/kernel/random/boot_id`, stripped.
  - macOS runs `ps -o lstart= -p <pid>` and `sysctl -n kern.boottime` with
    `env={"LC_ALL": "C", "PATH": "/bin:/usr/bin:/usr/sbin"}`, whitespace collapsed to single
    spaces. These are the same token strings as 0d's TS. Not probed (no macOS); the
    cross-language lock test (3.3, X3) proves agreement on Linux.

#### 2.1.6 Shared spool-line vectors

Python reads 0d's `evals/ledger/spool-line-v1.json` (`0d:1536-1540`). It does not write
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
| binding check at start | `SELECT pg_catalog.current_database() AS db, b.binding FROM public.database_binding b` (depends on 0d granting the read, request R5) |

- Every instant goes in as text through `$n::text::timestamptz`. Binding a `str` directly
  to `timestamptz` fails (P5).
- `database_binding.binding` holds `'PAPER'` or `'LIVE'` (`0c:562`). The spool holds
  `paper` or `live`. The comparison maps through one function, `binding_of_db_value`. A
  mismatch of either value is `LEDGER_SPOOL_BINDING_MISMATCH` at `start()`. Mirror 0d's TS
  mapping as merged. Under 0c's grants no role may read `database_binding` (`0c:589`); the
  check works only once 0d grants it (R5). A `42501` on this read is not a binding
  mismatch: it is a `LedgerDbError("DB_42501")`, and `start()` fails with it.
- A pass, the error classes (terminal halts; retryable backs off at `pass_interval_ms ×
  2^n`, capped at `16 × pass_interval_ms`, and retries the same line), the HALTED state,
  `SEEN` on every owned row at pass end (always including `system`), and deletion of
  closed, fully sealed files all follow 0d 2.4.6-2.4.7 exactly. The classification table is
  one Python dict that mirrors `0d:938-942`. A unit test walks it.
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
    def report_spool_health(self, state: Literal["OK", "UNWRITABLE"]) -> None: ...  # coalesced, latest wins
async def start_sealer_child(options: SealerChildOptions, on_event: Callable[[SealerEvent], None]) -> SealerChildHandle: ...
```

- It starts `asyncio.create_subprocess_exec(*argv, stdin=PIPE, stdout=PIPE, stderr=None,
  env=child_env)`, where `argv = [sys.executable, "-I", "-m",
  "granivan_core.ledger.sealer.child_main"]`. `argv[0]` is the absolute path of the running
  interpreter, so no `PATH` lookup happens and no `uv` is involved.
- `child_env` is exactly `{"LANG": "C.UTF-8"}`. The child needs nothing else: the
  interpreter path is absolute; `-I` ignores every `PYTHON*` variable anyway (P12); the
  macOS `ProcessInfo` passes its own `PATH` to `ps` and `sysctl` (2.1.5); `connect_role`
  passes every connection argument, so no `PG*` variable is wanted (P8). When tests pass
  `python_argv` (below), the parent adds `GRANIVAN_TEST_DB_HOST` if it is set in its own
  environment, because `tests/py/netguard.py` reads it (`netguard.py:30-31`), and nothing
  else. `test_child_protocol.py` asserts both key sets exactly.
- `SealerChildOptions` holds the sealer options minus the injected parts, plus `db`:
  `{host, port, database, role_base, password_file, connect_timeout_ms,
  lock_wait_timeout_ms, transaction_timeout_ms}` (the arguments of `connect_role`, 2.10),
  and `owner`:
  `{"startToken": <the parent's own start token>}`. The options go as one canonical JSON
  line on stdin. **The password never goes in argv, the environment or stdin. Only the file
  path does** (OD-91). The child reads the file.
- **The child's owner is its parent**, the same rule as TS (`0d:984`: `owner = { pid:
  process.ppid, startToken }` from the message). The child builds `SpoolOwner(pid=
  os.getppid(), start_token=<from the options line>)` and never takes a pid from the
  message. The sealer then checks that the owner lock
  `lock.owner.<ppid>.<start_token>.<pid_ns_inode>` exists and is alive (2.1.5); if not, it
  refuses to start with `LEDGER_SPOOL_NOT_OWNED`. The child shares its parent's PID
  namespace, so `os.getppid()` names the parent as the lock records it. A test starts a
  child whose options carry another start token than the parent's lock and expects a
  non-zero exit with `LEDGER_SPOOL_NOT_OWNED` in its last event line (3.1,
  `test_child_protocol.py`). The exit code of a refused start is whatever 0d's TS child uses
  as merged (`0d:988-989` names 0, 3 and "other" only).
- The parent keeps stdin open as the control channel. Two messages, each one line:
  `"w\n"` (wake) and `"h OK\n"` / `"h UNWRITABLE\n"` (spool health, 0d's
  `reportSpoolHealth`). `wake()` and `report_spool_health()` only set flags (pending wake;
  latest health). One background task owns stdin: when the transport's write buffer is
  empty (`get_write_buffer_size() == 0`) it writes the latest pending health, then a
  pending wake, and clears the flags. So a SIGSTOPped child cannot make the parent buffer
  without bound, the latest health state is never lost behind an older one, and the
  parent's spool writer never waits on the child.
- The child writes each event as one canonical JSON line on stdout. The parent parses each
  line with `parse_json` and drops none.
- On SIGTERM, or on stdin EOF (parent gone), the child runs `stop()` and exits 0. A halt
  exits 3, with the halt code in its last event line. Any other exit is a crash. 0d2 does
  not restart a crashed child; 0e/0f decide the policy, as in TS.
- `start_sealer_child` takes a keyword-only `python_argv: Sequence[str] | None` used only by
  tests, which pass the guarded entry (2.5.2). A unit test asserts that no module under
  `granivan_core/` other than the testing package passes it.
- Editable installs: `-I` drops `PYTHONPATH`, the user site and the script directory
  (`-I` implies `-P` on 3.12), but not the venv's site-packages `.pth` files, so the
  workspace package still imports. Probed on 3.12.13 (P12).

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

- **The SQL is TS's, character for character** (`0d:1262-1268`), with `$n` placeholders:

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
- Checks per row, in TS's fixed order (`0d:1275-1283`):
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

- The flags are the same as TS's `granivan-ledger verify` (`0d:1302-1305`), and all are
  required (G12).
- The binding comes from the database name by 0c's rules. The LOGIN role is
  `<role>_<binding>`. The password is read from the file (OD-91).
- `connect_role` passes every asyncpg argument explicitly (`host`, `port`, `user`,
  `password`, `database`, `ssl`, `timeout`), so no `PG*` variable can fill a gap (P8).
- Output is one JSON line per chain, the same objects as TS: `{"chain":…, "result":"OK",
  "records":"123"}` or `{"chain":…, "result":"BREAK", "seq":"17", "code":…, "detail":…}`,
  written with `canonical_json_text`. Tests compare parsed objects without `detail`, so key
  order and detail wording do not matter.
- The tail cross-check of the revised 0d CLI (`0d:1289-1297`) is mirrored: before
  `verify_chain` reads `max_seq`, the CLI reads `max(s.last_sealed_seq)` over the chain's
  `ledger_status` rows; a value above `max_seq` is reported as `LEDGER_SEQ_GAP`, detail
  `TAIL_BELOW_STATUS …`, at `max_seq + 1`, beside `verify_chain`'s own result and never
  instead of it. `verify_chain` itself is unchanged, so the two verifiers still compare
  like for like (X10 inserts no status rows, so the check is inert there).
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
                               "NO_ROW", "NOT_OWNER", "LIMIT_INVALID", "READ_FAILED"]
@dataclass(frozen=True, slots=True)
class LedgerWritableReading:  verdict: LedgerWritable; reason: LedgerWritableReason
class LedgerWritableReader:
    def __init__(self, *, connect: Callable[[], Awaitable[asyncpg.Connection]], process_name: str,
                 sealer_seen_limit_ms: int, oldest_unsealed_limit_ms: int) -> None: ...
    async def read(self, chain_id: str) -> LedgerWritableReading: ...
    async def read_ledger_writable(self, chain_id: str) -> LedgerWritable: ...
def is_ledger_writable(v: LedgerWritable) -> bool: ...        # True only for "WRITABLE"
```

- `read` runs `SELECT w.verdict, w.reason FROM public.ledger_writable($1::text, $2::text,
  $3::integer, $4::integer) w`. It does not
  re-implement 0d's rule (`0d:1088-1137`): the database decides, on its own clock (G3).
- Any exception, a timeout, a closed connection, or a result that is not one row with a
  known verdict and reason gives `UNKNOWN` / `READ_FAILED`. `is_ledger_writable("UNKNOWN")`
  is false: the prompt's "UNKNOWN treated as UNWRITABLE by the exported helper".
- `process_name` is the calling process's own (OD-86). A Python service's readyz (0e/0f)
  calls `read_ledger_writable("system")`.
- Both limits are required, with no default (G12), as in TS (`0d:1143-1147`). There is no
  client-side read timeout, as in TS (T6, request R4): `connect` must return a connection
  from `connect_role` (2.10), which sets the server-side `transaction_timeout` the way 0c's
  TS client does, so a hung read ends in an error and `READ_FAILED`. A unit test feeds a
  `connect` whose query raises an `asyncpg.PostgresError` (the class a server-side timeout
  raises; its exact SQLSTATE on 18.7 is read at implementation) and one whose connection is
  closed, and expects `READ_FAILED` for both.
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
  NOTHING` and returns the hash. The table CHECK re-proves the hash (`0d:1196`).
- `get` selects `bytes`, re-hashes them, and compares with the stored hash. On a mismatch it
  raises the same code as TS's `get` as merged.
- A licence outside `LICENCE_CLASSES` is `LEDGER_LICENCE_UNKNOWN`. Bytes over the cap, or a
  bad sha256 pattern, are `LEDGER_ARGUMENT_INVALID`. A database refusal is
  `LedgerDbError("DB_42501")` for a role without grants (worker, model_read and others,
  `0d:1226-1236`).
- **The licence enum is generated, not written by hand.** `licence.py` reads
  `LICENCE_CLASSES = get_args(<generated RootModel>.model_fields["root"].annotation)` from
  `granivan_core/generated/licence_class.py`, which the pipeline emits from 0d's
  `packages/core/schemas/licence-class.ts` (`0d:1163-1180`). It holds no literal list. A test
  asserts it is the generated tuple (3.1). A hand edit to the generated file fails
  `schemas:check` in `schema-drift` (3.4, G3 guard).

### 2.5 Item 5: the cross-language chain test

#### 2.5.1 Test shape (`packages/ledger/tests/cross-language/interleaved-chain.test.ts`)

All 1,200 records go onto the one chain `system` of one PAPER test database, built by 0c's
harness. There are three phases:

| Phase | Records | Shape |
|---|---|---|
| A, strict alternation | 400 | TS seals one with `sealInTransaction`, then the Python driver child seals one with `seal_in_transaction`; repeat. The test asserts the stored `seq` order alternates TS/Python exactly (by `spool_id`, which each side reports). |
| B, contention | 600 | Two TS connections and two Python connections (two asyncpg connections in one driver child) each seal 150 records concurrently, `lock_timeout_ms` 10000. **Start barrier:** the driver child is already running from phase A; the test sends it `prepare_concurrent` (open both connections, prepare the 300 records, reply `ready`), opens its own two connections and prepares its 300 records, then sends `go` and starts its own two loops in the same tick. Neither side does any set-up after `go`. Each of the four loops seals one record per iteration with no pause. The test asserts seq 401..1000 has no gap, each `spool_id` appears once, and the origin switches at least 20 times (proof of real interleaving). If the switch count is ever below 20, the fix is to the schedule (for example each loop waits for the other language's previous `seq` before every tenth append), never a retry or a quarantine (G51). |
| C, spools | 200 | A TS spool writer with an in-process TS sealer (process `xl-ts`) and a Python spool writer with a Python child sealer (process `xl-py`) each seal 100 records concurrently. |

Then:

- `verifyChain` (TS, in process) and `python -m granivan_core.ledger verify --chain system`
  (child) both return OK with the same record count (1,200) and the same last hash.
- For every stored row, three hashes agree: TS `recordHash`, Python `record_hash` (the
  driver child's `hash` command over all rows) and `SELECT public.ledger_record_hash(...)`.
  The prompt's "three implementations" is checked on live rows, not only on the golden file.

Runtime: P8 measured 1,000 appends at well under a minute on PG 16.15. Child start-up
through `uv run` is about 1 s; it happens once, before phase A, and is outside every
phase's interleaving window. The test's budget is 60 s (section 6).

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
  run_name="__main__", alter_sys=True)`. `-I` implies `-P` on 3.12.13 (P12), so the
  script's directory is not on `sys.path`; loading `netguard.py` by path is required.
- `pythonChildEnv` is an **allowlist**: `PATH`, `HOME`, `TMPDIR`, `TZ`, `UV_CACHE_DIR`,
  `UV_PYTHON_INSTALL_DIR` and `GRANIVAN_TEST_DB_HOST` (netguard's loopback host), when set.
  It also sets `LANG=C.UTF-8`. Nothing else passes. 0c's guard forbids naming the
  privileged variables outside its allowed files (`0c:974-990, 0c:1194-1200`), so the helper names none of
  them. It names only what it keeps.
- The database password reaches a child only as a path into 0c's `roleSecretsDir`
  (`db-<base>-<binding>`, OD-91), passed in the JSON on stdin or as `--password-file`. It is
  never a variable.
- `granivan_core.testing.ledger_driver` is the driver child. It reads newline-delimited JSON
  commands on stdin and writes one JSON reply per command on stdout. Commands: `connect`
  (names the role base, 3.0), `seal`, `prepare_concurrent` and `go` (X1 phase B), `prepare`
  (no database), `hash` (no database), `verify`, `constants`, `blob_put`, `blob_get`,
  `blob_has`, `exit`.
- **The driver's decoder is not `parse_json`.** Core's `parse_json` refuses a float and an
  integer above `MAX_CANONICAL_INTEGER` with `CANONICAL_VALUE_REFUSED`
  (`canonical_json.py:24`, `:108`, `:316`). Used on the transport, it would refuse those
  inputs before `prepare_record` ran, and X2/X7 would pass with `prepare_record`'s own
  checks removed. The driver decodes each command with stdlib
  `json.loads(line, object_pairs_hook=<refuse duplicate keys>, parse_constant=<refuse
  NaN/Infinity>)`, which turns `1.5` into a Python `float` and `9007199254740993` into an
  `int`, and passes them through unchanged. A line the decoder refuses gets the reply
  `{"ok": false, "stage": "transport", "code": "DRIVER_TRANSPORT_INVALID"}`; that code is
  the driver's, test-only, and not a `LedgerCode`.
- Every refusal reply names its stage: `"stage": "prepare"` when `prepare_record` raised
  (with the raised code), `"stage": "db"` for a database error, `"stage": "transport"`
  above. X2 and X7 assert `stage == "prepare"` for every refusal they expect.
  `py/core/tests/ledger/test_ledger_driver.py` asserts that the decoder hands
  `prepare_record` a `float` for `1.5` and an `int` for `2**53 + 1` (a spy registry
  records what reached it), so the transport cannot pre-refuse.
- **Mutation check (run once, result in the PR description):** replace step 2 of
  `prepare_record` (2.1.2) with `json.dumps(payload, sort_keys=True)`; X7's float and
  large-integer cases must then fail (Python no longer refuses, or refuses at another
  stage), and X2's float case must fail. Revert. If any of those cases still passes, the
  stage assertion is not reaching `prepare_record` and the PR stops.
- Guard G2 (3.4) keeps any other spawn of `uv` or `python` out of TS tests.

#### 2.5.3 The float/decimal fixture (`decimal-forms.test.ts`)

The Python driver seals a `ledger-synthetic` record. Its `note` is built from 0b2's `Dec`:

0b2's Python `Dec` has no arithmetic operators, only methods (`plus`, `round_to(scale, *,
mode)`, `to_string`, …; `0b2:333-345`). Depends on 0b2 as merged.

- `Dec.parse("0.1").plus(Dec.parse("0.2")).to_string()` gives `"0.3"`. Float arithmetic
  gives `0.30000000000000004`.
- `Dec.parse("2.675").round_to(2, mode=RoundingMode.HALF_UP).to_string()` gives `"2.68"`.
  Float formatting gives `2.67` (`0b2:68`, F13).
- `Dec.parse("1.005").round_to(2, mode=RoundingMode.HALF_UP).to_string()` gives `"1.01"`,
  where float formatting gives `1.00`.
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
- **Every row satisfies `ledger_record`'s CHECKs** (`0d:191-205`): `chain_id` is `system`;
  each `spool_id` is a fixed, distinct lowercase UUID v4 (version nibble `4`, variant
  nibble in `[89ab]`), written as literals in the author script; `type` matches the type
  pattern; `schema_version >= 1`; both hashes are 64 lowercase hex. `test_golden_chain.py`
  asserts each pattern on the file, so a fixture that would fail on insert fails in the
  unit test first. `spool_id` is UNIQUE across the table (`0d:204`), so every test that
  inserts the fixture does it in its own scratch database (0c's `t.scratchDatabase`), as
  0d's `tamper-detect.test.ts` does (`0d:1645`).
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
  (`plan:423-451`). It is not 0d's `buildChain` (`0d:1563-1569`), which would make the fixture a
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
    inserted as stored rows with 0c's `withSuperuserForTamperTest`, in a scratch database
    of their own, and both verifiers return OK on them.
  - `ledger_append` uses the function, not a copy
    (`packages/ledger/tests/tamper/append-calls-record-hash.test.ts`, the prompt's "and in
    `ledger_append` in a database test", `phase-00:1506`). In a scratch database, as the
    owner (`t.migrator`), the test `CREATE OR REPLACE`s `public.ledger_record_hash` with a
    body that returns 64 `f`s, appends one record through `ledger_append` as `worker`, and
    asserts the stored `record_hash` is 64 `f`s; it then restores the real body and
    asserts the next append's hash equals TS `recordHash` of its stored fields. An inlined
    copy of the hash in `ledger_append` fails the first assertion. P13 shows this works
    for a plpgsql caller, in the same session and a new one. A `pg_depend` check cannot
    replace it: a plpgsql body records no dependency on the functions it calls (P13; 0d's
    F30, `0d:120`). The test also asserts that `pg_get_functiondef` of `ledger_append`
    contains `public.ledger_record_hash(`, as a cheaper second signal.

### 2.7 Item 7: the driver licence fact

- The driver is **asyncpg 0.32.0**, `Apache-2.0` (P1). The licence is on the allowlist as
  `use: any` (C8), so no exception is needed. Its stubs, asyncpg-stubs 0.32.0, are
  `BSD-3-Clause` (P2), also allowed. psycopg 3 is `LGPL-3.0-only` (P3), which is why it was
  not chosen. 0c chose asyncpg (plan Q9).
- The fact is **its own dated file**, `docs/facts/<date>-python-postgres-driver-licence.md`
  (`plan:440`), with `<date>` the day it is written. Plan §7: "one fact per dated file, with
  an id whose prefix an existing group founded" (`plan:682`). The prefix is `CI`. The id is
  whatever `node scripts/roadmap/build-facts.mjs --next CI` prints at implementation; this
  spec does not guess it, because other steps take CI ids before 0d2 (at `306a098`,
  `docs/facts/2026-12-09-ci-wall-time-first-reading.md` already holds `CI-3`). The file
  follows that one's shape (`Statement`, `Confidence`, `Source`, `Measured`, `Binds`).
  Proposed statement: "asyncpg 0.32.0 declares `license_expression` `Apache-2.0` on PyPI;
  asyncpg-stubs 0.32.0 declares `BSD-3-Clause`; psycopg 3.3.10 declares `LGPL-3.0-only`."
  Source `https://pypi.org/pypi/<name>/<version>/json`, read on that day. Confidence high.
  Binds 0c, 0d2. `docs/roadmap/01-facts.md` is regenerated in the same PR (the `roadmap` job
  checks it, `plan:682`).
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
  dev group (`0c:96`, `0c:96`). 0d2 adds neither if 0c merged them. Otherwise 0d2 adds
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
  role_base, binding, password_file, ssl, connect_timeout_ms, lock_wait_timeout_ms,
  transaction_timeout_ms)`. Every parameter is required and passed to `asyncpg.connect`
  explicitly (P8). The last two mirror 0c's TS `DbClientOptions` (`0c:247-249`): they go in
  `server_settings` as `lock_timeout` and `transaction_timeout` (the latter as
  `transaction_timeout_ms + 1000`, as 0c's TS client sets it, `0c:267-268`), with 0c's
  rule `lock_wait_timeout_ms < transaction_timeout_ms`. `transaction_timeout` exists from
  PostgreSQL 17, so it was not probed here (16.15); CI runs 18.7. The SSL policy mirrors
  0c's TS `DbClientOptions` as merged.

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
default.** Absence is written as `.nullable()`. Enforced by guard G1 (3.4) over the emitted
JSON Schemas. Consequence for 0d: its synthetic `n: z.int().min(0).optional()` (`0d:1355`)
becomes `n: z.int().min(0).nullable()` (request R2). No production chain exists, so v1
changes in place (8.2 T10).

**`.nullable()` alone does not make the two languages agree.** Zod emits a constrained
nullable field as `anyOf: [{…constraints…}, {"type": "null"}]` (P7). From that shape
datamodel-codegen, with the pipeline's own arguments, emits a `RootModel` class for the
non-null branch, and a `RootModel` does not inherit `GeneratedModel`, so it is not strict
(P9). Pydantic then accepts `"5"` and `true` for `n` as `5` and `1`, where Zod refuses
both. Python would refuse later, at step 4 (`LEDGER_PAYLOAD_NOT_CANONICAL`, because the
dump differs from the input), while TS refuses with `LEDGER_PAYLOAD_SCHEMA_INVALID`: the
same input, two codes. So 0d2 also makes every generated model strict at every node:

- **Fix (T15):** add `--strict-types str int bool` to `CODEGEN_ARGS` in
  `packages/core/scripts/schema-pipeline.ts`. P10(a) shows it emits
  `RootModel[StrictInt]`/`RootModel[StrictStr]` and `StrictStr`/`StrictBool` fields, and
  that `"5"` and `true` are then refused. It leaves the emitted JSON Schema untouched, so
  the Swift-mappability guard is not affected. Every generated file is regenerated in the
  same PR (`generated/pipeline_sample.py` changes `str` to `StrictStr`), and
  `schemas:check` proves the committed files match. `float` is not listed: no schema emits
  one. The alternative, P10(b) (the emitter folds `anyOf: [X, {type: null}]` into a type
  array), also works, but it changes every emitted JSON Schema and the Swift guard's
  input, so it is not chosen.
- **Test:** `py/core/tests/test_generated_models_strict.py` imports every module under
  `granivan_core/generated/`, takes every `pydantic.BaseModel` subclass defined there,
  `RootModel`s included, and walks its `__pydantic_core_schema__`. Every `int`, `str` and
  `bool` node must carry `strict: true` or sit inside a `model` node whose `config` has
  `strict: true`. P10 shows this walker flags the P9 output and passes the fixed output.
  Planted failure (G35/G36): the test's own fixture module, written at run time, holds a
  `class N(RootModel[int])` without strict types, and the walker must flag it.
- **Cross-language cases:** X7 adds "string `"5"` for a nullable int" and "`true` for a
  nullable int"; both must refuse with `LEDGER_PAYLOAD_SCHEMA_INVALID`, `stage: "prepare"`,
  in both languages.

P6 was run on hand-written models and did not see this. P9 and P10 ran the real
pipeline.

---

## 3. Tests

All database tests run on real Postgres through 0c's harness (depends on 0c as merged).
Python tests use the `granivan_databases` and `db_as` fixtures plus `open_role_connection`.
TS tests use `connectAs`, `dbClientAs`, `testDatabase` and, under `tests/tamper/` only,
`withSuperuserForTamperTest`.

### 3.0 Which role each test connects as

0d grants EXECUTE on `ledger_append`, `ledger_status_write`, `ledger_writable` and the pure
hash functions, and SELECT on `ledger_record` and `ledger_status`, to the five ledger roles
only: `worker`, `validator`, `executor`, `registrar`, `updater` (`0d:229-243`, `0d:306`,
`0d:1015`, `0d:1061-1062`, `0d:1116-1117`; plan Q14: "SELECT for the five appending roles only"). `vendor_blob_ibkr` is
read and written by `validator` and `executor` only (`0d:1205`, `0d:1226-1236`). Every
test names its role:

| Tests | Role (paper binding unless stated) | Why |
|---|---|---|
| `test_seal_in_transaction_db.py`, `test_spool_sealer_db.py`, `test_verify_db.py`, `test_instant_text_db.py`, `test_status_db.py` | `worker` | One of the five. `test_status_db.py`'s `LEDGER_STATUS_NOT_OWNER` case writes `worker`'s row as `validator`, and its `NOT_OWNER` reading reads a `validator` row as `worker`. |
| `test_vendor_blob_db.py`, X9 | `validator` (and `executor` for one `put`); `worker` for the refusal | The IBKR table's grants. |
| `test_binding_db.py`, X6 | `worker` (paper and live, see the row) | |
| `test_roles_db.py` (new) | `collector`, `backtest`, `heartbeat`, `licence_purge`, `model_read`, `notifier`, `desk`, `validator_review` | Each: `seal_in_transaction` raises `LedgerDbError("DB_42501")`; `PostgresChainSource.max_seq` raises `DB_42501`; `LedgerWritableReader.read` returns `UNKNOWN`/`READ_FAILED`; a Python sealer's `start()` fails `DB_42501`. The roles without schema USAGE are refused at the schema (0c Q12, `0c:1487`), the others at the object (0d F12, `0d:102`); both are SQLSTATE `42501` because every call is schema-qualified. |
| X1-X5, X7 (Python driver `connect`), X10 (Python CLI `--role`) | `worker` | Every sealer and reader in X5 runs as `worker`, so the reader's `NOT_OWNER` rule (`0d:1129-1137`) does not fire when one process reads the other's name. |

**No Python production process holds these grants today.** The Python processes of §3.4
(`collector`, `backtest`, …) have none. 0d2 adds no grant: §3.4 and plan Q14 fix the
readers and writers at the five, and a `GRANT EXECUTE` on either write function to a sixth
role fails 0d's guard (`0d:1436-1438`). The first step that runs a Python sealer, writer or
reader in a production process under another role adds that grant in a migration, changes
§3.4 (and Q14's rule) in the same PR, and edits 0d's guard with a reason. 0d2's PR
description says so.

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
| `test_status_unit.py` | `READ_FAILED` for a raising connect, a query raising `asyncpg.PostgresError`, a closed connection, zero rows, two rows, an unknown verdict; `NOT_OWNER` passes through as read; `is_ledger_writable` true only for WRITABLE; each required limit removed gives `LEDGER_CONFIG_INVALID`; the constructor takes no `read_timeout_ms` (R4). |
| `test_db_error_mapping.py` | `ledger_error_of` over asyncpg exception instances (`LockNotAvailableError` → `LEDGER_LOCK_TIMEOUT`; a 22023 with message `LEDGER_CHAIN_UNKNOWN` → that code; 42501 → `DB_42501`; `InterfaceError` → `DB_CONNECTION`). |
| `test_config.py` | Every constructor: each required key removed in turn gives `LEDGER_CONFIG_INVALID` naming it. |
| `test_child_protocol.py` | `start_sealer_child` builds argv with `argv[0] == sys.executable` (absolute). Its env is exactly `{"LANG": "C.UTF-8"}`, and with `python_argv` exactly that plus `GRANIVAN_TEST_DB_HOST` when the parent has it (so no password and no `PG*` key). The options line carries `password_file`, never a password, and carries the parent's start token but no owner pid. `wake()` and `report_spool_health()` write nothing while the write buffer is non-empty; after it drains, the latest health is written before the wake. A real child (guarded entry) given another start token than its parent's owner lock exits non-zero with `LEDGER_SPOOL_NOT_OWNED` in its last event line; given the right one, it starts and stops with exit 0. |
| `test_ledger_driver.py` | The driver's decoder hands `prepare_record` a `float` for `1.5` and an `int` for `2**53 + 1` (spy registry); a duplicate key, `NaN` and a non-JSON line reply `stage: "transport"`, `DRIVER_TRANSPORT_INVALID`; a `prepare_record` refusal replies `stage: "prepare"` with its code. |
| `py/core/tests/test_generated_models_strict.py` | 2.12: every `BaseModel` subclass under `granivan_core/generated/`, `RootModel`s included, is strict at every `int`, `str` and `bool` node of its core schema; a run-time fixture module with a non-strict `RootModel[int]` is flagged. |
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
| `test_binding_db.py` | (a) A Python sealer connected as `worker` **live** to the live test database, with **paper** spool options (`binding: "paper"`, a paper database name), refuses at `start()` with `LEDGER_SPOOL_BINDING_MISMATCH` (depends on R5 for the `database_binding` read; `current_database()` already differs). (b) A `worker` **paper** role connecting to the live test database is refused at connect with SQLSTATE `42501` (`LedgerDbError("DB_42501")`), before any binding check: under 0c only a binding's own roles hold CONNECT on its database (`0c:1329-1333`, `0c:1560`). (c) A valid line with `binding: "live"` in a paper spool halts with `LEDGER_SPOOL_BINDING_MISMATCH`. |

### 3.3 Cross-language tests (Jest, `test-ts`)

All in `packages/ledger/tests/cross-language/` unless stated. Python runs only through
`tests/helpers/python-child.ts`.

| Id | File | Asserts |
|---|---|---|
| X1 | `interleaved-chain.test.ts` | 2.5.1: 1,200 records, three phases; both verifiers OK with the same count and last hash; three hashes agree on every row. |
| X2 | `decimal-forms.test.ts` | 2.5.3. The float and `Decimal` refusals assert `stage: "prepare"` (2.5.2). |
| X3 | `spool-ownership.test.ts` | A Python writer's 50 lines are sealed by the Python child sealer; TS verifies the chain. A TS sealer (`xl-ts`) refuses a Python file copied into its directory, and a file renamed to `xl-ts.*` whose lines say `process: "xl-py"`, both with `LEDGER_SPOOL_NOT_OWNED`. A Python sealer refuses a TS file the same way. A live Python owner lock makes TS `openSpool` on that directory fail `LEDGER_SPOOL_LOCKED`, and the reverse. After the Python owner is killed (SIGKILL), TS removes its lock as stale (`spool.stale_lock_removed`). |
| X4 | `crash-replay.test.ts` | Python child `ledger_crash_child` has one crash point of its own, `after_ack_printed`: after `SpoolWriter.seal` resolved and the child wrote the ack line (with the `spool_id`) to stdout and flushed it, it writes `about-to-kill` and waits for the parent's reply before `os.kill(os.getpid(), SIGKILL)`, so the parent has read the ack before the kill (0d's ordering rule, `0d:1661`). (a) Killed at `after_ack_printed`, with no sealer running: a fresh Python sealer seals the acked line exactly once (`count(*) = 1` for the `spool_id`, `replayed` false). (a′) Killed at the `SpoolFs` point `after_fsync`, which fires before any future resolves (2.1.5): the parent received no ack; after restart the line is either sealed once or absent, and the test records which (as 0d's `kill-before-fsync`). (b) It is killed after `append_and_record` committed and before the cursor advanced; the restart's append returns `replayed: true`, still one row. (c) The same as (a), resealed by a TS sealer started as the same process name after the Python owner is dead (ownership is by name and lock, not by language). 5 iterations of each, as 0d. |
| X5 | `status-stall.test.ts` | A TS sealer (`xl-ts`, in process) and a Python child sealer (`xl-py`) keep rows on `system`, pass interval 100 ms, seen limit 1,500 ms. SIGSTOP the Python child. Within 5 s, `ledger_writable('system', 'xl-py', …)` reads `UNWRITABLE` / `SEALER_STALE` while `xl-ts` reads `WRITABLE`; also through the Python reader (driver child) for both names. SIGCONT, and `xl-py` reads `WRITABLE` again within 5 s. |
| X6 | `binding-spool.test.ts` | A line of the other binding, written by TS, halts the Python sealer with `LEDGER_SPOOL_BINDING_MISMATCH`; and the reverse. |
| X7 | `prepare-agrees.test.ts` | About 30 JSON-expressible inputs through TS `prepareRecord` and the Python driver's `prepare`: the same outcome, either `{payloadText, payloadRefsText}` or the same code. Every refusal must come with `stage: "prepare"` from the driver (2.5.2). Cases: valid; unknown type; wrong version; missing field; extra key; `null` for a nullable field; the string `"5"` for the nullable int `n`, and `true` for it (both `LEDGER_PAYLOAD_SCHEMA_INVALID` in both languages, 2.12); a non-integer number (`CANONICAL_VALUE_REFUSED` in both, T1); integer beyond 2^53; bad licence; unsorted refs; duplicate ref; 20,000 refs; and, once 0f is wired, a secret. Excluded and stated in the file: `2.0`, which is a float in Python and the integer 2 in JS. That is an input-language difference, not a ledger one. |
| X8 | `constants-agree.test.ts` | The driver's `constants` reply equals TS: `PAGE_SIZE`, `MAX_SPOOL_LINE_BYTES`, `ROTATE_AT_BYTES`, `ROTATE_AT_LINES`, `ZERO_HASH`, the record and spool-line domains, `VENDOR_BLOB_MAX_BYTES`, the lock-timeout and pass-interval bounds, the licence classes, the record-type table, and the code set. |
| X9 | `vendor-blob.test.ts` | A Python `put` (validator) is read by TS `get`/`has`; a TS `put` is read by Python; absent gives `BLOB_ABSENT` in both. |
| X10 | `packages/ledger/tests/tamper/verifiers-agree.test.ts` | Each fixture of 0d's `chain-fixtures.ts` (`editPayload`, `deleteRow`, `swapSeq`, `editAndRehash`, `nonCanonicalTail`) and the intact chain are inserted as stored rows, as the superuser, each in its own scratch database (`buildChain`'s fixed spool ids are UNIQUE across the table, `0d:204`, and a broken chain must not outlive its case; 0d's `tamper-detect.test.ts` does the same, `0d:1645`). TS `verifyChain` and the Python CLI (as `worker`) report the same `{result, seq, code}`, equal to the fixture's expected value. The CLI exits 2 on each break and 0 on the intact chain. Plus: a 10,005-row chain from `buildChain` with row 10,001 edited (a break just past the first page) gives the same seq and code in both; and the golden chain (2.6) is OK in both. |

### 3.4 Guards (`tests/guards/`, each with a planted failure, G35/G36)

| Id | File | Invariant | Planted failure (in memory; the guard's own file builds plants at run time) |
|---|---|---|---|
| G1 | `ledger-payload-schemas-require-every-field.test.ts` | Every schema named in `LEDGER_RECORD_TYPE_TABLE` emits a JSON Schema in which, at every object level, `required` equals the keys of `properties`, no property has `default`, and `additionalProperties` is `false`. | A JSON Schema with one optional property is flagged; one with a `default` is flagged; one with a nested optional object property is flagged. True negative: a nullable required property passes. Mutation case: the real table with 0d's original `.optional()` `n` is flagged. |
| G2 | `python-test-children-start-through-the-guarded-helper.test.ts` | Every file under `packages/**/tests/`, `tests/` and `services/**/tests/` (population from `repoFiles()` in `tests/helpers/repo-files.ts`, depends on 0a2 as merged) that starts a Python interpreter is `tests/helpers/python-child.ts`, or is listed in `DIRECT_PYTHON_SPAWNS` with a reason. The check parses each file (TypeScript AST) and inspects every call of `spawn`, `spawnSync`, `execFile`, `execFileSync`, `exec`, `execSync` and `fork` from `node:child_process`. The **command argument is resolved**, not matched as text: a string literal; a template literal with no expression; an identifier bound by `const` in the same file, followed to its initializer; a `path.resolve`/`path.join` call, whose last string-literal argument is used. A resolved command whose last path segment is `uv`, `python`, `python3` or `python3.<n>` is a Python spawn. For `exec`/`execSync`, and for any call with `shell: true`, the first word of the command string is resolved the same way. A command the resolver cannot reduce (a parameter, a `let`, a call result, `process.env…`) is **unanalysable** and fails, except `process.execPath` (Node itself). `DIRECT_PYTHON_SPAWNS` has one entry: `tests/guards/quarantine-runners.test.ts`, reason: it runs `.venv/bin/python -m pytest` (`quarantine-runners.test.ts:28-38`), which loads the root `conftest.py`, and that installs the network guard before any test module (`conftest.py:16-19`); it also needs `GRANIVAN_QUARANTINE_FILE`, which the helper's allowlist environment drops. A no-stale-entries check fails if a listed file no longer spawns Python. | Planted, in memory: `spawn('uv', ['run', 'python', …])` in `packages/ledger/tests/x.test.ts` is flagged; `execFileSync('python3', …)` is flagged; **a variable-built path**, `const py = resolve(REPO_ROOT, '.venv/bin/python'); spawnSync(py, ['-m', 'pytest'])`, is flagged; `spawnSync(someParam, …)` is flagged as unanalysable. True negatives: a call to `spawnPythonChild` passes; `execFileSync(process.execPath, […])` passes. Population checks: the helper itself is found, and `quarantine-runners.test.ts` is found as a Python spawn (so removing it from the list fails the guard). |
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
| The golden ledger fixture gives the same 20 hashes in both languages without a database, and in `ledger_append` in a database test. | `test_golden_chain.py`, `golden-chain.test.ts`, `golden-chain-sql.test.ts` (calls `ledger_record_hash` with the golden fields, C5); `tamper/append-calls-record-hash.test.ts` (proves `ledger_append` computes the hash through that function and not a copy: replacing the function changes what `ledger_append` stores, 2.6, P13). X1 also checks all three on 1,200 live rows. |
| The Python sealer refuses a spool line of the other binding. | `test_binding_db.py`, X6. |
| The Python Postgres driver's licence passes the allowlist or carries a recorded exception. | The dated fact file (2.7); the `audit` job's licence check (0a2) on every run. No exception needed: Apache-2.0. |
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
  `0c:1652-1700`). Estimated added time: X1 under 60 s, X10 under 30 s (the 10,005-row insert is
  one multi-row statement), X4 and X5 under 20 s each, the rest under 10 s each. Total under
  3 min.
- `test-py`: Python unit tests under 10 s; database tests under 60 s. 0c gives `test-py` the
  Postgres service and `npm-install: 'true'` (`0c:1652-1700`).
- `schema-drift`: checks the two generated files (G3), and every generated file regenerated
  under `--strict-types` (2.12).
- `audit`: `pip-audit` and the licence check cover asyncpg.
- Every job keeps `timeout-minutes: 10` (the value at `.github/workflows/ci.yml:30,54,66,79,93,106,122`,
  as 0c read it, `0c:84`). That job timeout is separate from G50, which caps pull-request CI
  wall time at 15 minutes at p90, measured weekly (`arch:1453-1455`); the added under-3-minute
  estimate above stays inside both. If the measured `test-ts` time passes 7 minutes, split
  the cross-language directory into a Jest project of its own in the same job before
  touching the timeout; if the p90 approaches 15 minutes, G50 itself says to shard or move a
  suite to the scheduled job in the same PR.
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
| T6 | (revised) No client-side read timeout in the Python reader, as in TS; the connection's server-side `transaction_timeout` bounds a read (2.3, 2.10). | The draft's `read_timeout_ms` overrode 0d. Request R4 asks 0d to state the rule; if 0d adds a client-side timeout, 0d2 mirrors it. |
| T7 | Python reuses 0d's two vector files and writes none of its own. | One author per vector set. |
| T8 | The golden chain is written by a stdlib-only script, not by `buildChain`. | Plan §5.6 says "derived independently". A fixture produced by TS would test TS against itself. The fixture is 0d2's deliverable (prompt item 6); request R3 asks 0d to delete its sentence saying `buildChain` produces it (`0d:1568-1569`), so 0d2 does not override 0d. |
| T9 | The golden chain has one chain, `system`, 20 records. | Stored rows on an account chain would depend on 0c's account ids. Per-chain sequencing is covered by 0d's tests. |
| T10 | The no-optional rule (2.12) changes 0d's synthetic `n` to `.nullable()` in place at v1. | No production chain exists (rollback note). 0H, which seeds synthetic records, comes later. |
| T11 | Lock files use TS's camelCase keys. | The file is shared across languages; one form. |
| T12 | No console script; the CLI is `python -m granivan_core.ledger`. | The prompt names that form. |
| T13 | The Python status reader calls `public.ledger_writable` and does not re-implement the rule. | One rule, on the database clock (G3). |
| T14 | Agreement tests compare `{result, seq, code}`, not `detail`. | Detail wording is free per language; the verdict is not. |
| T15 | `--strict-types str int bool` in the pipeline's `CODEGEN_ARGS`, with a walker test over every generated model (2.12). | P9: a constrained nullable field otherwise becomes a non-strict `RootModel`. P10: the flag closes it without changing any emitted JSON Schema. |
| T16 | G2 resolves the command it inspects and lists `quarantine-runners.test.ts` with a reason, rather than moving that test onto the helper. | That test needs `GRANIVAN_QUARANTINE_FILE` and its pytest child is already guarded by the root `conftest.py`; moving it would widen the helper's environment allowlist for one caller. |
| T17 | The driver decodes commands with stdlib `json` and reports a stage per refusal. | `parse_json` on the transport would refuse floats and large integers before `prepare_record`, hiding its checks from X2/X7. |

### 8.3 Risks

| Risk | Control |
|---|---|
| The two verifiers disagree on one record (the prompt's named risk). | X1, X10, the golden fixture in three implementations, X7, X8. |
| A schema accepts in one language and refuses in the other (P6/P7). | The no-optional rule (2.12) with guard G1; X7. |
| A Python test child dials the network (G49 does not reach children). | `guarded_main.py` installs netguard first; guard G2. |
| A secret reaches a child through the environment. | The allowlist environment; `test_child_protocol.py`; 0c's literal guard. |
| An asyncpg default fills a missing connection argument from `PG*` (P8). | `connect_role` passes every argument; `test_child_protocol.py` checks no `PG*` in the child env. |
| `-I` hides the editable workspace install from the child. | Probed on 3.12.13: it does not (P12). The first PR run confirms it on CI. |
| A generated model coerces where Zod refuses. | `--strict-types` (T15), the walker test, X7's coercion cases. |
| PG 18.7 differs from 16.15 on the probed points. | CI runs 18.7. All SQL uses only functions present in both. |
| macOS start tokens differ between languages. | Both use the same `ps` and `sysctl` strings. Not probed (no macOS). Development only (OD-32). |
| Flaky timing in X5 (stall). | Limits 1,500 ms against a 100 ms pass; polls up to 5 s; G51 forbids quarantine, so it must be made stable, not skipped. |

### 8.4 What could not run here

PostgreSQL 18.7 (no Docker daemon; `transaction_timeout`, which 16.15 lacks, is therefore
not probed) and macOS. P1-P8 ran on PG 16.15 and Python 3.13; P9-P13 ran on Python 3.12.13
(the repository venv and `prep2/dl/venv-0d2r312`) and PG 16.15, and P12 re-ran P5's asyncpg
probe on 3.12.13 with the same results. The Python-side 3.12 runs of P4 and P8 were not
repeated. CI runs the real versions.

### 8.5 Rollback plan and risk note (for the PR)

- Rollback: revert the PR. No production chain exists, and the Python client has no
  migration of its own. The only schema change is to the synthetic type's `n` field (T10)
  and the new generated table file, both reverted with the PR.
- Risk to state: the two verifiers disagreeing on one record. The golden fixture, the
  interleaved test and the tamper agreement test are the controls.

---

## 9. Checker findings applied (revision of 2026-12-09)



| # | Finding | Where fixed |
|---|---|---|
| 1 | Constrained nullable fields become non-strict `RootModel`s and coerce. | Verified (P9). 2.12, T15, P10, `test_generated_models_strict.py`, X7 coercion cases. |
| 2 | P7 misstated Zod's output. | Corrected in P7 (see section 10 for the part that was right). |
| 3 | `LedgerDbError.code: str` over `code: LedgerCode` fails pyright strict. | Verified (P11). 2.1.1: `code: str` declared once on the base. |
| 4 | Driver-licence fact placement and id. | 2.7: dated file, id from `--next CI` at implementation, no claim about taken ids. |
| 5 | G2 vs `quarantine-runners.test.ts`; literal-only matching. | G2 row (3.4), T16. |
| 6 | The driver's decoder could pre-refuse at transport. | 2.5.2 (stdlib decoder, stage field, mutation check), `test_ledger_driver.py`, X2, X7, T17. |
| 7 | No role named for Python connections. | 3.0 (roles per test, `test_roles_db.py`, the production-grant rule). |
| 8 | X4(a) could not kill after an ack. | 2.1.5 (all `SpoolFs` points are pre-ack), X4 (`after_ack_printed`, plus a pre-ack case). |
| 9 | `test_binding_db` paper-role case. | `test_binding_db.py` cases (a)-(c); request R5 found while checking it. |
| 10 | Wrong citations. | `plan:433` for the child-process rule; G50 and the job timeout separated (section 6); `canonical_json.py:20`; 0c and 0d references re-anchored to the revised specs. |
| 11 | `Dec` has no operators. | 2.5.3. |
| 12 | `keyof typeof SCHEMAS` is `string`. | 2.1.4: `as const satisfies`, a `@ts-expect-error` type test, a pipeline unit test. |
| 13 | Child owner and environment unstated. | 2.1.7: owner `os.getppid()` + parent's start token, exact `child_env`, refused-start test. |
| 14 | X1 phase B timing. | 2.5.1: start barrier (see section 10 for the stated cause). |
| 15 | Only C5 proves `ledger_append` calls `ledger_record_hash`. | 2.6: `tamper/append-calls-record-hash.test.ts` (see section 10 for the `pg_depend` option). |
| 16 | 0d2 overrides 0d on the reader timeout and the fixture author. | 1.5 requests R3 and R4; T6 revised (no client-side timeout, as TS); T8. |
| 17 | Python 3.12 and `-I`/`-P` were available. | P12; 8.4. |
| 18 | Golden rows must pass `ledger_record` CHECKs. | 2.6 (v4 spool ids, pattern asserts, scratch database per test); X10 likewise. |

## 10. Checker findings rejected

Each of these is rejected in part. The rest of the finding was applied (section 9).

| # | What is rejected | Evidence |
|---|---|---|
| 2 | That P7 was wrong for every nullable field. P7's example was a plain string field, and `z.string().nullable()` does emit `type: ["string","null"]`; so does `z.boolean().nullable()`. Only constrained fields (`z.int().min(0)`, `z.string().min(1)`) emit `anyOf`. P7 now states both shapes. | `prep2/scripts-0d2r/emit.mjs` over `/home/user/granivan/node_modules/zod` 4.6.7, 2026-12-09: `s` → `{"type":["string","null"]}`, `n` → `{"anyOf":[{"type":"integer","minimum":0,"maximum":9007199254740991},{"type":"null"}]}`. High. |
| 12 | "At least PATH is needed for `uv` lookup" in the Python child sealer's environment. The child is started as `[sys.executable, "-I", "-m", …]`: `argv[0]` is the absolute path of the running interpreter, so neither `uv` nor a `PATH` lookup is involved, in production or in tests (tests pass the guarded entry through the same interpreter). The macOS `ProcessInfo` gives `ps` and `sysctl` their own `PATH`. The TS helper `pythonChildEnv` does keep `PATH`, because it runs `uv`; that is a different spawn. | Spec 2.1.7 (argv) and 2.1.5 (`process_info.py`); `asyncio.create_subprocess_exec` with an absolute program path does not search `PATH`. High. |
| 13 | The cause given: "starting the Python child through `uv run` takes about 1 s, so the TS writer can append most of its lines before Python starts". The driver child is started once, before phase A, and phase A already needs it, so no `uv` start-up falls inside phase B. The barrier was added anyway, because opening the second asyncpg connection and preparing records after the TS loops start could still skew the window. | Spec 2.5.1, phase A ("then the Python driver child seals one … repeat") precedes phase B in the same test. High. |
| 14 | The `pg_depend` option ("reads `pg_get_functiondef('ledger_append')` or `pg_depend`"). A plpgsql caller records no `pg_depend` row for a function it calls, so that check would always fail (or, written as "no row means fine", always pass). The replace-and-observe option is used, with `pg_get_functiondef` as a second, textual signal. | P13: `prep2/scripts-0d2r/dep.sql` on PG 16.15, 2026-12-09: 0 `pg_depend` rows from a plpgsql caller to `ledger_record_hash`; after `CREATE OR REPLACE` the caller returned the new value. Also 0d's F30 (`0d:120`): "a plpgsql body records no column dependency". High. |
| 15 | Editing the 0d spec from this task. The 0d spec is another document (`prep2/0d-spec.md`); this revision is limited to the 0d2 spec. The two points are written as requests R3 and R4 to 0d (1.5), and 0d2 now follows 0d's TS reader (no client-side timeout) unless 0d adds one. | Task scope; `prep2/0d-spec.md:1143-1147` (TS reader options, no timeout), `:1568-1569` (the `buildChain` sentence). High. |
| 10 | One citation correction: "the 0c 'asyncio.Runner, no pytest-asyncio' rule is at `0c-spec.md:1011`". The 0c spec was revised at 22:31; the rule is now at `0c:1187`, and `:1011` holds the TS harness interface. The reference now points at `:1187`. | `sed -n 1009,1020p` and `grep -n 'asyncio.Runner'` on `prep2/0c-spec.md`, 2026-12-09. High. |
| 6 | Making the mutation check an automated CI test. It is a one-off check, run once and recorded in the PR, because an automated version would have to patch `prepare_record` inside a child process started from Jest. The automated parts are the `stage` assertion in X2/X7 and the decoder unit test, which together show that the refusal came from `prepare_record` and that the transport passes floats and large integers through. | Spec 2.5.2. Medium (a design choice, not a fact). |
