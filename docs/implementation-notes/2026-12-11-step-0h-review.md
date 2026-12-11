# 2026-12-11 — Step 0H-review: hardening review of Phase 0

A fresh session (it did not build Phase 0, OD-95) tried to break the types, the canonical
JSON, the ledger, the role grants and the configuration, and ran the six drills. The
findings register, with the test behind each, is
[`docs/hardening/phase-0.md`](../hardening/phase-0.md); this note records how the review
was done, the runs and the differences from the prompt.

## Read as built

Every contract the prompt names exists as it assumes: canonical JSON and its golden vectors
in both languages (0b); Money, ContractId and Clock (0b2); the role grants and their tests
(0c); the migration-safety job (0c2); the ledger, spool, both verifiers and `vendor_blob`
(0d, 0d2); the sealer as a child process (0d, OD-86); the configuration refusals (0e); the
queue boundary (0f). The differences found, none of which stopped the step:

- **The prompt assumes** (plan §5.9, "tail truncation") `ledger_status.last_sealed_seq` is
  written monotonically. **As built** `ledger_status_write` set it to whatever the caller
  passed. **Done:** a migration makes it rise only (finding F3).
- **The plan assumes** no start-up refusal for "a spool directory of the other binding".
  **As built** step 8's token scan already refused a configured path carrying the other
  binding's token; the gap was a symbolic link into the other binding (F6, fixed). Lines of
  another binding inside a process's own spool are the sealer's
  `LEDGER_SPOOL_BINDING_MISMATCH` (drill f), not a start-up check.
- **"A database whose database_binding row reads LIVE"** cannot be a whole process start:
  the start refuses any database name but `granivan_paper` first, and the real
  `granivan_paper` is shared. The step-12 check (`checkDatabaseBinding`) is run as each paper
  role on a superuser-rewritten scratch clone.
- **Drills c and e assume** the worker's and executor's writers keep appending. **As
  built** neither main has a path that writes its spool in Phase 0. Drill c spools the lines
  as that process before starting it (what a stopped process leaves); drill e checks readyz
  on the real mains and "the writer keeps appending" with the same roles and the real
  child sealer (`startSealerChild`, `child-main.ts`).
- **Two items earlier steps deferred to this review are not in its prompt:** the halted
  sealer's repair tool (0d, D2; 0d2) and the migration catalogue fingerprint (0c2). Both are
  features, not fixes, and are filed (#25, #26). Q10 (packages/db's G42 status) is #27.

## How the review ran

The work was split: this session wrote the mutation harness and its specs and fixed what
they found; three sub-agents in the same tree did the role and configuration attacks, the
cross-language attack and the tamper tests, and the drills. Their findings and planted
failures are folded in below. One hazard of a shared tree is recorded: the mutation harness
rewrote a source file while an agent edited it. The harness now refuses to restore over a
file that changed under the run, and names it instead.

### 1. Mutation testing

`scripts/ci/mutation-proof.ts` (pure half `scripts/ci/lib/mutation-proof.ts`) is adapted
from inflect-compliance `scripts/mutation-proof.ts` at commit 29e834e48ea4, with its reader
`tests/helpers/jest-summary.ts` ported unchanged (a header names the source). Kept: a patch
whose anchor does not match exactly once raises before any test runs, and "ran nothing" is
its own verdict. Added: a pytest reader (`tests/helpers/pytest-summary.ts`: the summary
line read beside the exit status, 5 = nothing collected, a status that contradicts the
counts refused); a tsc runner for compile-time fences (`money.type-test.ts`); per-mutation
suites; a survivor fails the run unless its spec writes it down as `equivalent` with a
reason, and an "equivalent" mutant that is killed fails too. pytest runs with
`PYTHONDONTWRITEBYTECODE=1` and the package's `__pycache__` cleared, since a cached `.pyc`
whose recorded mtime and size match would run unmutated code.

The specs are `scripts/drills/phase-0/mutations/*.json`, over behavioural suites only (no
guard), covering every area the prompt names: canonical JSON (key order, number refusal,
escaping, depth, surrogates), the decimal grammar, content ids (domain tag, separator byte,
reserved domain), Money (currency checks, scale, range), rounding modes, notional (the
multiplier, exactness), the type fences, the ledger record hash (field order, length
prefix, domain, the zero prev_hash), each verifier failure code and the tail cross-check,
and the egress scanner (normalisation, key scanning, depth, cycles, continuation lines).
`tests/guards/mutation-specs-apply-exactly-once.test.ts` holds every anchor to the tree in
`test-ts`, and the drills workflow's matrix to the spec files.

First full run: 162 mutants, 143 killed, 3 equivalent, 14 survived, 2 ran nothing. Every
survivor was a behaviour no test pinned; each now has a test or a shared vector (the
register lists them). Final run, locally on commit 930342f: 160 mutants, 154 killed, 6
equivalent, 0 survived, 0 ran nothing (about 3 minutes). In CI, one job per spec, all
green: [run 48855124190](https://github.com/RodnaPamet/granivan/actions/runs/48855124190).

### 2. Cross-language attack

`packages/core/tests/cross-language/canonical-json-agrees.test.ts` generates JSON text from
a grammar (floats and exponents, -0, integers around 2^53 and of 4,250 to 4,400 digits,
duplicate keys raw and escaped, `__proto__`, lone and paired surrogates raw and escaped,
every escape and the malformed ones, raw control characters, nesting 124 to 132, strings
of 1k to 20k code units, decimal-like strings, keys whose UTF-16 and code-point orders
differ), cut, padded or edited at random. Each case also carries a content-id domain and a
decimal candidate. Python answers a whole batch in one child started through
`tests/helpers/python-child.ts` (`granivan_core.testing.canonical_driver`), and also
evaluates a seeded hypothesis corpus that TypeScript then evaluates. Equal canonical hex,
equal ids, equal domain and decimal verdicts, or the same refusal code; an untyped
exception is a disagreement. `GRANIVAN_CANONICAL_ATTACK_RUNS` (default 1,000, in `test-ts`,
about 4 s) and `GRANIVAN_CANONICAL_ATTACK_SEED` (default 20261211). 10,000 values: about
19 s locally at seed 20261211, and also at seed 424242; the drills workflow runs 10,000.
One disagreement was found (F1, fixed in both readers).

### 3. Tamper tests

`packages/ledger/tests/tamper/verifiers-agree.test.ts` now compares the TS CLI with the
Python CLI (it compared the TS function with the Python CLI), so the tail cross-check runs in
both; every case needs identical lines and exit codes. Each case in its own scratch
database, as worker, with a status row at 12:

| Tamper | Both verifiers |
| --- | --- |
| `prev_hash` edited (seq 5) | BREAK 5 `LEDGER_PREV_HASH_MISMATCH` |
| `record_hash`, `type`, `schema_version`, `payload_refs`, `written_at` or `spool_id` edited | BREAK 5 `LEDGER_HASH_MISMATCH` |
| a record deleted / two swapped | BREAK 6 `LEDGER_SEQ_GAP` / BREAK 3 `LEDGER_PREV_HASH_MISMATCH` |
| `written_at` changed and rehashed (seq 8) | BREAK 9 `LEDGER_PREV_HASH_MISMATCH` |
| a record appended with a valid hash and a forked `prev_hash` | BREAK 13 `LEDGER_PREV_HASH_MISMATCH` |
| the last 1 / 4 / 12 records deleted | BREAK 12 / 9 / 1 `LEDGER_SEQ_GAP`, `TAIL_BELOW_STATUS`, `--chain` and `--all` |
| `TRUNCATE` by the owner | BREAK 1 `LEDGER_SEQ_GAP`, `--chain` and `--all` (after F2) |
| status rows at 7 and 11, chain cut to 9 | BREAK 10 (the highest row counts) |
| the tail cut, then a lower SUCCESS from the sealer's own role | BREAK 10 (after F3) |

What no check can see is pinned as passing cases (the register's residual list).

### 4. Role attack

`packages/ledger/tests/db/application-roles-cannot-alter-or-bypass.test.ts` (110 tests, every
role base, both bindings, each statement rolled back): ALTER, DISABLE TRIGGER, OWNER TO,
RLS, CREATE TRIGGER and POLICY, LOCK and DROP on the ten Phase 0 tables;
`session_replication_role` four ways; DROP TRIGGER and event triggers; ALTER, RENAME,
replace and drop of the ledger functions; SET ROLE, SET SESSION AUTHORIZATION and
self-grants; file and program access, publications, schemas; objects on each definer's
`search_path` (read from `pg_proc`, exactly `pg_catalog, pg_temp`); blob writes; and every
route to `broker_account_number` and to an IBKR-class blob (`SELECT *`, whole row,
`row_to_json`, WHERE and ORDER BY oracles, COPY, DO, views, functions, materialized views,
statistics). All refused 42501, with validator and executor as the control that the SQL is
sound. It lives under `packages/ledger/tests/` because it names the ledger tables in the
statements it attacks, which the single-writer guard allows only there. Two findings
succeeded: F4 and F5 (fixed).

### 5. Configuration attack

`tests/tamper/paper-processes-refuse-every-live-value.test.ts` (42 tests) starts worker,
validator, validator-review and executor in-process through `runStart` with one live value
at a time; the desk is excluded (plan). Profile or binding `live`: `BINDING_MISMATCH` (65);
`granivan_live`: `DATABASE_BINDING_MISMATCH` (66); a key path holding the live process name:
`BINDING_MISMATCH`; `--process <kind>-live`: `LIVE_NOT_ENABLED` (64); a `db-<base>-live` or
live key file: `SECRET_BINDING_MISMATCH` (65); a live spool root, by name or by link (F6):
`BINDING_MISMATCH`. No refusal line holds the value, the path or the planted secret. Every
live process refuses `LIVE_NOT_ENABLED` before reading its configuration. A LIVE account in
`granivan_paper` is `ACCOUNT_BINDING_MISMATCH` (`tests/tamper/account-binding.test.ts`, 0c).

## Drills

Six scripts in `scripts/drills/phase-0/`, run by `.github/workflows/phase-0-drills.yml`
(pull requests touching that directory or the workflow, and dispatch; not required). Each
builds its own template and clone through the harness, runs under the network guard, prints
one JSON line and exits 1 unless every check held; `--seed` replays. Local outcomes, all
reached:

| Drill | Expected | Local outcome |
| --- | --- | --- |
| a. SIGKILL between fsync and commit | every acknowledged record once; torn tail cut and logged; both verifiers pass | 24 kills (4 in each of mid-write, after write, after fsync, after append, after commit, plus 4 timed); 3,041 acknowledged lines each sealed once; every mid-write kill's torn tail cut and logged; both verifiers OK over 3,076 records |
| b. referenced blobs deleted | verifiers pass; `BLOB_ABSENT` | 6 rows deleted; both verifiers OK; every referenced blob `BLOB_ABSENT` as validator and executor, in TS and Python; an unreferenced blob still read |
| c. `ledger_append` unexecutable | own row UNWRITABLE in one attempt; readyz `LEDGER_UNWRITABLE`; seals after restore | first attempt `FAILURE`/`DB_42501`, `UNWRITABLE`/`LATEST_ATTEMPT_FAILED` about 1 s after start, readyz 503; after the re-grant all 5 lines sealed once in 0.7 s, readyz 200 |
| d. spool disk full | `LEDGER_SPOOL_UNWRITABLE`, never an ack without fsync | 8 MB tmpfs to its last MB: 200 acks, then 20 refusals all `LEDGER_SPOOL_UNWRITABLE`; every acked line complete; after freeing, all sealed once and the 1,690-byte torn tail cut; no refused line sealed |
| e. SIGSTOP the sealer child | UNWRITABLE past the limit; readyz; every line once after SIGCONT | `SEALER_STALE` at 1,843 ms (worker) and 1,990 ms (executor) against 2,000 ms; readyz 503, 200 again 226 ms after SIGCONT; with the writer appending, 100 acks (slowest 6 ms), all sealed once 455 ms after SIGCONT |
| f. a paper line in the live spool | halt with `LEDGER_SPOOL_BINDING_MISMATCH`; nothing reaches live; nothing skipped | halted at byte 441 (the paper line); only the line before it sealed; nothing after it; the file unchanged |

tmpfs shows that no acknowledgement precedes `fsync`'s return; it does not show the bytes
reached a disk. Drill f builds its live sealer against a clone of the live template;
`LIVE_BINDING_ENABLED` is untouched. The drills reuse `packages/ledger/tests/crash` and
`tests/helpers`; the REVOKE and GRANT of drill c live in `packages/ledger/tests/lib/append-grant.ts`
(the single-writer seam). In CI all six printed `REACHED`: job `drills` of
[run 48855124190](https://github.com/RodnaPamet/granivan/actions/runs/48855124190/job/150230707541)
(1 min 44 s; the SIGKILL drill at seed 2116944755 killed in every window, 2,842
acknowledged lines each sealed once). The 10,000-value attack passed in the same run
(job `cross-language-attack`, 44 s). Both ran on commit 930342f; the commit after it changes only a test and these notes, nothing the drills run.

## A test made honest

F2 exposed one test that wrote a false status row: `packages/ledger/tests/crash/system-row.test.ts`
cleared a failure with `SUCCESS 1` on an account chain that held no record. Before F2,
`--all` never read status-only chains; after it, that row is a tail below status, and
verify-cli's `--all` test failed whenever both ran in one Jest worker's clone (red once
locally, then in this pull request's first CI run). The test now seals one real record and
names its seq. Reproduced with a sequencer that runs the two in order: red without the
change, green with it.

## Mutations run by hand on the review's own tests

| Planted | Went red |
| --- | --- |
| harness template without the (int4, int4) advisory REVOKE | 28 of 30 in `only-the-ledger-and-the-queue-take-advisory-locks.test.ts` |
| `GRANT TEMPORARY` to desk; SELECT on account to model_read; SELECT on `vendor_blob_ibkr` to worker; `ledger_append` owned by updater; `ledger_record` owned by registrar; a definer's `search_path` with `public`; DELETE on `vendor_blob` to worker; SET on `session_replication_role` to heartbeat | the matching role's case in the role-attack file, both bindings |
| `checkSpoolRootBinding` call removed from `start.ts`; the token scan removed from `check.ts` | the 4 link cases; the 4 key-path cases |
| Python digit bound removed; keys by code point; `\b` dropped; pairs not joined; domain `match` | the cross-language attack (and the vectors) |
| `--all` union removed, tail check off, tail by `min`, in each language | the matching verifiers-agree cases |
| the single-writer guard's replacement allowance: the migration under another name, missing, or with a table write | `ledger-writes-only-through-the-ledger-package.test.ts` |

## Choices

- **F4's fix is in the bootstrap, not a migration:** the migrator does not own `pg_catalog`
  functions and cannot revoke on them. pg_proc is per database and copied by `TEMPLATE`, so
  the harness applies the same statements to its templates. The ACL is invisible to
  `prisma migrate diff` and to the grant manifest's comparison (`public` and `pgboss`
  only); `tests/db/only-the-ledger-and-the-queue-take-advisory-locks.test.ts` reads it on
  the clones and, read-only, on the real databases. #26 asks for the fingerprint that would
  cover it generally.
- **The single-writer guard** names the one later migration allowed to replace a ledger
  write function (`LEDGER_FUNCTION_REPLACEMENTS`), with a planted test; nothing else in it
  is allowed.
- **G50:** the 1,000-value attack (about 4 s) runs in `test-ts`; the 10,000-value attack,
  the drills and the mutations run in `phase-0-drills.yml`, one mutations job per spec. CI
  durations on this pull request's first run, against the 10-minute job limit: test-ts
  2 min 28 s, test-py 56 s, lint 34 s, migration-safety 36 s, typecheck 29 s, schema-drift
  25 s, audit 22 s; drills 1 min 44 s, attack 44 s, mutations 55 s to 1 min 44 s per spec.
- **No new dependency.**

## Handed to later steps

- #25 the sealer repair tool; #26 the catalogue fingerprint; #27 G42 for `packages/db` and
  `packages/runtime` (owner); #28 the CI Python patch and the toolchain pins.
- Step 6h: the role-attack file expects `licence_purge`'s DELETE on `vendor_blob` refused;
  6h's grant changes that line.
- The residual tampers wait for the outside anchor (6a, 13d; OD-19).
