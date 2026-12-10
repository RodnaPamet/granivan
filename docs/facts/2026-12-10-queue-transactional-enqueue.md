# CI-13

- Statement: With `pg-boss` 12.41.0 on PostgreSQL 18.7, `send(name, data, { db: fromPrisma(tx) })` inside a Prisma interactive transaction (granivan's `QueueTxPort`, `$queryRawUnsafe`) writes the job row on that transaction's connection: a rollback leaves no job (`getJobById` returns null) and a commit leaves one `created`; a ledger record sealed by `sealInTransaction` on the same transaction commits or rolls back with it, and so do the claim row and the heartbeat (`apps/worker/src/queue/pgboss-adapter.test.ts`, `run-job.test.ts`). `send` still reads the queue's policy through pg-boss's own pool (`getQueueCache`), so the client must be started first: before `start()` it throws "Database not opened". `complete` through the same port commits with the caller's writes. pg-boss previews at most 1000 occurrences of a cron per call ("count must be an integer between 1 and 1000").
- Confidence: high
- Source: the Step 0f tests named above, run against the local pinned Postgres 18.7, and the spawned worker test (`apps/worker/tests/start.process.test.ts`)
- Measured: 2026-12-10
- Binds: 0f
