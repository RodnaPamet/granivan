# Phase 0 hardening review

> **Status: historical record (2026-12-11)** — the findings of Step 0H-review, each with the test that would fail if it came back and what was done about it. Step 1R and the later hardening reviews read it. The process, the runs and the read-as-built differences are in [`docs/implementation-notes/2026-12-11-step-0h-review.md`](../implementation-notes/2026-12-11-step-0h-review.md).

A review session that did not build Phase 0 tried to break it: mutation testing, a seeded
cross-language attack, tamper tests on the ledger, role and configuration attacks, and six
failure drills. Every finding is fixed here or filed as an issue. No finding on a money path
is deferred.

## Findings fixed in the review

| Id | Area | Finding | Fix | Test that fails if it returns |
| --- | --- | --- | --- | --- |
| F1 | Canonical JSON (money path) | Python's reader crashed on an integer of more than 4,300 digits with an untyped `ValueError` (Python's `int()` limit); TypeScript refused it with `CANONICAL_VALUE_REFUSED`. | Both readers refuse an integer with more digits than 2^53 − 1 has (16) before converting it. | `packages/core/tests/cross-language/canonical-json-agrees.test.ts`; vectors in `evals/canonical/vectors.json` |
| F2 | Ledger verifier | `verify --all` listed chains only from `ledger_record`, so a chain cut to nothing (or a `TRUNCATE`) printed no line, while `--chain` reported it. | Both CLIs list the chains of `ledger_record` and of `ledger_status` rows with a `last_sealed_seq`. | `packages/ledger/tests/tamper/verifiers-agree.test.ts` |
| F3 | Ledger status | `ledger_status_write` set `last_sealed_seq` to whatever the caller passed, so a sealer's own role could lower it and hide a cut tail. The plan assumed it was monotonic. | Migration `20261211200000_ledger_status_sealed_seq_monotonic`: `GREATEST(last_sealed_seq, p_sealed_seq)`. | `packages/ledger/tests/tamper/verifiers-agree.test.ts` ("a lower SUCCESS from the sealer role itself") |
| F4 | Roles (money path: G25) | `pg_advisory_lock` and its kin were executable by PUBLIC. `ledger_append` serialises a chain on an advisory key, so any role (model_read, desk, collector) could hold that key and turn every sealer of the chain UNWRITABLE. Confirmed: `model_read_paper` held the `system` key and `worker_paper`'s append timed out. | The bootstrap and the harness revoke every advisory locking function from PUBLIC in each trading database; the worker gets back the two bigint transaction locks pg-boss takes, the migrator the three its runner and `ledger_append` take (`scripts/db/lib/database-acl.ts`). | `tests/db/only-the-ledger-and-the-queue-take-advisory-locks.test.ts` |
| F5 | Roles | `lo_create`, `lo_creat`, `lo_from_bytea` were executable by every role: unbounded bytes outside every table and the grant manifest. | Revoked from PUBLIC with F4. | `tests/db/only-the-ledger-and-the-queue-take-advisory-locks.test.ts` |
| F6 | Configuration (G41) | A paper worker or executor whose `ledger.spool_root` was a symbolic link into a directory of the live binding started and spooled into it: only the configured text was scanned for the other binding's token. | `checkSpoolRootBinding` resolves the real path before the spool opens and refuses `BINDING_MISMATCH`, naming only the key path. | `tests/tamper/paper-processes-refuse-every-live-value.test.ts`, `packages/runtime/src/ledger-ready.test.ts` |
| F7 | Test helpers | `tests/helpers/repo-files.ts` computed `REPO_ROOT` from `__dirname`, which under plain `node` came from the generated Prisma client's global, so a script outside Jest found the wrong root. | `resolve(import.meta.dirname, '..', '..')`. | every drill under `scripts/drills/phase-0/` (they find the verify CLIs through it) |
| F8 | Tests | `system-row.test.ts` wrote `SUCCESS 1` for a chain holding no record; after F2 that status row is a break, so verify-cli's `--all` test failed when the two shared a clone. | The test seals a real record and names its seq. | `packages/ledger/tests/db/verify-cli.test.ts` (`--all` exits 0 on the worker's clone) |
| M1–M14 | Tests (G36) | Fourteen mutants survived the first mutation run: each a behaviour no test pinned (below). | A test or a shared vector for each. | `scripts/drills/phase-0/mutations/*.json`, run by job `phase-0-drills.yml:mutations` |

The surviving mutants of the first run, and what now kills each:

| Mutant | Killed by |
| --- | --- |
| Python keys sorted by UTF-16 **little**-endian | vector "UTF-16 code units compare high byte first: U+0061 before U+0100" |
| Python decimal grammar matching non-ASCII digits (`\d` without `re.ASCII`) | decimal-string vectors U+0661, U+FF11, "1.٢" |
| TS and Python egress scanner: keys not scanned | egress vector "a whole assignment as the key of an object, its value an object" |
| Python egress pair line with `ensure_ascii` | `py/core/tests/test_egress_scan.py::test_the_key_value_line_keeps_non_ascii_as_typescript_does` |
| Python record hash: uppercase `prev_hash`, `seq=True` accepted | `py/core/tests/ledger/test_record_hash_vectors.py::test_refused_fields` |
| TS and Python verifier: genesis `prev_hash` not checked | fixture `genesisNotZero`; `test_a_genesis_prev_hash_that_is_not_zero_is_a_link_break` |
| TS verifier: unhashable row passes; non-canonical `payload_refs` pass; pages ending below `maxSeq` pass | `packages/ledger/src/verify/verify.test.ts` (three new cases; Python already had them) |
| TS notional with the multiplier in major units | `money.test.ts` "a multiplier that is not a whole number of dollars is used to the cent" |

Mutants written down as equivalent, with the reason in their spec: the TS NaN check (the
next line refuses NaN with the same code), the TS sparse-array line (the check above it
refuses every hole), both egress second-pass removals of invisible characters (no code
point's NFKC form contains one, Unicode 15.1), Python's written-at canonical comparison
(`Instant.parse` accepts only the canonical form), and Python's floor division in
`notional` (unreachable for an inexact product). "USD at scale 3" was dropped: both
languages refuse to load with it, a load-time fence rather than a test.

## What no check in Phase 0 can see (residual, by design)

Pinned as passing cases in `packages/ledger/tests/tamper/verifiers-agree.test.ts`, so a
change that starts detecting one is noticed. Each needs the owner role (`migrator_<binding>`,
whose secret is mounted into no service, OD-91) or the cluster superuser. The control is
the outside anchor of Steps 6a and 13d (OD-19).

- The tail cut and every status row of the chain deleted.
- The tail cut and `last_sealed_seq` rolled back by the owner.
- A chain with no status row, its tail cut.
- The tail cut and rewritten up to the old length.
- The last record's `written_at` changed and rehashed (nothing links to it).

## Filed, not fixed here

| Issue | Finding | Blocks |
| --- | --- | --- |
| #25 | The repair tool for a halted sealer (deferred to this review by 0d, D2), both languages | the first production sealer (7b) |
| #26 | The migration catalogue fingerprint of 0c2 (spec 2.3e) is not built; F4's ACL lives outside the migrations | 7b |
| #27 | G42: `packages/db` and `packages/runtime` are runtime dependencies of soak-frozen processes but not soak-frozen (owner decision) | the soak record (7d) |
| #28 | CI Python floats to the runner's 3.12.3 while images pin 3.12.16; Node and uv pins are invisible to Dependabot | nothing |

Informational: every role can change its own password (`ALTER ROLE CURRENT_USER PASSWORD`)
and its own session parameters. That is PostgreSQL's default and touches only its own
credential; a re-run of the bootstrap then reports `BOOTSTRAP_PASSWORD_MISMATCH`.
