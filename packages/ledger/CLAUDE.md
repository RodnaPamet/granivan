# packages/ledger

The append-only ledger, chain verification, Merkle roots and the `vendor_blob`
interface (`docs/roadmap/02-architecture.md` §10). The root [CLAUDE.md](../../CLAUDE.md)
holds the index of every G rule, what enforces each one, the working agreements and the
commands; §11 holds the full text. This file names the rules that bind this directory.
A new rule that binds it goes here.

## Rules that bind this directory

- **G42.** Soak-frozen: a merge that changes this directory starts a new soak segment.
  The change-class path rule classes every change here Significant.
- **G51.** Money path: a flaky test here is never quarantined; it is fixed first.
- **G25.** The ledger is append-only and hash-chained. If it cannot be written, the
  account goes REDUCING; exits continue and their records are spooled and sealed when
  it returns.
- **G26.** Refusals and no-trade cycles are recorded as fully as trades.
- **G43.** Vendor-licensed bytes live in `vendor_blob(licence, sha256, bytes)`,
  referenced by hash, so a licence class can be purged without breaking verification.
- **G1, G3.** Money is stored as `bigint` minor units and hashed as decimal strings;
  every time is a UTC instant from an injected clock.
- **G41.** Paper and live are separate databases.
- **G19.** IBKR-class bytes live in `vendor_blob_ibkr`, which only `validator` and
  `executor` may read or write; `model_read`, `desk`, `notifier` and `validator_review`
  hold nothing on any `vendor_blob` table.

## Invariants (Step 0d)

- **One write seam.** `ledger_record` is written only by `public.ledger_append` and
  `ledger_status` only by `public.ledger_status_write`, both SECURITY DEFINER with
  `SET search_path = pg_catalog, pg_temp`, every object schema-qualified, EXECUTE revoked
  from PUBLIC and granted to `worker`, `validator`, `executor`, `registrar`, `updater`.
  In TypeScript the callers are `src/append.ts` (`sealInTransaction`, and the sealer
  through it) and `src/sealer/db-port.ts`. No other file names either table or function
  in a write (`tests/guards/ledger-writes-only-through-the-ledger-package.test.ts`); this
  directory is also the one place outside `packages/db/src/repositories/` that calls
  Prisma's tagged `$queryRaw`/`$executeRaw` (`tests/guards/database-drivers-load-only-in-their-seams.test.ts`).
- **Text storage.** `payload` and `payload_refs` are `text`, never `json`/`jsonb`. The
  record hash (`src/hash.ts`, and `public.ledger_record_hash` in SQL) covers every column
  but `record_hash`, length-prefixed, under the domain `granivan.ledger-record/1`;
  `evals/ledger/` holds the vectors (`npm run ledger:vectors`). Canonical form is checked
  by `prepareRecord` and the verifier, never re-computed in SQL.
- **The database clock.** `written_at`, every `ledger_status` time and staleness come from
  `clock_timestamp()`; the sealer reads only the monotonic clock, for back-offs.
- **No acknowledgement before fsync.** `SpoolWriter.seal` resolves only after its line's
  `fsync` (and a new file's directory `fsync`). A refusal (`LEDGER_SPOOL_UNWRITABLE`)
  means "not acknowledged", never "absent": the bytes may still seal (D1). A record type
  whose meaning breaks under a duplicate carries its own idempotency key in its payload.
- **Stop, never skip.** A corrupt line, a line of another binding or process, or a line
  `ledger_append` refuses halts the sealer at that line. Retryable errors (lock timeout,
  revoked EXECUTE, connection, `LEDGER_CLOCK_REGRESSION`) hold the line and retry it.
- **One row per (chain, process)** (OD-86). A row is bound to the LOGIN role that created
  it; `ledger_writable` reads a row of another role as `UNKNOWN/NOT_OWNER`. Every sealer
  keeps its `system` row and every row it owns fresh on each pass. `last_sealed_seq` only
  rises (`GREATEST`, Step 0H-review), so a row's own role cannot lower it to hide a cut tail.
- **The verifier** reads keyset pages of 10,000 on `(chain_id, seq)` and checks, per row
  and in this order: seq, link, hash, canonical form (Step 0d2 reports the same first seq
  and code). It never reads `vendor_blob`. A deleted or rewritten tail is invisible to a
  hash chain; the CLI's `ledger_status` cross-check catches a cut below a sealer's
  `last_sealed_seq`, and 6a/13d anchor the rest. `--all` lists the chains of
  `ledger_record` and of `ledger_status` rows with a `last_sealed_seq`, so a chain cut to
  nothing is still reported (Step 0H-review). What no check here can see is pinned in
  `tests/tamper/verifiers-agree.test.ts` (the residual cases).
- **Only the ledger takes its chain lock.** `ledger_append` locks a chain with
  `pg_advisory_xact_lock(int4, int4)`; PUBLIC holds no advisory locking function in a
  trading database (`scripts/db/lib/database-acl.ts`, applied by the bootstrap and the
  harness), so no role can hold a chain's key and stall its sealers (Step 0H-review).
- **The owner's residual write power** (D5). `migrator_<binding>` owns both tables: it can
  insert a correctly chained row and disable the append-only triggers
  (`tests/tamper/owner-can-write.test.ts` asserts that it can). The controls are that
  its secret file is mounted into no service (OD-91) and the outside anchor (6a, 13d).

## The Python twin (Step 0d2)

`py/core/src/granivan_core/ledger/` is the same ledger in Python: `prepare_record`,
`seal_in_transaction`, the spool writer, lock and reader, the sealer and its child, the
verifier (`python -m granivan_core.ledger verify`, the same flags, output and exit codes as
the TS CLI), the `ledger_writable` reader and the `vendor_blob` client. Both languages
write the same bytes: the spool line, the lock file, the record hash. So:

- **A change to the hash, the spool line, the lock file, `prepareRecord`'s checks or their
  order, the verifier's checks, a code or a constant lands in both languages in one pull
  request.** The agreement tests catch a one-sided change: the shared vectors
  (`evals/ledger/`), the golden chain (`evals/ledger/chain-v1.jsonl`, written by a
  stdlib-only script, hashed the same by TS, Python and SQL), and the cross-language tests
  in `tests/cross-language/` (an interleaved chain sealed from both languages, both
  verifiers on every tampered chain, prepare and constants agreement, spool ownership,
  crash replay, status stalls, binding, `vendor_blob`).
- `prepareRecord` canonicalises before it runs the schema, in both languages: a float is
  `CANONICAL_VALUE_REFUSED` whatever the schema says of the field.
- A TS test starts Python only through `tests/helpers/python-child.ts`, which runs
  `tests/py/guarded_main.py` (the network guard first) with an allowlisted environment
  (`tests/guards/python-test-children-start-through-the-guarded-helper.test.ts`). The
  driver child is `granivan_core.testing.ledger_driver`.
- No Python production process holds a ledger grant today. The first step that runs a
  Python sealer, writer or reader under a role outside the five adds the grant in a
  migration, changes §3.4 in the same pull request, and edits the single-writer guard with
  a reason.

## Secrets in a payload (Step 0f)

`prepareRecord` runs the egress scanner over the payload; a hit refuses the record with
`LEDGER_PAYLOAD_SECRET`, naming rule ids only. Python's `prepare_record` runs the same
scanner with the same result (Step 0d2, `tests/cross-language/prepare-agrees.test.ts`). A
job's trace carrier never enters a payload.

## Adding a record type

Add a strict Zod object to `packages/core/schemas/` and to `SCHEMAS`, and a row to
`LEDGER_RECORD_TYPE_TABLE` in `packages/core/schemas/ledger-record-types.ts`; both
languages build their registry from that table (`npm run schemas:generate` writes the
Python one). Every field is required with no default; absence is `.nullable()`
(`tests/guards/ledger-payload-schemas-require-every-field.test.ts`), because a Zod
`.optional()` refuses `null` where its pydantic twin accepts it. Test that a payload the
schema strips, defaults or coerces is `LEDGER_PAYLOAD_NOT_CANONICAL`. A record is never
amended: a correction is a new record naming the `(chain_id, seq, record_hash)` it
corrects. Event time goes in the payload; `written_at` is the seal time.

## Running it

- **Process names** are unique per binding (D4): two processes with one name share
  `ledger_status` rows. Step 0e's registry assigns them and 7b gives each container a
  stable, unique `hostname:` (the spool lock relies on it).
- **The child sealer** is started with `startSealerChild` and an absolute `childEntry`
  (`src/sealer/child-main.ts`); its database client's `transactionTimeoutMs` is at most
  `lockTimeoutMs + 5000`, which bounds how long a stopped child can hold a chain lock.
- **A halted sealer waits for a person** (D2). Read the `sealer.halted` event (code, file,
  offset), inspect the file, and move it to a quarantine directory with a written reason
  before restarting; never edit a line in place. The repair tool is not built: Step
  0H-review filed it as an issue (see its implementation note).
- **A stale spool lock** left by a container that no longer exists (another host name) is
  removed by a person, after checking that container is gone.
- **The verify CLI** runs inside the container of the role it names, with that role's
  mounted password file (D6): `granivan-ledger verify --database <name> (--chain <id> |
  --all) --host <h> --port <p> --role <worker|validator|executor|registrar|updater>
  --password-file <path>`. Exit 0 verified, 2 a break, 1 an error. The Python form,
  `python -m granivan_core.ledger verify` with the same flags, gives the same output and
  exit codes.
- **A new `vendor_blob*` writer** needs SELECT on `(licence, sha256)` as well as INSERT:
  `put`'s `ON CONFLICT` reads the conflict target (`tests/tamper/vendor-blob-select.test.ts`).
  The step that first writes or reads a non-IBKR class adds its grants.

## Reading one sealed record (Step 1e)

`src/lookup.ts`: `findSealedRecord(tx, chainId, type, recordHash)` answers the one sealed
record of that chain, type and hash, or null; `sealedRecordIsPresent` is its yes or no. It
reads `ledger_record` through the caller's transaction and never writes. The Executor asks
it before it reserves: no answer, or a failed read, sends nothing (CYCLE_RECORD_NOT_SEALED).

## Codes off the order path

The codes an order-path process can meet are rows of §6.3.1. These belong to the tools:

| Code | Raised by | Meaning |
| --- | --- | --- |
| `LEDGER_CONFIG_INVALID` | every constructor (Step 0e's loader replaces it) | A required option is missing or out of range; the message names it |
| `LEDGER_DATABASE_NOT_UTF8` | the 0d migration | The database encoding is not UTF8 |
| `LEDGER_VERIFY_ARGS_INVALID` | the verify CLI | A missing, unknown or conflicting argument |

`ledger_status.failure_code` also records `DB_<SQLSTATE>` and `DB_CONNECTION`: what the
database said, not codes of the union.

## Tests here (§13.6)

Tamper tests (`tests/tamper/`, each in its own scratch database); kill mid-append and the
other crash tests with real child processes (`tests/crash/`); the verify CLI on a fixed
chain (`tests/tamper/tamper-detect.test.ts`). Database tests (`tests/db/`) assert relative
to a chain's state when they began and name their processes `t-<hex8>`.
