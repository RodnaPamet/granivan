# CI-7

- Statement: On PostgreSQL 18.7 (the pinned image) with Prisma 7.10.1, `prisma migrate diff --from-config-datasource --to-schema prisma/schema --script --exit-code`, connected as a LOGIN role that holds only CONNECT on the database and membership of `pg_read_all_data`, exits 0 and prints "-- This is an empty migration." for a database built from granivan's five migrations alone, for both bindings. It exits 2 and names the object for a schema field with no migration (`ADD COLUMN "nickname"`) and for an index made in the database alone (`DROP INDEX "planted_sql_only"`). The migration-safety orchestrator's full plan (both bindings, upgraded and fresh builds, 23 steps) ran in 7.2 s of wall time on one local cluster; the CI job's time is read from the pull request's run.
- Confidence: high
- Source: `tests/tamper/migration-safety/schema-drift.test.ts` and a local run of `node scripts/db/migration-safety.ts` against a fresh container of the pinned image, both in the Step 0c2 session on 2026-12-10
- Measured: 2026-12-10
- Binds: 0c2
