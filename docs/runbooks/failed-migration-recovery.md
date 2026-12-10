# Failed migration recovery

What to do when a migration fails, or when the `migration-safety` job reports a history
finding, for either binding. Adapted from inflect-compliance's runbook of the same name,
for granivan's own runner (OD-94): it applies each file of `prisma/migrations` in one
transaction and records the file's name and SHA-256 in `granivan_migration` when the file
commits. A file that fails rolls back and leaves no row, so there is no "failed row" to
resolve: the fix is always a new migration file, never an edit and never a row written by
hand.

## Rules

- Migrations are forward-only. A merged migration is never edited, renamed or removed
  (`MIGRATION_MERGED_EDITED`); a fix is a new file whose name sorts after every merged one.
- Only `scripts/db/migrate.ts` applies a migration. Never `prisma migrate deploy`, `dev`,
  `reset` or `resolve`, never `prisma db push` or `execute`, and nothing migrates on start.
- Never write, edit or delete a `granivan_migration` row by hand. A row the migrator did
  not write is a finding (`MIGRATION_APPLIED_BY_UNEXPECTED`).
- A file runs in one transaction: no `COMMIT`, `BEGIN`, `CREATE INDEX CONCURRENTLY` or
  other statement that ends or cannot run in one
  (`tests/guards/migration-files-run-in-one-transaction.test.ts`).
- An enum value added by `ALTER TYPE … ADD VALUE` cannot be used before its transaction
  commits, so a file that adds a value cannot use it; use it in a later file.
- Live: the migrate command refuses `--binding live` without
  `--i-am-applying-a-promoted-manifest` (Step 7d replaces the flag with the promoted-manifest
  check, G31). Recover live only from a promoted manifest that carries the fix.

## A migration failed during a migrate run

The command printed `MIGRATION_FAILED: <file>: <SQLSTATE> <message>` and exited non-zero.

1. Nothing of that file is applied and no row was written (one transaction per file).
   Earlier files of the same run that committed stay applied, with their rows.
2. Read the SQLSTATE and the message. Fix the cause in a **new** migration only if the
   failing file was already merged; if it is on an unmerged branch, fix the file itself.
3. Re-run the migrate command for that binding: it applies the remaining files in order.

```bash
node scripts/db/migrate.ts --binding paper --host <h> --port <p> --secrets-dir <dir>
node scripts/db/migrate.ts --binding live --i-am-applying-a-promoted-manifest \
  --host <h> --port <p> --secrets-dir <dir>
```

## A history finding

`scripts/db/check-migration-history.ts` compares one database's `granivan_migration` with
the files. It runs only on a throwaway database (a harness database with a run marker,
or `granivan_<binding>` on a cluster marked by `scripts/db/mark-throwaway-cluster.ts`), as
an ephemeral read-only role.

| Code | Meaning | What to do |
| --- | --- | --- |
| `MIGRATION_HISTORY_EMPTY` | no row: the database was never migrated | run the migrate command |
| `MIGRATION_APPLIED_MISSING <name>` | a row whose file is gone: a merged file was deleted or renamed, or a row was written by hand | restore the file from main; never delete the row |
| `MIGRATION_APPLIED_EDITED <name>` | a row whose SHA-256 differs from its file: a merged file was edited | restore the file from main and put the change in a new file |
| `MIGRATION_PENDING <name>` | a file with no row: a run stopped on a failing file, or the database is behind | see "A migration failed" above |
| `MIGRATION_APPLIED_BY_UNEXPECTED <name> <role>` | a row not written by `migrator_<binding>`: a repaired failure or a forgery | treat the database as untrusted; rebuild it from the migrations and investigate |
| `MIGRATION_HISTORY_UNORDERED` | the applied names are not a prefix of the files in byte order | a file was inserted before a merged one; rename the new file to sort last |

## Drift

`scripts/db/check-schema-drift.ts` compares a database built by the runner with the Prisma
schema (`prisma migrate diff`, no shadow database) and the enum member order.

- `MIGRATION_SCHEMA_DRIFT`: the schema and the migrations disagree. If the schema changed,
  add the migration; if the migration made an object the schema does not declare, declare
  it (a database default as `@default(dbgenerated("…"))`, `packages/db/CLAUDE.md`).
- `MIGRATION_ENUM_ORDER_DRIFT`: an enum's members differ in order or set; enum members are
  only ever appended (`tests/guards/enum-members-are-append-only.test.ts`).

## Codes of the migration-safety job

| Code | Exit | Raised by |
| --- | --- | --- |
| `MIGRATION_CHECK_TARGET_INVALID` | 2 | every database check: the database does not fit its binding |
| `MIGRATION_CHECK_UNAVAILABLE` | 2 | every database check: no connection, or a tool failed |
| `MIGRATION_CHECK_NOT_THROWAWAY` | 2 | every database check: refused before any role is made |
| `MIGRATION_CHECK_WRONG_BINDING` | 2 | every database check: `database_binding` is not this binding |
| `MIGRATION_CHECK_ROLE_LEFT` | 2 | every database check: its check role could not be dropped |
| `MIGRATION_CLUSTER_NOT_EMPTY` | 2 | `mark-throwaway-cluster.ts`: the cluster already holds databases |
| `MIGRATION_CHECK_BINDING_MISSING` | 2 | the orchestrator: the database list lacks paper or live |
| `MIGRATION_BASE_MISSING`, `MIGRATION_DISPATCH_NOT_MAIN` | 2 | `resolve-base.ts`, `check-migrations-unedited.ts` |
| `MIGRATION_BASE_HAS_NO_MIGRATIONS` | 2 | `check-migrations-unedited.ts` |
| `MIGRATION_MERGED_EDITED`, `MIGRATION_LOCK_CHANGED` | 1 | `check-migrations-unedited.ts` |
| `MIGRATION_OUT_OF_ORDER`, `MIGRATION_NAME_INVALID` | 1 | `check-migrations-unedited.ts` (0c's runner raises them too) |
| the history codes above | 1 (empty: 2) | `check-migration-history.ts` |
| `MIGRATION_SCHEMA_DRIFT`, `MIGRATION_ENUM_ORDER_DRIFT` | 1 | `check-schema-drift.ts` |
| `MIGRATION_SCOPE_EMPTY` | 2 | `check-schema-drift.ts`: no table to compare |
| `PRISMA_CLIENT_MISSING`, `PRISMA_CLIENT_NONDETERMINISTIC` | 2 | `check-prisma-client-fresh.ts` |
| `PRISMA_CLIENT_STALE` | 1 | `check-prisma-client-fresh.ts`: run `npm run db:generate` |

## Running the job's checks by hand

On a throwaway cluster of the pinned image (`packages/db/CLAUDE.md`, "The test harness"):

```bash
node scripts/db/mark-throwaway-cluster.ts --host 127.0.0.1 --port <p> --superuser postgres \
  --superuser-password-file <file>                      # before the bootstrap
node scripts/db/bootstrap-roles.ts --binding both --host 127.0.0.1 --port <p> \
  --superuser postgres --superuser-password-file <file> --secrets-dir <dir>
node scripts/db/migration-safety.ts --base origin/main --host 127.0.0.1 --port <p> \
  --superuser postgres --superuser-password-file <file> --secrets-dir <dir> --work <tmp>
```
