# packages/db

The database client factory, the account seam, the repositories, the grant manifest and
the migration runner (Step 0c; `docs/roadmap/02-architecture.md` §3.4, §10). The root
[CLAUDE.md](../../CLAUDE.md) holds the index of every G rule, what enforces each one, the
working agreements and the commands; §11 holds the full text. This file names the rules
that bind this directory and the database tools beside it (`prisma/`, `scripts/db/`,
`tests/db/`, `tests/tamper/`, the harness in `tests/helpers/db/` and `tests/setup/db-*`).

## Rules that bind this directory

- **G1.** Money, price and quantity columns are `bigint` minor units; `numeric` only for
  rates and IV; no float type anywhere (`tests/guards/money-columns-are-integer-minor-units.test.ts`,
  and the catalog check in `tests/db/schema-hygiene.test.ts`).
- **G12.** Every client limit (pool size, connect, lock-wait and transaction timeouts) is
  a required option of `createDbClient`; a missing one refuses (`DB_CLIENT_CONFIG_INVALID`).
- **G37.** `account_id` is on every account table, opaque and drawn by the database. Only
  `validator` and `executor` hold SELECT on `broker_account_number`; no role holds
  table-level SELECT on `account`; no view and no SECURITY DEFINER function returns the
  number. Every Prisma model carries one `/// @scope` tag
  (`tests/guards/account-scoped-tables-carry-account-id.test.ts`).
- **G41.** Paper and live never mix: one role per base and binding, CONNECT only on its own
  binding's database, a `database_binding` row the `account` trigger checks, and a live
  migration that needs `--i-am-applying-a-promoted-manifest` until Step 7d.
- **G42.** "The schema version" of G42 is `schemaVersionOf` in `src/migrate/schema-version.ts`:
  the SHA-256 of the applied migrations' names and file hashes, in order. Whether
  `packages/db` joins G42's soak-frozen list and G51's money path is on the 0H review's list.
- **G35, G36.** Every structural rule here is a guard with a planted failure.
- **OD-94.** Migrations are forward-only (a fix is a new file) and reach a granivan
  database only through `scripts/db/migrate.ts`, one transaction per file, recorded in
  `granivan_migration`. Prisma's CLI only generates the client and drafts SQL; never
  `prisma migrate deploy|dev|reset|resolve` or `prisma db push|execute`
  (`tests/guards/migrations-run-only-through-the-runner.test.ts`). No process migrates on start.
- **G37 (the paper account row).** No application role writes `account` before Step 5f.
  The paper account's row is inserted once by `scripts/db/insert-paper-account.ts` (Step
  1b0, the owner's ruling of 2026-12-12), run by the owner as `migrator_paper` after the
  migrate command; it reads the account number from `ibkr-account-id-paper` and never
  prints it (`tests/tamper/paper-account-row-inserted-by-the-migrator.test.ts`).
- **OD-91.** A password is read from its secret file, never from a URL, an argv or a log.
  `createDbClient` checks the file before every transaction, so a bad file refuses before
  any socket opens, and its password callback never throws: a throw mid-handshake leaves a
  backend in `starting` until `authentication_timeout`, and every DROP DATABASE on the
  cluster waits behind it (`tests/db/login-auth.test.ts`).

## Migration safety (Step 0c2)

- **Merged migrations are never edited.** The `migration-safety` job (a required check)
  compares this change's `prisma/migrations` with main's (`MIGRATION_MERGED_EDITED`,
  `MIGRATION_OUT_OF_ORDER`), builds each binding from main's migrations then this
  change's, and again from this change's alone, through `scripts/db/migrate.ts` (live
  under its flag), and checks each history (`check-migration-history.ts`) and schema
  (`check-schema-drift.ts`: `prisma migrate diff` and enum order), plus the generated
  client (`check-prisma-client-fresh.ts`). Orchestrator: `scripts/db/migration-safety.ts`;
  recovery and codes: `docs/runbooks/failed-migration-recovery.md`.
- **Checks run only on throwaway databases**, as an ephemeral role (`granivan_check_<hex>`,
  SCRAM verifier, ten minutes, two connections, CONNECT on one database and
  `pg_read_all_data`, dropped after): a harness database with a run marker, or
  `granivan_<binding>` on a cluster marked by `scripts/db/mark-throwaway-cluster.ts`, which
  refuses any cluster that already holds a database. The role's password reaches Prisma's
  engine argv; no OD-91 role's password ever does.
- **One transaction per file:** no `COMMIT`, `BEGIN`, `CALL`, `CREATE INDEX CONCURRENTLY` or
  other statement that ends or cannot run in a transaction
  (`tests/guards/migration-files-run-in-one-transaction.test.ts`).
- **Enum members are appended only:** no `ADD VALUE … BEFORE/AFTER`, `RENAME VALUE`, renamed
  or dropped type, or enum DDL built at run time; the migrations' enums equal the schema's
  (`tests/guards/enum-members-are-append-only.test.ts`).
- **Indexes:** every table with `account_id` has an index, unique or key led by it
  (`tests/guards/account-tables-lead-with-account-id-index.test.ts`); every foreign key's
  columns lead one, or follow `account_id` in one (`tests/guards/foreign-keys-are-indexed.test.ts`).
- **Bounded reads:** every `findMany` names `take` (`tests/guards/find-many-is-bounded.test.ts`).
- **Exemptions** for the three guards above start empty; an entry needs a written reason
  of 25 characters or more, and an entry that matches nothing fails (`tests/helpers/exemptions.ts`).

## Layering

Prisma is called only from `src/repositories/`, built only by `src/client.ts`, with one
other seam: `packages/ledger/src/`, the ledger's one write seam (Step 0d), may call the
tagged `$queryRaw`/`$executeRaw` on a `Tx`. `pg` is loaded only by `scripts/db/` and
`tests/helpers/db/`
(`tests/guards/database-drivers-load-only-in-their-seams.test.ts`). A repository write takes
a `Tx`, which only `DbClient.transaction` makes, so a side write is on the caller's
transaction. A repository has no delete path, and every query on an account-scoped model
filters by `account_id` (`tests/guards/repositories-filter-by-account-and-never-delete.test.ts`).
A read names its columns: Prisma's default select names every column and the alias-only
roles hold three.

Step 1d's repositories: `TradingTriggerRepository.held` (the held rows, at most
`HELD_TRIGGER_LIMIT`, `truncated` past it; the state rule is `tradingStateOf` in
packages/core) and `ValidatorRepository` (the pending Proposals, the account's row lock
`validator_account_lock` taken FOR UPDATE before the count-then-write reads, the database
clock, the in-flight tickets, the peak NLV, and the verdict and ticket inserts).

## Roles and secret files

Group roles are NOLOGIN, named by the bare base (`desk`, `worker`, …); migrations grant
to them. LOGIN roles are `<base>_<binding>`, members of their group, with CONNECT on
their binding's database only. `migrator_<binding>` owns its database. `src/roles.ts` is
the list; `src/grants.ts` is what each may do, compared with the database both ways by
`tests/db/role-grants.test.ts`. A step that adds a table adds its grants in its
migration and its entry in `GRANTS` in the same pull request.

The queue (Step 0f) lives in the `pgboss` schema, outside Prisma: its migrations are
generated from the pinned pg-boss by `scripts/queue/write-pgboss-migration.ts`, its
grants are `PGBOSS_RELATION_GRANTS` in `src/grants.ts` (the worker only), compared both
ways by `tests/db/queue-privileges.test.ts`. The claim table `job_idempotency` and the
heartbeat `worker_heartbeat` are Prisma models; the heartbeat is written only through its
two SECURITY DEFINER functions.

One secret file per LOGIN role, `db-<base>-<binding>` (the binding is the last token),
written by `scripts/db/bootstrap-roles.ts`. Who reads which in production (0e and 7c must
match this):

| File | Read by |
| --- | --- |
| `db-desk-paper`, `db-desk-live` | `desk`, one process, both bindings; the live file is not opened while `LIVE_BINDING_ENABLED` is false (0e) |
| `db-worker-<b>`, `db-validator-<b>`, `db-validator_review-<b>`, `db-executor-<b>` | that process of binding `<b>` |
| `db-model_read-<b>` | `model-read-<b>` (Step 10a0) |
| `db-registrar-<b>` | `executor-<b>` after verifying a signature (G39), and the host console |
| `db-notifier-<b>`, `db-heartbeat-<b>` | the one `notifier` and `heartbeat` process |
| `db-collector-<b>`, `db-backtest-<b>` | the collector; the backtest runner (Step 3d) |
| `db-updater-<b>` | the `updater` launchd job (host secrets, no mount) |
| `db-licence_purge-<b>` | the host console, by hand (Step 6h) |
| `db-migrator-paper`, `db-migrator-live` | the migrate command only; mounted into no service |

`tests/guards/migrator-secret-named-only-by-db-tools.test.ts` refuses the migrator's name
or file outside the database tools, and `tests/guards/no-process-declares-a-migrator-secret.test.ts`
(Step 0e) refuses it in the process registry and in every `deploy/config` file. That is
the part of "the migrator credential is mounted in no service" (Step 0c hardening) that
can be checked before any Compose file exists; the Compose half is deferred:
DEFERRED-UNTIL: 2027-01-31 Steps 7b and 7c extend the no-migrator guard to the Compose
files, and remove this line. Step 7c changes it for `deploy/secrets.yaml`: a
`db-migrator-<b>` row with an empty service list passes, one naming a service fails.

## Writing a migration

1. Draft the DDL against a throwaway local database with `prisma migrate diff`; never
   against a granivan database and never with a production credential.
2. Write `prisma/migrations/<YYYYMMDDHHMMSS>_<name>/migration.sql` by hand: grants to the
   group roles, `SET search_path = pg_catalog, public` on every function, and
   `SELECT granivan_make_append_only('<table>');` (`appendOnlySql`) for an append-only table.
3. Mirror it in `prisma/schema/<model>.prisma`: one model per file, its `/// @scope` tag,
   `/// @append-only` where it applies, and every database default as
   `@default(dbgenerated("…"))`, except `now()`, which Prisma requires as `@default(now())`
   (`tests/tamper/prisma-schema-matches-migrations.test.ts`).
4. A later step that builds one of the authority tables (`device_registry`, `mandate`,
   `ladder_state`, `slot_authority`, `trading_state`, `promotion`) removes its line from
   `tests/fixtures/db/authority-fixtures.sql` in the same pull request. Step 1d built
   `trading_trigger` (`BUILT_AUTHORITY_TABLES` in `src/grants.ts`): `validator` and
   `executor` insert holds, only `executor` clears; Step 1g0 grants `worker` INSERT on the
   four columns a hold names and SELECT (the owner's ruling of 2026-12-22, so it places
   its calendar hold once), never UPDATE (OD-88); `desk` holds nothing on the table
   (`tests/db/authority-grants.test.ts`). Step 1g built `ladder_state`
   (append-only; `executor` SELECT and INSERT, the latest row per venue and strategy is
   the rung) and `executor_owner_command` (each owner command taken once, its outcome);
   `executor` may SELECT `owner_command`, and a hold coded HALT is refused to every role
   but `executor` (`trading_trigger_stamp`). Only the Executor's owner-control step clears
   a hold (`TradingTriggerRepository.clearCode`, `clearStructure`). Step 1g2 built
   `exit_intent` (the worker's ExitIntents: INSERT only, no SELECT, so its insert names no
   conflict target; once per structure, rule and New York day) and `exit_intent_event`
   (the executor's SELECT and INSERT: what it did with each), both append-only, and grants
   `worker` SELECT on `reconciliation`. Step 1h built the desk's six read projections
   (`desk_cycle`, `desk_order`, `desk_journal_event`, `desk_position`, `desk_trigger`,
   `desk_ledger_tail`; `DESK_VIEWS` in `src/grants.ts`): `desk` holds SELECT on the views and
   nothing on the tables under them. Each view names its columns, joins `account` (so it is
   never automatically updatable) and leaves out every column that can carry the broker
   account number or another licence's bytes (`order_body`'s `account_ref`, evidence, ledger
   payloads but a cycle's outcome fields); `apps/desk/tests/api.db.test.ts` reads every view
   for a planted reference. `DeskViewRepository` is their one reader. The step that adds `granivan_authority` to `TRADING_DATABASES`'s list (4c or
   4h) extends the authority-grant guard to that database.
5. `pg_restore` of `account` needs `--disable-triggers`: its trigger refuses a supplied id.

## The test harness

Every Jest and pytest run needs Postgres: the global setup fails closed
(`HARNESS_NOT_CONFIGURED`). Set `GRANIVAN_TEST_PG_HOST`, `_PORT`, `_SUPERUSER`,
`_SUPERUSER_FILE` and `_SECRETS_DIR` (a bootstrapped cluster). A developer who runs only
unit files may set `GRANIVAN_DB_HARNESS=off` in their own shell; no workflow or script
does (`tests/guards/db-harness-never-switched-off-in-ci.test.ts`).

Locally: run the pinned image of `deploy/postgres/Dockerfile` with
`POSTGRES_INITDB_ARGS="--auth-local=scram-sha-256 --auth-host=scram-sha-256"` on
127.0.0.1, write the superuser password to a 0400 file, then
`node scripts/db/bootstrap-roles.ts --binding both …` and `node scripts/db/migrate.ts`
for each binding, as `.github/workflows/ci.yml` does. Fetch the schema engine with its
hash (`.github/toolchain/prisma-schema-engine.sha256`; `darwin-arm64` for a Mac) and set
`PRISMA_SCHEMA_ENGINE_BINARY` before `npm ci`.

Tests connect as the role under test (`connectAs`, `dbClientAs`). A superuser or
migrator connection is made only through `withSuperuserForTamperTest`, from a tamper
directory (`tests/guards/privileged-db-connections-confined.test.ts`,
`tests/py/test_privileged_db_confined.py`):

| Language | Tamper directory | Helper |
| --- | --- | --- |
| TypeScript | `^(tests|packages/[^/]+/tests)/tamper/` | `withSuperuserForTamperTest` (`tests/helpers/db/tamper.ts`) |
| Python | `tests/py/tamper/` | `superuser_for_tamper_test` (`tests/py/db_tamper.py`) |

This is confinement by guard and by keeping the values out of the worker environment,
not by the operating system: the workers run as the same user as the setup.

A worker holds at most six connections; the setup refuses a run whose worst case,
`(maxWorkers + 2) × 6 + 4`, exceeds the server's non-reserved connections
(`HARNESS_CONNECTION_BUDGET_EXCEEDED`): lower `--maxWorkers` or raise `max_connections`.

A Dependabot bump of `deploy/postgres/Dockerfile` fails
`tests/guards/postgres-image-pinned-once.test.ts` until the two `image:` lines of
`.github/workflows/ci.yml` name the same reference; edit them in that pull request.

## Codes of the tools off the order path

The codes the database raises to a writer, and `LIVE_MIGRATION_NOT_ALLOWED`, are rows of
§6.3.1. These belong to the tools:

| Code | Raised by | Meaning |
| --- | --- | --- |
| `DB_CLIENT_CONFIG_INVALID` | `createDbClient` | A missing, unknown or out-of-range option |
| `DB_PASSWORD_FILE_INVALID` | `readPasswordFile` | Not absolute, missing, not a file, group/world-readable, empty, over 256 bytes, or holds a newline or NUL |
| `ACCOUNT_ID_INVALID` | `parseAccountId` | Not a lowercase version 4 UUID |
| `OWNER_COMMAND_TEXT_NOT_CANONICAL` | `OwnerCommandRepository.append` | The assertion text is not canonical JSON |
| `OWNER_COMMAND_NOT_WRITTEN` | `OwnerCommandRepository.append` | The insert wrote no row |
| `RECONCILED_STATE_NOT_WRITTEN` | `ReconciledStateRepository.append` | The insert wrote no row (Step 1c) |
| `VERDICT_NOT_WRITTEN`, `TICKET_NOT_WRITTEN` | `ValidatorRepository` | The insert wrote no row, or the account lock row or the database clock did not answer (Step 1d) |
| `JOURNAL_NOT_WRITTEN`, `LEASE_NOT_WRITTEN` | `ExecutorRepository` | A journal, event, nonce or refusal insert wrote no row, or the lease row or the database clock did not answer (Step 1e). A settle that updates zero rows is `JOURNAL_STATE_CONFLICT`, an order-path row of §6.3.1 |
| `JOURNAL_NOT_WRITTEN` | `ReconcilerRepository` | An execution, fill, reconciliation or finding insert wrote no row (Step 1e2: `order_execution`, `order_fill`, `reconciliation`, `reconciler_finding`, each append-only, the executor's INSERT and SELECT only). A finding is kept once per account, kind and subject; a second insert of one is not an error, it answers `created: false` |
| `RECORD_NOT_MARKED` | `RecorderRepository.markSealed` | The mark of a sealed Executor row wrote no row (Step 1f: `recorder_seal`, append-only, the executor's INSERT and SELECT only). A second mark of one row is refused by its primary key, which rolls back the seal it came with |
| `EXIT_INTENT_NOT_WRITTEN` | `ExitIntentRepository.emit` | The worker's ExitIntent insert wrote neither one row nor none (Step 1g2: `exit_intent`, append-only, the worker's INSERT only, no SELECT; a second insert of one structure, rule and day is not an error, it answers `false`). The executor's `exit_intent_event` record answers `created: false` for a repeated (intent, kind, subject) |
| `MIGRATION_NAME_INVALID`, `MIGRATION_MISSING`, `MIGRATION_EDITED`, `MIGRATION_OUT_OF_ORDER`, `MIGRATION_FAILED` | the runner | A bad name; an applied file gone or changed; an unapplied file older than the newest applied; a file that failed and rolled back |
| `MIGRATE_ARGS_INVALID`, `MIGRATE_DATABASE_NAME_REFUSED` | the migrate command | An unknown flag, a password or URL argument; a database outside its binding |
| `PAPER_ACCOUNT_ARGS_INVALID`, `PAPER_ACCOUNT_DATABASE_REFUSED`, `PAPER_ACCOUNT_SECRET_INVALID`, `PAPER_ACCOUNT_CONFLICT` | the paper account command | An unknown flag, a password, URL or account-number argument, a bad alias; a database that is not paper's; an account-id file that is loose, empty or not an account number; another account row already there. Nothing is written when any is raised |
| `BOOTSTRAP_REQUIRES_SUPERUSER`, `BOOTSTRAP_SECRETS_DIR_UNSAFE`, `BOOTSTRAP_ROLE_UNEXPECTED`, `BOOTSTRAP_SECRET_FILE_MISSING`, `BOOTSTRAP_PASSWORD_MISMATCH`, `BOOTSTRAP_DATABASE_UNEXPECTED` | the bootstrap | Nothing is changed when any is raised |
| `REAPER_NAME_REFUSED` | the reaper | `granivan_paper` and `granivan_live` are never dropped |
| `HARNESS_NOT_CONFIGURED`, `HARNESS_NOT_INITIALISED`, `HARNESS_PRIVILEGED_ROLE_REFUSED`, `HARNESS_TAMPER_OUTSIDE_TAMPER_DIR`, `HARNESS_CONNECTION_BUDGET_EXCEEDED`, `HARNESS_SETUP_FAILED` | the test harness | See above |
