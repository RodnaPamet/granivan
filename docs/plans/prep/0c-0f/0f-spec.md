# Step 0f design spec: Postgres job queue, observability interface and shutdown

Written 2026-12-09 against granivan main at `306a098` ("Roadmap: record the owner rulings of
2026-12-09 (H2) (#10)"), read from the frozen copy `/home/user/granivan-main-ro`. Nothing in any
repository was changed.

Sources used, and how they are cited:

- `phase-00:<line>`: `docs/roadmap/phases/phase-00-foundation.md` (the 0f prompt is lines 1665-1840).
- `arch:<line>`: `docs/roadmap/02-architecture.md`.
- `plan:<line>`: `docs/plans/phase-0-plan.md` (§5.8 is lines 509-571).
- `facts:<id>`: `prep2/facts-0c2-0f.md`, registry and tarball facts read 2026-12-09.
- `0c-spec`, `0d-spec`, `0d2-spec`, `0e-spec`: the sibling specs in `prep2/`; `0b2-spec`:
  `prep/0b2-spec.md`. They are designs, not merged code.
- `pgb:<file>:<line>`: pg-boss 12.41.0's shipped `dist/`, unpacked at
  `prep2/dl/npm-pack/x-pg-boss-12.41.0/package/dist/`, read statically. **No pg-boss or
  graphile-worker code was run**, and no database was probed for the queue.
- `inflect:<path>:<line>`: `/home/user/inflect-compliance`, read only.
- `0a2-wip`: `/home/user/granivan-0a2` at `a4a5d1b` (branch `step-0a2`, not merged), read only to
  learn the pattern-file format. Everything taken from it is marked "depends on 0a2 as merged".

Marks used below: **[0a2]**, **[0b2]**, **[0c]**, **[0d]**, **[0d2]**, **[0e]** mean "depends on
that step as merged". **(new code)** marks an error code that is not in arch §6.3.1 or in the
0e spec's list. **(measure)** marks a claim 0f must measure before relying on it.

---

## 1. Read-as-built checks

The prompt asks for three checks before any change (`phase-00:1682-1686`). All three fail at
`306a098`: the parts are designed in sibling specs but not merged. Under §13.3 the step stops and
reports until 0c, 0d and 0e merge (plan line 515: "stop | 0e and everything before it | Not
merged | Wait.").

| # | Check | As built at 306a098 | Evidence | Reading |
|---|---|---|---|---|
| R1 | Process skeletons with livez, readyz and SIGTERM handling (0e) | Absent. Every app and service is a two-line placeholder. No `packages/runtime`. | `apps/worker/src/index.ts:1-2`, `services/executor/src/index.ts:1-2`, `services/validator/src/index.ts:1-2`; `ls packages` → `core ledger ui` | **[0e]**. 0f designs against 0e-spec names: `startProcess`, `ReadyCheck`, `CheckName`, `runReadiness`, `installShutdown`, exit statuses 0/64/65/66/69/70 (`0e-spec` 2.1-2.1.2). |
| R2 | `sealInTransaction` (0d) | Absent. | `packages/ledger/src/index.ts:1-2` (placeholder) | **[0d]**. Design uses `sealInTransaction(tx, record, registry, {lockTimeoutMs})`, `Sealer.stop()`, `SealerChildHandle.stop()`, `prepareRecord` (`0d-spec` 2.4.6, 2.4.9, 2.8.1-2.8.2). |
| R3 | The roles of arch §3.4 (0c) | Absent. No `prisma/`, no `packages/db`. | `ls prisma packages/db` → no such file | **[0c]**. Design uses 0c's 13 NOLOGIN group roles named by base (`worker`, `executor`, …), LOGIN roles `<base>_<binding>`, migrators `migrator_paper` / `migrator_live`, and its `GRANTS` manifest test (`0c-spec:368-374`, `:1101-1124`, `:1244-1245`). The prompt's `granivan_migrator` is read as "the migrator of the binding" (plan line 516). |
| R4 | `.secret-patterns` and its no-hit vectors (0a2) | Absent on main. Exists on the unmerged 0a2 branch: format `id \| regex \| flags`, ASCII subset shared by JS and Python `re`, matched per line, 17 rules (`grep -c '^[a-z]'`), vectors at `evals/secret-patterns/vectors.json` with `must_fire` (61) and `must_not_fire` (61). | `ls .secret-patterns` on main → absent; `0a2-wip:.secret-patterns:1-58`; `python3 -I` over the vector file | **[0a2]**. Two facts shape the scanner (§2.8): rules are **name-anchored** and **line-oriented**, and the file honours a `pragma: allowlist secret` line comment. |
| R5 | Clock and Instant (0b2) | Absent. `packages/core/src` holds canonical-json, content-id, decimal-string, ed25519, json-parse and dev-model-budget only. | `ls packages/core/src` | **[0b2]**. Design uses `Clock { now(): Instant; monotonicNs(): bigint }`, `FixedClock`, `SteppingClock`, Python `Clock` protocol (`0b2-spec:1043-1060`). 0b2 does **no** time-zone conversion (`0b2-spec:238-239`), so 0f owns the New York date seam (§2.3.4). |
| R6 | A console / print ban | None. ESLint config has no `no-console` (20 lines, no `local` plugin); ruff selects `E F W I B UP N S RUF` (no `T20`). | `eslint.config.mjs`; `pyproject.toml:25` | 0f adds both (§2.5.5). |
| R7 | `WORKER_STALE` exists as a code | Not in arch §6.3.1 and not in any doc but the prompt and plan. | `grep -rn WORKER_STALE docs` → `phase-00:1720`, `plan:511,544` only | **(new code)**, `orderPath: false` (§2.10). |
| R8 | `LEDGER_PAYLOAD_SECRET` exists | Yes, the last row of §6.3.1: "every ledger writer … refused, never written redacted". | `arch:897` | Wire it (§2.8.5). |
| R9 | Job queue paragraph and roles | Only BRAIN enqueues; an enqueue may share a transaction with that process's ledger write; Executor and Validator neither enqueue nor take work. Worker row: "queue tables". | `arch:150-154`, `arch:184`, G48 `arch:1445-1447` | Matches the prompt. |
| R10 | Metrics and logs home | "Metrics live in Postgres. There is no trace backend in v1. Logs are kept 30 days. Logs carry ids and codes, never keys or vendor payloads." | `arch:1740-1743` | 0f ships interfaces and sinks only; no exporter. |
| R11 | Layout | `apps/worker` holds the Postgres job queue; `py/core` holds the egress scanner; model-slot directory `apps/worker/src/model-slots/`; `packages/model-client`. | `arch:1205`, `:1218-1219`, `:1231` | Paths below follow it. |
| R12 | Worker package | No dependencies; `main: src/index.ts`. | `apps/worker/package.json` | pg-boss goes here only. |
| R13 | Jest | SWC transform to CommonJS, `testMatch **/*.test.ts`, no `transformIgnorePatterns`. | `jest.config.mjs:2-16` | pg-boss is ESM-only (§5); see §2.1.4. |
| R14 | CI | Jobs `lint`, `typecheck`, `test-ts`, `test-py`, `roadmap`, `audit`, `schema-drift` (runs `npm run schemas:check`), `required-checks`; each `timeout-minutes: 10` but `required-checks` (5). No Postgres service yet. | `.github/workflows/ci.yml:27-136` | **[0c]** adds the Postgres service. |
| R15 | Schema pipeline | Zod in `packages/core/schemas/` → JSON Schema → pydantic in `py/core/src/granivan_core/generated/`, `--check` in `schema-drift`. | `packages/core/scripts/schema-pipeline.ts:1-10` | The log-line schema goes through it (§2.5.1). |
| R16 | Deferral markers | `(deferral marker) YYYY-MM-DD`; the guard fails after the date. | `tests/guards/lib/deferrals.ts:1-17` | Used for the account-shape fact and the deferred items. |
| R17 | Unicode tables | Node 26.14.0: Unicode 17.0, ICU 78.3, tz 2026e, `typeof Temporal` = `object`. System `python3`: 3.13.18, Unicode 15.1.0. The repository pins Python 3.12 (`.python-version`); plan line 533 reads 3.12.13 = Unicode 15.0 (not re-read today). | `node -p process.versions…`; `python3 -I -c 'import unicodedata…'`; `.python-version` | Vectors use code points stable since Unicode 15.0 (§2.8.2). |

---

## 2. Design

### 2.0 Layout

```
apps/worker/src/queue/
  pgboss-adapter.ts          the only module that imports pg-boss (and @opentelemetry/api, never directly)
  envelope.ts                JobEnvelope {v, payload, trace, idempotencyKey}; parse/strip
  job-classes.ts             JobClass union + JOB_HANDLER_REGISTRY (was "executor registry")
  schedules.ts               SCHEDULES table: cron (America/New_York), reason, missed policy
  register-schedules.ts      schedule every row; unschedule orphans
  enqueue.ts                 enqueue(tx, jobClass, payload, opts) with the idempotency claim
  run-job.ts                 runJob(): claim, handler, heartbeat, complete in one transaction
  period.ts                  nyCalendarDate(instant) — the seam 1g0 rebinds to the trading date
  fan-out.ts                 per-item failure isolation, per-item keys
  heartbeat.ts               recordHeartbeat (SQL function call); workerHeartbeatChecks (ReadyCheck)
  staleness.ts               pure staleness rule over a cron + last finish + now
  start.ts                   startQueue(config, deps): create/update queues, schedules, workers
  stop.ts                    queue stages for the shutdown list
  jobs/sample-daily-seal.ts  the sample job (seals one record a NY date)
apps/worker/src/model-slots/  (empty; .gitkeep) — scope of local/no-raw-prompt-logging
packages/core/src/observability/
  log.ts                     Logger, createLogger, LineSink, levels incl. PAGE
  redact.ts                  redactFields (key-name and value-pattern redaction)
  metrics.ts                 MetricSink, METRICS table, closed label keys/values, noop + in-memory
  trace.ts                   TraceCarrier, Tracer, Span (no exporter), noop + in-memory
packages/core/src/shutdown.ts         pure stage runner runStages()
packages/core/src/egress-scan.ts      scan(value) -> rule ids
packages/core/src/secret-patterns-load.ts  parser for the generated rule table (shared with 0a2's matcher)
packages/core/src/generated/secret-patterns.ts   generated from .secret-patterns
packages/core/schemas/log-line.ts     Zod schema of one log line (through the 0b pipeline)
packages/runtime/src/shutdown.ts      process wiring (replaces 0e's installShutdown) [0e, OD-A]
py/core/src/granivan_core/egress_scan.py
py/core/src/granivan_core/log.py
py/core/src/granivan_core/generated/secret_patterns.py   generated
py/core/src/granivan_core/generated/log_line.py          generated by the existing pipeline
evals/egress-scan/vectors.json        shared TS/Python vectors
eslint-rules/rules/no-raw-prompt-logging.js (+ .d.ts, RuleTester test)   [0a2 plugin]
prisma/migrations/<ts>_queue_pgboss_schema/migration.sql
prisma/migrations/<ts>_queue_grants_and_tables/migration.sql
docs/facts/<date>-queue-*.md, <date>-broker-account-shapes.md
docs/implementation-notes/<date>-0f-queue-observability-shutdown.md
```

`packages/runtime` is 0e's proposal (0e-spec OD-A). If 0e does not create it, the process wiring of
§2.7 lives in each main and the pure runner stays in `packages/core`.

### 2.1 Item 1: queue choice, pin, schema install

#### 2.1.1 Choice: pg-boss 12.41.0

Compared on the prompt's tests (facts N1-N7, B1-B12, G1-G8; all read 2026-12-09):

| Test | pg-boss 12.41.0 | graphile-worker 0.18.1 |
|---|---|---|
| Licence | MIT (`facts:N2`); tree MIT/ISC/Apache-2.0 plus type-fest `(MIT OR CC0-1.0)` (`facts:1.3`) | MIT (`facts:G1`); tree includes argparse 2.0.1 `Python-2.0`, outside the 0a2 allowlist (`facts:G8`) |
| Latest release | 2026-12-04 (`facts:N1`) | 2026-12-02 (`facts:G1`) |
| Postgres | "13 or higher", no upper bound stated; 18.7 not stated by number (`facts:N3`) **(measure on 18.7)** | 12+ by code check (`facts:G3`) **(measure)** |
| Same-transaction enqueue with Prisma | `send(…, { db: fromPrisma(tx) })`, Prisma 7 + `@prisma/adapter-pg` (`facts:B10`) **(measure)** | SQL function `graphile_worker.add_job(…)` via `$executeRaw` (`facts:G6`) **(measure)** |
| Objects created | 11 tables, 6 functions, 1 enum, 2 date partitions (`facts:B9`, `B7`) | 4 `_private_*` tables + functions, triggers, a type, a `migrations` table (`facts:G5`) |
| Start-up install can be turned off | Yes: `migrate: false` (`facts:B3`) | No option; only a graphile-config plugin middleware can intercept (`facts:G4`). Counts against it (prompt). |
| Retry default | 2 attempts, delay 0, no back-off (`facts:B5`) | 25 attempts, exp back-off (`facts:G7`) |
| Against | One maintainer; schema version 40 → 48 in about three months (`facts:N1,N7`) | Pre-release dependency range `graphile-config ^0.0.1-beta.16` (`facts:G2`) |

Decision: **pg-boss**. The deciding tests are the start-up off-switch and the licence tree. The
churn is handled by the schema equality test (§2.1.3): a bump without a matching migration fails
CI.

Fact files (one per finding, `docs/facts/<YYYY-MM-DD>-<slug>.md`, ids taken with
`build-facts.mjs --next`): `queue-pgboss-registry`, `queue-graphile-worker-registry`,
`queue-install-at-start` (both libraries; measured: pg-boss with `migrate:false` on an empty
database throws at `start()`; graphile-worker issues DDL at `run()`), `queue-postgres-18-7`
(both install and run a job on 18.7), `queue-prisma-transactional-enqueue` (rollback leaves no
job), `queue-retry-defaults`, `queue-objects` (the catalogue list). graphile-worker is measured in
a scratch directory outside the repository lockfile; it is never added to `package.json`.

#### 2.1.2 Pins

`apps/worker/package.json` only, exact: `"pg-boss": "12.41.0"`, `"@opentelemetry/api": "1.10.0"`
(pinned directly because pg-boss loads it at run time and the pin guard ignores peers,
`facts:N6`). `pg` 8.23.1 dedupes with 0c's pin **[0c]**. Lockfile regenerated, never hand-merged
(plan §2.1).

Dependabot: add an `ignore` entry for `pg-boss` in `.github/dependabot.yml` (plan task 2). A bump
is a hand PR that regenerates the schema migration (§2.1.3). Technical default; see §8.

#### 2.1.3 Schema installed by migrate

Migration `prisma/migrations/<ts>_queue_pgboss_schema/migration.sql`, run by `migrator_<b>`:

```sql
SET search_path = pg_catalog, public;
CREATE SCHEMA pgboss;                         -- owned by migrator_<b>
REVOKE ALL ON SCHEMA pgboss FROM PUBLIC;
-- generated: getConstructionPlans('pgboss', { createSchema: false }) of pg-boss 12.41.0,
-- written by scripts/queue/write-pgboss-migration.ts, never hand-edited
<plan text>
```

- The generator script `scripts/queue/write-pgboss-migration.ts` imports pg-boss's exported
  `getConstructionPlans` (`facts:B8`), writes the migration body, and has `--check` mode. The text is
  date-independent; its effect is not (`queue_stats_YYYYMMDD` partitions for the install day and the
  next, `facts:B7`).
- 0c2's drift and enum checks scope to the Prisma-modelled schema `public` (plan line 516). If 0c2
  merged first, 0f adds `pgboss` to its excluded schemas in the same PR **[0c2]**.
- `ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC` (0c-spec:493) applies to the
  six pg-boss functions too, so EXECUTE is granted explicitly (§2.2.2).

**Equality test** (`tests/db/queue-schema-equals-plan.test.ts`): in a scratch database, as the
harness superuser, run `CREATE SCHEMA pgboss` and the live `getConstructionPlans(...)` of the
installed pg-boss. Snapshot both schemas from the catalogue and compare:

- relations (`pg_class` kind, persistence, partition key via `pg_get_partkeydef`, partition bounds
  via `pg_get_expr(relpartbound)`), columns (`pg_attribute`: name, type via `format_type`, not-null,
  default via `pg_get_expr`), constraints (`pg_get_constraintdef`), indexes (`pg_get_indexdef`),
  functions (`pg_get_functiondef`), types and enum labels in order, and `SELECT version FROM
  pgboss.version`;
- names matching `^queue_stats_[0-9]{8}$` are replaced by `queue_stats_<date>`, and their bound
  expressions' date literals likewise.

A pg-boss bump changes the live plan and the version row, so the old migration no longer equals
it. Detector of last resort for drift: `detectSchemaDrift()` is not used, because its
`extraIndexes` "does not make the schema not ok" (`facts:B8`).

**Worker start-up**: constructor options (§2.1.4) set `migrate: false`. `start()` "throws when the
schema isn't installed or is older" (`facts:B3`). The adapter maps that throw to
`QUEUE_SCHEMA_MISMATCH` **(new code)** and the main exits 70. A **newer** schema starts with a
`schema_newer` warning (`facts:B3`); the adapter treats that warning event as the same refusal (a
worker older than the schema is a deploy error).

**Rollback**: revert the code; a forward migration `<ts>_queue_drop` running `DROP SCHEMA pgboss
CASCADE` and dropping `job_idempotency`, `worker_heartbeat` and `worker_heartbeat_record`. No job has
real effect before Phase 1. (`getUninstallPlans` is an alternative; `DROP SCHEMA … CASCADE` is
simpler and complete for a schema owned only by pg-boss.)

#### 2.1.4 The adapter (`pgboss-adapter.ts`)

The only file under `apps/**`, `services/**` or `packages/**` that imports `pg-boss`. A lint rule
(`no-restricted-imports` with `paths: ['pg-boss']`, overridden off for this one file) and the G48
guard (§2.2.3) hold it.

```ts
export interface QueueDbOptions {           // from 0e config, password from a file (OD-91)
  readonly host: string; readonly port: number; readonly database: string;
  readonly user: string; readonly password: string;   // read by 0e's secrets reader; never a URL
  readonly poolSize: number; readonly applicationName: string;  // `<process>-queue`
}
export function createQueueClient(o: QueueDbOptions, events: QueueEventSink): QueueClient;

export interface QueueClient {
  start(): Promise<void>;                                   // migrate:false; throws QUEUE_SCHEMA_MISMATCH
  ensureQueue(name: JobClass, policy: JobClassPolicy): Promise<void>;   // createQueue + updateQueue
  send(tx: Tx, name: JobClass, envelope: JobEnvelope, policy: JobClassPolicy): Promise<string>; // job id
  schedule(row: ScheduleRow, policy: JobClassPolicy): Promise<void>;
  schedules(): Promise<readonly { name: string; key: string }[]>;
  unschedule(name: string, key: string): Promise<void>;
  work(name: JobClass, concurrency: number, handler: (job: ClaimedJob) => Promise<void>): Promise<string>;
  completeIn(tx: Tx, name: JobClass, jobId: string): Promise<void>;
  offWork(name: JobClass): Promise<void>;
  stop(timeoutMs: number): Promise<void>;                   // stop({ graceful: true, close: true, timeout })
  previewSchedule(cron: string, from: Date, count: number): Date[];   // tz fixed to America/New_York
}
```

Constructor options, all explicit:

| Option | Value | Why |
|---|---|---|
| `migrate` | `false` | No process migrates on start (prompt; `facts:B3`). |
| `createSchema` | `false` | The migration creates it. |
| `schema` | `'pgboss'` | Fixed. |
| `supervise` | `true` | Maintenance (expiry, retention deletes) must run somewhere; the worker is the only queue process. Grants derived to match (§2.2.2). |
| `schedule` | `true` | The worker owns schedules. |
| `registerInstance` | `false` | Not needed for any feature 0f uses; fewer grants. **(measure)** that `supervise:true` with `registerInstance:false` still runs `deleteOldInstances` and therefore needs SELECT/DELETE on `pgboss.instance` (`facts:B4`). |
| `reindex` | `false` | No runtime DDL; a non-owner never rebuilds anyway (`facts:B4`). |
| `persistQueueStats` | `false` | No run-time partition DDL (`facts:B7`). |
| `persistWarnings` | `false` | No writes to `warning`. |
| `useListenNotify` | `false` | No LISTEN; avoids "unprivileged LISTEN" (plan line 571). |
| `monitorVacuum` | `false` | Not needed in 0f. |
| `openTelemetry` | `{ enabled: false }` | granivan's own carrier (§2.6); pg-boss never touches the `trace_context` column. |
| `clock` | unset | Tests only (`facts:B11`). Tests of schedules may set it. |
| connection | `host`, `port`, `database`, `user`, `password`, `max: poolSize`, `application_name` | No `connectionString` (OD-91). **(measure)** the exact option names `DatabaseOptions` accepts. |

Every queue: `createQueue(name, { policy: 'standard', partition: false, ...retry })`, then
`updateQueue(name, retry)`, because `create_queue` is `INSERT … ON CONFLICT DO NOTHING` and does
not change an existing row (`pgb:plans.js:1044-1100`). Every `send` and `schedule` also passes the
retry options, so the job row carries them whatever the queue row says.

`error` listener: always attached; it maps to a log line with the error's class name and SQLSTATE
only (never the message), and to the metric `queue.errors{kind}`.

**ESM under Jest (measure).** pg-boss 12.41.0 is ESM with no `exports` (`facts:N4`); its tree
includes ESM `serialize-error` 13.1.0, `non-error` 0.1.0, `rrule-temporal` 2.3.1, `temporal-spec`
1.0.1. Two options, decided by measurement in the PR:

1. `transformIgnorePatterns: ['/node_modules/(?!(pg-boss|serialize-error|non-error|rrule-temporal|temporal-spec)/)']`
   so SWC transforms them to CommonJS.
2. Keep Jest as is; adapter tests and DB queue tests run under `node --test` from
   `apps/worker/test/*.test.mts`, with the population check extended to count them.

Default: option 1, because it keeps one runner and one population check. If SWC cannot transform
`rrule-temporal`'s 183 kB bundle cleanly, fall back to option 2 and record it.

### 2.2 Item 2: confinement, transactional enqueue, G48

#### 2.2.1 Tables of our own (`public`, Prisma-modelled)

Migration `<ts>_queue_grants_and_tables/migration.sql`:

```sql
SET search_path = pg_catalog, public;

CREATE TABLE job_idempotency (
  job_class        text        NOT NULL CHECK (job_class ~ '^[a-z][a-z0-9-]{0,62}$'),
  idempotency_key  text        NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 200
                                               AND idempotency_key ~ '^[A-Za-z0-9:._-]+$'),
  enqueued_at      timestamptz NOT NULL DEFAULT now(),
  job_id           uuid        NULL,
  completed_at     timestamptz NULL,
  completed_job_id uuid        NULL,
  PRIMARY KEY (job_class, idempotency_key),
  CHECK ((completed_at IS NULL) = (completed_job_id IS NULL))
);

CREATE TABLE worker_heartbeat (
  process_name     text        NOT NULL CHECK (process_name ~ '^worker-(paper|live)$'),
  job_class        text        NOT NULL CHECK (job_class ~ '^[a-z][a-z0-9-]{0,62}$'),
  watch_since      timestamptz NOT NULL DEFAULT now(),
  last_job_id      uuid        NULL,
  last_finished_at timestamptz NULL,
  last_outcome     text        NULL CHECK (last_outcome IN ('done', 'duplicate')),
  PRIMARY KEY (process_name, job_class)
);

-- The only writer of worker_heartbeat. Database time, caller's own process only.
CREATE FUNCTION worker_heartbeat_record(p_job_class text, p_job_id uuid, p_outcome text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  INSERT INTO worker_heartbeat (process_name, job_class, last_job_id, last_finished_at, last_outcome)
  VALUES (replace(session_user, '_', '-'), p_job_class, p_job_id, now(), p_outcome)
  ON CONFLICT (process_name, job_class) DO UPDATE
    SET last_job_id = EXCLUDED.last_job_id, last_finished_at = now(), last_outcome = EXCLUDED.last_outcome;
$$;
CREATE FUNCTION worker_heartbeat_watch(p_job_class text)   -- called at start for every watched class
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  INSERT INTO worker_heartbeat (process_name, job_class) VALUES (replace(session_user, '_', '-'), p_job_class)
  ON CONFLICT DO NOTHING;
$$;
REVOKE ALL ON FUNCTION worker_heartbeat_record(text, uuid, text), worker_heartbeat_watch(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION worker_heartbeat_record(text, uuid, text), worker_heartbeat_watch(text) TO worker;

GRANT SELECT, INSERT, UPDATE ON job_idempotency TO worker;   -- no DELETE (retention: §2.11)
GRANT SELECT ON worker_heartbeat TO worker;                  -- writes only through the functions
```

`session_user` inside a SECURITY DEFINER function is the calling LOGIN role (`worker_paper`), so
`process_name` is `worker-paper`; the CHECK refuses anything else, so a non-worker role that somehow
gained EXECUTE still cannot write a row. Both tables enter 0c's `GRANTS` manifest **[0c]**.

#### 2.2.2 pgboss grants

In the same migration, to the group role `worker` only (0c grants to groups, never to LOGIN roles,
`0c-spec:368-374`):

```sql
GRANT USAGE ON SCHEMA pgboss TO worker;
-- starting set, from the vendor's rules (facts:B2) and the features enabled in 2.1.4;
-- the PR replaces it with the measured minimal set (see the test in 3)
GRANT SELECT, INSERT, UPDATE, DELETE ON pgboss.job, pgboss.job_common, pgboss.queue,
      pgboss.schedule, pgboss.subscription, pgboss.job_dependency TO worker;
GRANT SELECT ON pgboss.version, pgboss.bam TO worker;
GRANT UPDATE (cron_on, flow_on, reindex_on, monitor_backoff_on) ON pgboss.version TO worker;
GRANT SELECT, DELETE ON pgboss.instance TO worker;           -- only if measurement shows supervise needs it
GRANT EXECUTE ON FUNCTION pgboss.create_queue(text, jsonb), pgboss.job_now() TO worker;
-- never: INSERT/UPDATE on pgboss.bam (vendor rule); CREATE on schema pgboss; any privilege to
-- any other role, PUBLIC included
```

The set is not known from documentation (`facts:B2`: "0f must derive the whole set"). The PR
derives it by measurement: start from the set above, run the full worker test suite, then remove
each grant in turn and record which test fails. A grant whose removal fails nothing is dropped.
The result is pinned by the privilege test both ways.

#### 2.2.3 G48: Executor and Validator never touch the queue

Two independent holds:

1. **Import graph** (`tests/guards/order-path-takes-no-queue.test.ts`): from every production source
   file git lists under `services/executor/src` and `services/validator/src` (also
   `services/validator-review/src`, which is GATE), resolve imports transitively with the TypeScript
   compiler API (`ts.resolveModuleName` against `tsconfig.json`), including `import()`, `require()`,
   `export … from`. Fails if the closure contains `pg-boss`, any path under `apps/worker/`, or
   `@granivan/worker`. Also fails if any of those packages' `package.json` lists `pg-boss` or
   `@granivan/worker`. Port of `worker-import-graph.test.ts` retargeted to a per-zone rule table
   (G48 is one row; the table is the extension point).
2. **Privileges** (`tests/db/queue-privileges.test.ts`): §3.

"The queue package hoisted into images" (plan line 570): npm workspaces hoist `pg-boss` to the
root `node_modules`, so an image built from it would carry the package even with no import. Not
provable before the 7b image builds; recorded with `(deferral marker)` in the guard file and the
7b prompt receives an item (§8).

#### 2.2.4 Transactional enqueue

```ts
export interface EnqueueOptions {
  readonly idempotencyKey: string;                 // required; no default
  readonly trace?: TraceCarrier;                   // defaults to the caller's active span
}
export type EnqueueResult = { readonly outcome: 'enqueued'; readonly jobId: string }
                          | { readonly outcome: 'duplicate' };
export async function enqueue<C extends JobClass>(tx: Tx, deps: EnqueueDeps, jobClass: C,
  payload: JobPayload<C>, options: EnqueueOptions): Promise<EnqueueResult>;
```

1. Validate `payload` with the class's Zod schema (`JOB_PAYLOAD_INVALID` **(new code)**).
2. `INSERT INTO job_idempotency (job_class, idempotency_key) VALUES ($1,$2) ON CONFLICT DO NOTHING
   RETURNING 1`. No row → `duplicate`, nothing else written (metric `queue.enqueued{job,outcome}`).
3. `client.send(tx, jobClass, envelope, policy)` → `boss.send(name, envelope, { db: fromPrisma(tx),
   ...retry })`.
4. `UPDATE job_idempotency SET job_id = $3 WHERE …`.

All in the caller's Prisma interactive transaction, alongside any `sealInTransaction` **[0d]** the
caller makes. A rollback removes the idempotency row, the job row and the ledger record together.
With the partitioned `job` table, the `queue` foreign key is checked at COMMIT, so a missing queue
fails the commit with `23503` **(measure)**; queues exist from start-up (§2.3.6).

Lock order inside one worker transaction: idempotency row, then the handler's own writes, then
`sealInTransaction` **last before completion**, so the chain lock (0d's two-key advisory lock,
namespace 1818584167) is held for the shortest time. pg-boss's own locks are one-bigint
`pg_advisory_xact_lock` keys derived from `current_database()` (`pgb:plans.js:4818-4822`); one-key
and two-key advisory locks never conflict (0d-spec F21).

### 2.3 Item 3: `runJob`, registry, schedules, wiring

#### 2.3.1 Envelope and carrier (`envelope.ts`)

```ts
export interface TraceCarrier { readonly traceId: string; readonly spanId: string }  // 32 / 16 lower hex
export interface JobEnvelope<P> {
  readonly v: 1;
  readonly payload: P;
  readonly trace: TraceCarrier;
  readonly idempotencyKey: string | null;     // null only for scheduled jobs (derived at run time)
}
export function parseEnvelope(data: unknown): JobEnvelope<unknown>;   // strict, JOB_PAYLOAD_INVALID
```

Closed fields, no baggage. `runJob` hands only `payload` to the handler; the carrier stays in
`JobContext.span`, whose carrier sits in a private class field (`#carrier`), so neither
`JSON.stringify` nor canonical JSON can copy it into a ledger payload.

#### 2.3.2 Registry (`job-classes.ts`)

```ts
export type JobClass = 'sample-daily-seal';      // closed union; Phase 1 adds members
export type JobTrigger = { readonly kind: 'schedule' } | { readonly kind: 'enqueue' };
export interface JobDefinition<P> {
  readonly name: JobClass;
  readonly payload: z.ZodType<P>;
  readonly trigger: JobTrigger;
  readonly heartbeat: 'watched' | 'on-demand';   // on-demand opts out of WORKER_STALE (Q16)
  readonly handler: (ctx: JobContext, payload: P) => Promise<JobOutcome>;
}
export const JOB_HANDLER_REGISTRY: { readonly [C in JobClass]: JobDefinition<JobPayload<C>> };
```

Named `job-handler-registry` in prose, because "executor" names `services/executor` (plan line 523).

Per-class policy comes from configuration, never from the library (`facts:B5`). In
`deploy/config/worker-<b>.yaml` and every profile schema **[0e]**:

```yaml
queue:
  pool_size: 4
  polling_interval_s: 2
jobs:
  sample-daily-seal:
    retry_limit: 3
    retry_delay_s: 30
    retry_backoff: true
    retry_delay_max_s: 600
    expire_s: 120
    concurrency: 1
    heartbeat_limit_s: 259200       # required when heartbeat is 'watched'; refused when 'on-demand'
```

All keys required, no default. The schema refuses a `jobs` map whose key set differs from
`JobClass` (`CONFIG_REFUSED` naming the class). Key added to all three profiles of every affected
file (plan line 532).

#### 2.3.3 Schedules (`schedules.ts`)

```ts
export interface ScheduleRow {
  readonly job: JobClass;
  readonly cron: string;           // evaluated in America/New_York
  readonly reason: string;         // why this time; non-empty
  readonly missed: 'skip';         // only 'skip' in Phase 0 (see 2.3.4)
}
export const SCHEDULE_TZ = 'America/New_York';
export const SCHEDULES: readonly ScheduleRow[] = [
  { job: 'sample-daily-seal', cron: '17 4 * * *', missed: 'skip',
    reason: 'Proves the queue once a New York day. 04:17 is outside market hours and far from midnight.' },
];
```

Schedule key = `'v1'` for every row; pg-boss identifies a schedule by `(name, key)`.

`tz` is America/New_York per G3 (`arch:1258-1262`). G3 also routes every schedule through the
session table, which arrives in Step 1g0; `schedules.ts` carries
`(deferral marker) <1g0 planned start>` with the note "1g0 rebinds the period seam and the schedule
evaluation to the session table". No date is planned in the repository; see §8 T3.

#### 2.3.4 Period bucket (`period.ts`)

```ts
export function nyCalendarDate(at: Instant): CalendarDate;   // [0b2] Instant, CalendarDate
export function periodKey(job: JobClass, date: CalendarDate): string;   // `${job}:${date}`
```

Implemented with `Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric',
month: '2-digit', day: '2-digit' }).formatToParts`, which needs no new dependency (Node 26 tz 2026e,
§1 R17). This is "the named seam 1g0 rebinds" (plan line 521): 1g0 replaces `nyCalendarDate` with
the trading-date reader for classes that ask for a trading date.

For a scheduled job the key is derived at run time from the job's `createdOn` (database time, read
with `work(…, { includeMetadata: true })`). pg-boss "checks schedules every 30 seconds and files each job under the
minute its occurrence falls in … A job can be created up to one check interval after its
occurrence"; passes run every `cronMonitorIntervalSeconds` "(30 by default, 45 at the ceiling)"
(pgboss.io/api/scheduling, saved as `prep2/scripts-0f/api_scheduling.txt:44,115`, read
2026-12-09, high). So `createdOn` can lag the occurrence by up to about 45 s. Two rules keep the bucket right:

- A guard refuses any `SCHEDULES` cron whose New York occurrences fall within 10 minutes of
  midnight (checked over one year of `previewSchedule` occurrences, including both DST changes).
- `missed: 'once'` is refused in Phase 0: a catch-up job filed the next day would carry the wrong
  date and the real occurrence would then be a duplicate.

**(measure)** whether pg-boss puts the occurrence time on the job (types mention schedule
metadata, `pgb:types.d.ts:1262`). If it does, the key uses it and both rules can be relaxed.

#### 2.3.5 `runJob` (`run-job.ts`)

```ts
export interface JobContext {
  readonly job: JobClass; readonly jobId: string; readonly attempt: number;
  readonly period: CalendarDate | null;
  readonly tx: Tx;                         // the claim transaction
  readonly log: Logger;                    // child logger bound to job, job_id, attempt, trace ids
  readonly span: Span;
  readonly clock: Clock;
  readonly actor: ActorContext;            // JOB, actorId null [0e]
  readonly signal: AbortSignal;            // aborted by shutdown stage 2's cut
}
export type JobOutcome = { readonly kind: 'done' } | { readonly kind: 'refused'; readonly code: ErrorCode };
export async function runJob(deps: RunDeps, claimed: ClaimedJob): Promise<void>;
```

One Prisma interactive transaction (`timeout` = 0e's `database.transaction_timeout_ms`):

1. Parse the envelope. Key = `envelope.idempotencyKey` or, for a scheduled class,
   `periodKey(job, nyCalendarDate(createdOn))`. No key for an `enqueue` class →
   `JOB_IDEMPOTENCY_KEY_MISSING` **(new code)**, the job fails without retry (`boss.fail`), counted
   `refused`.
2. `INSERT … ON CONFLICT DO NOTHING` the idempotency row (a scheduled job has none yet), then
   `SELECT … FOR UPDATE`. A second job of the same key waits here until the first commits.
3. `completed_at` set → outcome `duplicate`: record heartbeat `duplicate`, complete the job, commit.
   The handler never runs.
4. Otherwise run the handler with `ctx`. It re-reads what it acts on (inflect `context-system.ts`
   rule); nothing in its payload is a snapshot to trust.
5. `UPDATE job_idempotency SET completed_at = now(), completed_job_id = $id`;
   `SELECT worker_heartbeat_record($class, $id, 'done')`; `client.completeIn(tx, …)`
   (`boss.complete(name, id, null, { db: fromPrisma(tx) })`); commit.

pg-boss's `work()` would then auto-complete the job; `completeJobsUpdate` matches only
`state = 'active'` rows (`pgb:plans.js:2711-2724`), so the second complete should match nothing
**(measure)**. If it does not behave so, the adapter uses `fetch()` and its own loop instead of
`work()`. pg-boss's own `transactional: true` mode is not used: its transaction is a raw
`executeSql` handle, not a Prisma `Tx`, so `sealInTransaction` cannot join it.

Failure: the handler throws or returns `refused`. The transaction rolls back (idempotency row and
any seal with it). `runJob` rethrows a fresh `Error` whose `message` is the `ErrorCode` (`codeOf`,
or `JOB_HANDLER_FAILED` **(new code)**) and whose `stack` is set to the same code, so pg-boss's
`serialize-error` stores no message text or stack in `job.output`. pg-boss then retries per the
class policy.

Logging: `job.started`, `job.finished {outcome, duration_ms}` (monotonic), `job.failed {code}`.
Metrics: `job.runs{job,outcome}` once per run, `job.duration_ms{job}`.

**What the queue cannot guarantee** (recorded in the note and in the module header):

- Delivery is at least once. An expired or failed-over job runs again. Handlers are idempotent by
  the claim above, and only for writes inside the claim transaction.
- An effect outside the transaction (a network call, a file) can repeat. Phase 0 jobs have none.
- pg-boss's `singletonKey` and policies hold a key only while a job is created/retry/active
  (`facts:B5` and the queues page), so they are not relied on; `job_idempotency` is.
- **Only the Executor's journal claim (G6) prevents a duplicate order.** The Executor holds no
  queue client (G48), so nothing in this design can send an order twice.
- A long handler holds the claim row lock and a transaction for its whole run, bounded by
  `transaction_timeout_ms`. A Phase 1 job that calls a model for minutes needs a split claim
  (`RUNNING` stamp, then a completion transaction). Recorded as a known limit; see §8.

#### 2.3.6 Start (`start.ts`)

Order: `client.start()` → for each class `ensureQueue` → `registerSchedules` (§2.3.7) → for each
watched class `worker_heartbeat_watch(class)` → for each class `work(name, concurrency, runJob)`.
One named queue per class, each with its own `localConcurrency` (prompt "queue isolation").

#### 2.3.7 Orphan removal (`register-schedules.ts`)

`schedules()`; every `(name, key)` not in `SCHEDULES` → `unschedule`; every row → `schedule(name,
cron, envelopeForSchedule, { tz, key, missed, ...retry })`. Run at every start, so a config change
to retry values reaches the stored schedule. A schedule naming a class missing from the registry
cannot compile (`job: JobClass`).

#### 2.3.8 Fan-out (`fan-out.ts`)

```ts
export async function fanOut<T>(items: readonly T[], keyOf: (t: T) => string,
  perItem: (t: T, key: string) => Promise<void>, o: { concurrency: number; log: Logger; metrics: MetricSink; job: JobClass }):
  Promise<{ ok: number; failed: number; failedCodes: readonly ErrorCode[] }>;
```

Per-item isolation: one item's throw is caught, reduced to its code, counted, and never stops the
others. Each item's work is a separate `enqueue` with key `${periodKey}:${keyOf(item)}`. Port of
inflect `fan-out.ts` and `failure-isolation.ts` without tenant buckets or integration metrics.

#### 2.3.9 Sample job (`jobs/sample-daily-seal.ts`)

Scheduled, watched. Seals one record of a new registered type `system.queue_sample` v1 on chain
`system` with payload `{ period: "YYYY-MM-DD" }` through `sealInTransaction` in the claim
transaction **[0d]**. It is the Exit's "idempotent sample job" and exercises the transactional
seal, the period key, the heartbeat and `LEDGER_PAYLOAD_SECRET`'s happy path. Record type added to
0d's registry in the same PR.

### 2.4 Item 4: heartbeat by proof of work

- Row per `(process_name, job_class)`, written only by `worker_heartbeat_record` in the job's
  completion transaction (§2.3.5 step 5). A rolled-back run writes no beat. No timer writes it.
- `last_finished_at` is database `now()`, not the process clock (plan line 532).
- Readiness (`heartbeat.ts`): one `ReadyCheck` per watched class, `name: 'worker_heartbeat'`
  (extends 0e's closed `CheckName` **[0e]**), `detail` = the job class (0e's `ReadyDetail` widened to
  include `JobClass`). Query: `SELECT watch_since, last_finished_at, now() AS db_now FROM
  worker_heartbeat WHERE process_name = $1 AND job_class = $2`. No row → `WORKER_STALE` (the
  watch row is written at start, so a missing row means start did not finish).
- Staleness (`staleness.ts`, pure, Q16 "from the last due occurrence"):

```ts
export function isStale(cron: string, since: Date, dbNow: Date, limitS: number,
                        preview: (cron: string, from: Date, count: number) => Date[]): boolean;
// since = last_finished_at ?? watch_since
// firstDue = preview(cron, since, 1)[0]   (strictly after since)
// stale  ⇔  firstDue exists ∧ dbNow − firstDue > limitS
```

  A market-hours cron is not stale overnight, because the first due occurrence after the last run is
  the next morning's.
- Cadence for the 3× guard: the shortest gap between consecutive occurrences over one year of
  `previewSchedule(cron, { tz, from: <fixed date>, count })` (explicit `from`; the default would
  read database time). Paged 1000 at a time (`previewScheduleMaxCount`, `pgb:index.d.ts:9`).
- "Liveness only, not the dead-man switch" (prompt): stated in the module header; the off-Mac
  heartbeat is Step 7f's.

### 2.5 Item 5: logging

#### 2.5.1 One field schema (`packages/core/schemas/log-line.ts`)

A Zod schema through the existing pipeline (§1 R15), so Python gets a generated pydantic `LogLine`
with `extra="forbid"` and the names are the same by construction:

| Field | Type | Notes |
|---|---|---|
| `ts` | string | `Instant` canonical text from the injected Clock **[0b2]** |
| `level` | `'debug' \| 'info' \| 'warn' \| 'error' \| 'page'` | `page` added (`phase-01:284`, plan line 535) |
| `event` | string, `^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$`, ≤ 80 | an event name, never prose |
| `process` | string | 0e process name |
| `binding` | `'paper' \| 'live' \| null` | |
| `code` | ErrorCode \| null | from 0e's closed union **[0e]**, never free text |
| `job`, `job_id`, `attempt` | string \| null, string \| null, integer \| null | |
| `trace_id`, `span_id` | string \| null | |
| `fields` | object of string → string \| integer \| boolean \| null | flat; redacted |

Flat, no unions of objects, no floats: designed to pass the pipeline (plan line 532).

#### 2.5.2 TypeScript logger (`observability/log.ts`)

```ts
export interface LineSink { write(line: string): void }          // stderr in mains; array in tests
export interface Logger {
  debug(event: string, fields?: LogFields): void;
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
  error(event: string, code: ErrorCode, fields?: LogFields): void;
  page(event: string, code: ErrorCode, fields?: LogFields): void;
  child(bound: BoundFields): Logger;
}
export function createLogger(o: { clock: Clock; sink: LineSink; process: string; binding: Binding | null;
  level: LogLevel; metrics: MetricSink; rules: SecretRules }): Logger;
export const errorFields: (err: unknown) => { error_class: string; sqlstate: string | null };
```

Per call: build the line → `redactFields` → serialise → `scan(lineObject)` → on a hit, the line is
**dropped**; `log.lines_dropped{rule}` is incremented once per rule id; then a fixed replacement
line `{"event":"log.line_dropped","rules":[…]}` is written carrying the dropped line's `event` name
and rule ids only (technical default T6: otherwise a drop is invisible until 7f). An invalid `event`
name is replaced by `log.event_invalid`. Never throws.

#### 2.5.3 Redaction (`observability/redact.ts`)

For every key/value in `fields` (and `job`, `job_id`):

1. **Key name**: a key matching `SENSITIVE_KEY` (password, passwd, secret, token, api_key,
   private_key, seed, authorization, cookie, account_number, broker_account_number, acct, …; built
   from the same names 0a2 anchors its rules on) → value `"[REDACTED]"`.
2. **Value pattern**: render the pair as a JSON line `"<key>": "<value>"` (the form 0a2's
   name-anchored rules match), and the value alone. Any rule hit → value `"[REDACTED:<rule-id>]"`.
   The whole value is replaced, never a substring, so no partial secret survives.

Account numbers: 0a2's `ibkr-account-id` / `ibkr-account-number` are name-anchored. 0f adds
value-shape rules for a bare account number (§2.8.3), which catch `"note": "U1234567"`.

#### 2.5.4 Python logger (`granivan_core/log.py`)

Same API in snake case (`info(event, **fields)`, `error(event, code, **fields)`, `page`, `child`),
takes a `Clock` **[0b2]**, builds a generated `LogLine`, redacts with the same rules from the
generated `secret_patterns.py`, scans with `egress_scan.scan`, drops and counts the same way
(`dropped_lines` counter by rule). It does not use `logging.LogRecord`, whose `created` reads the
wall clock (plan line 524). A stdlib `logging` bridge for third-party libraries is deferred to the
first Python process (Step 1a/1b) with a dated marker.

#### 2.5.5 Lint

- ESLint `no-console: 'error'` for `apps/*/src/**`, `services/*/src/**`, `packages/*/src/**`;
  `scripts/**` excluded (six CLI scripts use console, plan line 516).
- Ruff `T20` added to `select`, with `per-file-ignores` for `scripts/**` and `tests/**` only.
- `local/no-raw-prompt-logging` **[0a2 plugin]**: `eslint-rules/rules/no-raw-prompt-logging.js`,
  rewritten from inflect's 696-line rule. At a call to a logger method (`log.info` …, `logger.*`,
  `ctx.log.*`) or a metric/span attribute call, every value position (bare identifier, final member
  property, object-literal key) is checked. A name reading as content (`prompt`, `completion`,
  `messages`, `system`, `requestBody`, `responseBody`, `body`, `content`, `input`, `output`, `text`,
  `rawRequest`, `rawResponse`) that is not also a reduction (`…Digest`, `…Hash`, `…Length`,
  `…Count`, `…Id`, `…Tokens`) fails. Also fails: passing an expression whose final property is
  `.body` of a call result. Scope globs: `apps/worker/src/model-slots/**`,
  `services/validator-review/**`, `packages/model-client/**`. RuleTester test beside it with valid and
  invalid cases, plus a config test that lints a planted file under each glob with the real config.
  Like inflect's, it does no data-flow analysis; the module header says so.

### 2.6 Item 6: metrics and traces

```ts
// packages/core/src/observability/metrics.ts
export type LabelKey = 'job' | 'outcome' | 'process' | 'binding' | 'stage' | 'rule' | 'kind';
export interface MetricDef { readonly name: string; readonly kind: 'counter' | 'histogram' | 'gauge';
  readonly unit: '1' | 'ms' | 's'; readonly labels: readonly LabelKey[] }
export const METRICS = {
  'job.runs':            { kind: 'counter',   unit: '1',  labels: ['job', 'outcome'] },
  'job.duration_ms':     { kind: 'histogram', unit: 'ms', labels: ['job'] },
  'queue.enqueued':      { kind: 'counter',   unit: '1',  labels: ['job', 'outcome'] },
  'queue.errors':        { kind: 'counter',   unit: '1',  labels: ['kind'] },
  'ledger.records_sealed': { kind: 'counter', unit: '1',  labels: ['kind'] },
  'log.lines_dropped':   { kind: 'counter',   unit: '1',  labels: ['rule'] },
  'shutdown.stages':     { kind: 'counter',   unit: '1',  labels: ['stage', 'outcome'] },
} as const satisfies Record<string, MetricDef>;
export type MetricName = keyof typeof METRICS;
export interface MetricSink {
  counter(name: MetricName, value: number, labels: Labels): void;
  histogram(name: MetricName, value: number, labels: Labels): void;
  gauge(name: MetricName, value: number, labels: Labels): void;
}
export const noopMetrics: MetricSink;
export class InMemoryMetrics implements MetricSink { readonly records: readonly MetricRecord[] }
```

- Label **values** are closed too: `job` ∈ `JobClass`, `outcome` ∈ a closed outcome set, `stage` ∈
  `StageName`, `rule` ∈ the generated rule ids, `kind` ∈ fixed sets. A value outside its set is
  replaced by `other` and counted. This is how "label values smuggled under allowed keys" (plan line
  572) is prevented: no key accepts an arbitrary string, so no account id, alias or order id can be a
  label.
- Counts are outcomes per pass, never per wrapper call: `job.runs` once per run with its outcome,
  `ledger.records_sealed` from the sealer's `sealer.sealed` events **[0d]** (0f wires the sealer
  `events` sink to the logger and this counter).
- Traces: `Tracer.startSpan(name: SpanName, parent?: TraceCarrier): Span`; `Span.end(outcome)`;
  ids from `crypto.randomBytes` (never the clock). `noopTracer`, `InMemoryTracer`. No exporter, no
  network endpoint; 7f picks the store (`arch:1740-1743`).
- Python metrics and traces: deferred to the first Python process with a dated marker (no Python
  process exists in Phase 0; the Python logger keeps its own drop counter).

### 2.7 Item 7: shutdown

#### 2.7.1 Pure runner (`packages/core/src/shutdown.ts`)

```ts
export type StageName = 'stop-taking-work' | 'finish-or-release-job' | 'stop-sealer'
                      | 'close-database' | 'flush-logs';
export interface Stage { readonly name: StageName; readonly budgetMs: number;
  run(signal: AbortSignal): Promise<void> }
export type StageOutcome = 'done' | 'cut' | 'threw';
export interface ShutdownReport { readonly stages: readonly { name: StageName; outcome: StageOutcome; code: ErrorCode | null }[] }
export async function runStages(stages: readonly Stage[], o: { log: Logger; metrics: MetricSink }): Promise<ShutdownReport>;
```

Strictly in order. Each stage races its promise against a `setTimeout(budgetMs)` timer (a timer,
never a clock read); on expiry the stage's `AbortController` aborts, the stage is logged `warn
shutdown.stage_cut` with code `SHUTDOWN_STAGE_TIMEOUT` **(new code)**, and the runner moves on. A
throw or rejection is logged with `codeOf(err)` and the runner moves on. Every stage runs inside its
own `try`, so a throwing stage never skips the next (inflect `shutdown.ts:66-77` comments the same
rule; there the OTel and Sentry awaits are unguarded, which granivan does not copy).

#### 2.7.2 Process wiring (`packages/runtime/src/shutdown.ts`) [0e]

Replaces 0e's `installShutdown({ server, closers })`:

```ts
export function installShutdown(o: { stages: readonly Stage[]; graceMs: number; log: Logger;
  metrics: MetricSink; exit: (status: number) => never }): void;
```

- `process.once('SIGTERM' | 'SIGINT')`. The first signal starts `runStages`. A second signal exits
  70 at once (0e rule). A backstop `setTimeout(graceMs).unref()` exits 70 if the runner has not
  returned.
- Exit 0 when every stage is `done`, else 70 (a cut or a throw is an unclean stop the supervisor
  should see). granivan mains own their lifecycle, unlike inflect's Next.js process, which never
  calls `process.exit` (`inflect:src/lib/observability/shutdown.ts:25-27`).

#### 2.7.3 Stage lists (five process kinds)

| Kind | Stages, in order |
|---|---|
| worker | `stop-taking-work`: probe server `close()`, `offWork` every class. `finish-or-release-job`: `client.stop(budget)` (`graceful: true`; pg-boss waits for in-flight work, then fails it with `failWip`, `pgb:index.js:275-360`); in-flight `runJob` signals abort, so their transactions roll back and the jobs return to retry. `stop-sealer`: `SealerChildHandle.stop()` **[0d]** (finishes the append in flight). `close-database`: Prisma `$disconnect`. `flush-logs`: sink flush. |
| executor | `stop-taking-work` (probe server close; the poll loop arrives in 1e), `stop-sealer`, `close-database`, `flush-logs` |
| validator, validator-review, desk | `stop-taking-work`, `close-database`, `flush-logs` |

Shutdown never seals the spool: acknowledged lines are already fsync'd **[0d]** and seal on the next
start.

#### 2.7.4 Configuration and guard

```yaml
shutdown:
  grace_ms: 20000              # the container grace ceiling; required
  stages:
    stop_taking_work_ms: 1000
    finish_or_release_job_ms: 8000
    stop_sealer_ms: 4000
    close_database_ms: 2000
    flush_logs_ms: 1000
```

All required (replaces 0e's `shutdown.deadline_ms`). The config schema refines
`sum(stages) + 1000 ≤ grace_ms` (1000 ms margin for exit and the second-signal path) and refuses
otherwise with `CONFIG_REFUSED` naming `shutdown.stages`. The guard
`tests/guards/shutdown-budget-within-grace.test.ts` loads every `deploy/config/*.yaml` through the
loader and asserts the same inequality, and asserts each process kind's stage list names exactly the
configured keys. Container grace (Docker `stop_grace_period`) cannot be read before 7b's compose
files; the guard carries `(deferral marker)` (7b start) to add `grace_ms ≤ stop_grace_period`.

#### 2.7.5 Sealer child restart

0e leaves a dead sealer child unrestarted (0e-spec T8). 0f keeps that: no restart in Phase 0. A
restart policy belongs with the 7b supervisor; readyz already reports `SEALER_EXITED`.

### 2.8 Item 8: egress scanner

#### 2.8.1 Rules source

`.secret-patterns` **[0a2]** is matched per line and anchored on names (§1 R4). 0f does not read the
file at run time (no filesystem in `packages/core`, and the images do not ship it). A generator
`packages/core/scripts/secret-patterns.ts` writes:

- `packages/core/src/generated/secret-patterns.ts`: `export const SECRET_RULES = [{ id, source, flags }, …] as const`;
- `py/core/src/granivan_core/generated/secret_patterns.py`: the same list.

`npm run secret-patterns:check` regenerates to a temp directory and compares; it runs in the
`schema-drift` job beside `schemas:check`. 0a2's pure matcher in `scripts/ci/lib/` and 0f's scanner
share one parser (`packages/core/src/secret-patterns-load.ts`); 0f repoints 0a2's matcher to it so
the two cannot read the format differently.

The `pragma: allowlist secret` carve-out is a **source-file** rule. The run-time scanner ignores it:
a log field or a payload containing that text gains nothing.

#### 2.8.2 Function

```ts
export const EGRESS_SCAN_MAX_DEPTH = 32;
export const EGRESS_DEPTH_RULE = 'egress-depth-exceeded';
export function scan(value: unknown): readonly string[];   // sorted unique rule ids; [] = clean
```

1. Walk the value. Depth > `EGRESS_SCAN_MAX_DEPTH`, a cycle, or a non-plain value (class instance,
   function, symbol) → return `[EGRESS_DEPTH_RULE]` (or `egress-unscannable`): a hit, never a pass.
2. Normalise every key and string leaf: `normalize('NFKC')`, then remove invisible and
   bidirectional controls (U+00AD, U+200B-U+200F, U+202A-U+202E, U+2060-U+2064, U+2066-U+2069,
   U+FEFF, U+180E; the set ported from `inflect:src/lib/text/invisible-chars.ts`).
3. Build lines to test: every key alone; every leaf alone (split on `\r\n`, `\r`, `\n` as 0a2 does,
   with 0a2's continuation join for a line ending in `=`, `:`, `=>`, `(`); and every pair as
   `"<key>": "<leaf>"`, so name-anchored rules fire on `{ private_key: "<64 hex>" }`. Numbers and
   booleans are rendered with their key the same way.
4. Run each rule (`re.ASCII` in Python, no `u` flag in JS, as 0a2 specifies) over each line;
   collect ids. Never return or log matched text.

Unlike inflect's `scanEgress`, leaves are not joined into one string (`inflect:…egress-scanner.ts`
`leaves.join('\n')`), so a rule cannot match across two unrelated fields; and no base64 decoding is
done in 0f (inflect decodes `[A-Za-z0-9+/]{16,}` blobs). Base64 decoding is a technical default
left out (T7): it raises false positives on content ids and signatures and 0a2's rules already catch
PEM/PKCS#8.

Python twin `granivan_core/egress_scan.py`: `scan(value: object) -> tuple[str, ...]`, same order and
rules; `unicodedata.normalize('NFKC', …)`.

Unicode: Node 26 has Unicode 17.0, Python 3.12 has 15.0 (§1 R17). Vectors use only code points
assigned by Unicode 15.0 whose NFKC mapping did not change since; a test records both runtimes'
versions in its output.

#### 2.8.3 Account-number shapes

0a2 already carries IBKR account rules (`ibkr-account-id`, `ibkr-account-number`, read at
`0a2-wip:.secret-patterns:71-74`; both start with a name anchor). The value part of those rules was
not read in this prep (the 0a2 working copy was gone when re-read later on 2026-12-09), and no
granivan fact records an IBKR or Alpaca account-number shape. So:

- **Reuse 0a2's IBKR rules as merged** (plan line 529). If they fire only next to a name, 0f adds a
  value-shape rule `ibkr-account-shape` that matches the same value shape 0a2's rule uses without
  the name, so `"note": "<account id>"` is caught. Its exact text is taken from 0a2's merged file,
  not from this spec. **[0a2]**
- **Alpaca**: no shape is known from any fact. 0f adds only a name-anchored rule
  (`alpaca-account-number`, on names such as `account_number`, `alpacaAccount`), unless 0f reads a
  public Alpaca specification that states the shape, in which case the fact cites it.
- Each rule enters `.secret-patterns` with a must-fire vector and the nearest must-not-fire vector
  (0a2's rule for adding rules).

Fact file `docs/facts/<date>-broker-account-shapes.md` states each shape, its source (or "assumed,
no source"), confidence, and `(deferral marker)` (§8 T3) for 1b (Alpaca) and 5b (IBKR) to verify
against their recorded fixtures (Q16; plan line 529). The 1b and 5b prompts get an item (§8.1).

The rules must not fire on OCC symbols (21-char, e.g. `SPX   311219P20000000`, from 0b2's vectors),
client order ids, contract ids, trace ids, job ids (UUIDs), content ids, SHA-256 values, public keys
and signatures (0a2's `must_not_fire`).

#### 2.8.4 Vectors (`evals/egress-scan/vectors.json`)

```json
{ "format": "egress-scan-vectors/1",
  "hit":    [ { "name": "...", "value": <json>, "rules": ["..."] } ],
  "clean":  [ { "name": "...", "value": <json> } ] }
```

Hit cases: a planted key in a value, the same key as an object key, behind U+200B, behind U+202E,
in full-width form (NFKC folds it), at depth 33, each account shape. Clean cases: every 0a2
`must_not_fire` text as a value, OCC symbols from 0b2's vectors, client order ids, UUIDs, trace ids
(32 hex as `trace_id`), content ids, record hashes, an Ed25519 public key and signature under
`public_key` / `signature`. TS (`packages/core/src/egress-scan.test.ts`) and Python
(`py/core/tests/test_egress_scan.py`) read the same file and must give the same ids.

#### 2.8.5 Users in 0f

- Both loggers (§2.5).
- TS `prepareRecord` **[0d]**: after the canonical checks, `scan(payload)` and `scan(payloadRefs)`;
  a hit throws `LedgerError('LEDGER_PAYLOAD_SECRET', { ruleIds })` before any spool write or
  database call (0d-spec 2.8.2). Detail carries rule ids only.
- Python `prepare_record` step 7 **[0d2]**: wired by whichever of 0f and 0d2 merges second
  (0d2-spec 2.9).

### 2.9 Python scope of 0f

`egress_scan.py`, `log.py`, the two generated modules, their tests, `T20`. No Python process
exists, so Python shutdown, metrics, traces and the logging bridge are deferred with dated markers to
the first Python service.

### 2.10 Error codes

Every new code goes into 0e's `ERROR_CODES` with `orderPath: false` (none can reach the order path:
the Executor and Validator hold no queue and run no worker job). arch §6.3.1 rows are required only
for `orderPath: true` (0e-spec T-ERR-3), so §6.3.1 gains none. All are **(new code)**:

| Code | Raised by | Meaning |
|---|---|---|
| `WORKER_STALE` | readyz `worker_heartbeat` | A watched job class has a due occurrence older than its limit with no finished run after it. Named by the prompt; not in §6.3.1. |
| `QUEUE_SCHEMA_MISMATCH` | queue adapter start | The pgboss schema is missing, older or newer than the pinned version. Exit 70. |
| `JOB_PAYLOAD_INVALID` | `enqueue`, `runJob` | The envelope or payload failed its schema. |
| `JOB_IDEMPOTENCY_KEY_MISSING` | `runJob` | An enqueued job reached the worker with no key. |
| `JOB_HANDLER_FAILED` | `runJob` | A handler threw an error with no code. |
| `SHUTDOWN_STAGE_TIMEOUT` | `runStages` | A stage overran its budget and was cut. |

Existing codes used: `LEDGER_PAYLOAD_SECRET` (`arch:897`), `CONFIG_REFUSED` **[0e]**.

### 2.11 Retention

`job_idempotency` grows by one row per job (a few a day in Phase 0); `worker_heartbeat` is one row
per class, updated in place. Pruning `job_idempotency` is a recorded non-goal for Phase 0 (plan task
15); the worker holds no DELETE on it. pg-boss's own job retention (`retentionSeconds`,
`deleteAfterSeconds`) stays at library defaults (14 and 7 days, `facts:B5`), set explicitly per class
so no default is taken silently.

---

## 3. Tests

Real Postgres where marked DB **[0c harness]**. "Planted" = the planted failure that proves a guard
can fail (G36).

| # | File | Asserts | Planted failure |
|---|---|---|---|
| T1 | `tests/db/queue-schema-equals-plan.test.ts` (DB) | Migrated `pgboss` equals the live `getConstructionPlans` of the installed pg-boss, partitions normalised; `version` = the package's | A scratch copy with one index dropped, and one with an extra column: each reported |
| T2 | `tests/db/queue-install-by-migrate.test.ts` (DB) | Every object in `pgboss` and the two tables are owned by `migrator_<b>`; as `worker_paper`, `CREATE TABLE pgboss.x()` and `CREATE TABLE public.x()` fail `42501`; a pg-boss instance as `worker_paper` with `migrate: true` on a fresh empty schema fails | — (the refusals are the assertions) |
| T3 | `apps/worker/src/queue/pgboss-adapter.test.ts` (DB) | `start()` on an unmigrated database → `QUEUE_SCHEMA_MISMATCH`; on the migrated one → ok; no DDL issued (statement log: no `CREATE`/`ALTER` from the worker session) | — |
| T4 | `tests/db/queue-privileges.test.ts` (DB) | For every role in `pg_roles` (both bindings, groups, LOGIN, PUBLIC) except `worker`, `worker_<b>` and `migrator_<b>`: no privilege on any `pgboss` relation, no USAGE on `pgboss`, no EXECUTE on any `pgboss` function, nothing on `job_idempotency`/`worker_heartbeat` beyond the manifest. `worker`'s set equals the measured manifest both ways. | A scratch database with `GRANT SELECT ON pgboss.job TO executor` and one with `GRANT USAGE ON SCHEMA pgboss TO validator`: each reported |
| T5 | `tests/db/queue-executor-refused.test.ts` (DB) | As `executor_paper` and `validator_paper`: `SELECT 1 FROM pgboss.job` and `SELECT pgboss.create_queue(...)` fail `42501` | — |
| T6 | `tests/guards/order-path-takes-no-queue.test.ts` | §2.2.3 closure check over git-listed files | A temp tree copy with `services/executor/src/planted.ts` importing `pg-boss`; one with a dynamic `import('pg-boss')`; one importing `../../../apps/worker/src/queue/enqueue`: each fails |
| T7 | `apps/worker/src/queue/enqueue.test.ts` (DB) | Enqueue + `sealInTransaction` in one transaction, then rollback: no job row, no idempotency row, no ledger record. Commit: all three present. | — |
| T8 | same | Two `enqueue` calls with the same key → second returns `duplicate`, one job row | — |
| T9 | `apps/worker/src/queue/run-job.test.ts` (DB) | Two jobs of `sample-daily-seal` created with `createdOn` on the same NY date (sent directly, as the timekeeper would) → handler runs once, one record sealed, second outcome `duplicate`. Concurrent version (two workers, `localConcurrency` 1 each) also runs once. | — |
| T10 | same | Handler throws → rollback: no record, no heartbeat change, `job.output` holds only the code (no message, no stack text); retried per policy | — |
| T11 | same | A pg-boss auto-complete after the in-transaction complete changes nothing and emits no `error` (decides `work()` vs `fetch()`) | — |
| T12 | `apps/worker/src/queue/period.test.ts` | `nyCalendarDate` across both 2027 DST changes and at 23:59:59.999999 / 00:00:00 ET; property (fast-check): consecutive NY dates give different `periodKey` values (the bucket test) | — |
| T13 | `tests/guards/schedules-avoid-ny-midnight.test.ts` | Every `SCHEDULES` cron's occurrences over one year are ≥ 10 min from NY midnight; `missed` is `skip`; `reason` non-empty | A fixture row `59 23 * * *` fails; a row with `missed: 'once'` fails |
| T14 | `tests/guards/job-wiring.test.ts` | Every registry class with `trigger: schedule` has a `SCHEDULES` row; every `enqueue` class has ≥ 1 `enqueue(…, '<class>'…)` call site (AST over git-listed `apps/worker/src`, non-test); every `SCHEDULES` row's class is registered | A fixture registry with an unwired `enqueue` class fails; a fixture schedule list missing a scheduled class fails |
| T15 | `apps/worker/src/queue/register-schedules.test.ts` (DB) | An extra schedule `('orphan','v1')` present before start is gone after `registerSchedules`; retry options changed in config reach the stored schedule | — |
| T16 | `apps/worker/src/queue/fan-out.test.ts` | One item throws, the others finish; counts and codes right; item keys differ across periods | — |
| T17 | `apps/worker/src/queue/staleness.test.ts` | `isStale` for a fixed cron, a market-hours cron overnight (not stale), a missed morning (stale) | — |
| T18 | `tests/guards/heartbeat-limit-vs-cadence.test.ts` | For every watched class: `heartbeat_limit_s ≥ 3 × cadence` (cadence from `previewSchedule`, fixed `from`) in every `deploy/config/worker-*.yaml`; on-demand classes carry no limit | A fixture config with limit = 2 × cadence fails |
| T19 | `apps/worker/src/queue/heartbeat.test.ts` (DB) | A completed run writes the row with database time; a rolled-back run does not; readyz → `WORKER_STALE` after the limit (database time moved with a tampered `last_finished_at` as superuser), ok after a fresh run; a write through `worker_heartbeat_record` as `executor_paper` fails `42501` | — |
| T20 | `packages/core/src/observability/log.test.ts` | Planted Alpaca key, IBKR account id, PEM key and name-anchored raw hex in `fields` → redacted (`[REDACTED…]`), the secret text absent from the sink. Drop path: a line whose secret sits in a position redaction does not rewrite (the `job_id` binding of a child logger is redacted too, so the test injects a redactor stub that returns the line unchanged) is dropped by the scan, `log.lines_dropped{rule}` is incremented, and the replacement line holds no value text | A redactor stub that passes everything through: the scan must still drop the line |
| T21 | `py/core/tests/test_log.py` | Same cases as T20 in Python; same output field names (compared against the generated `LogLine` fields) | — |
| T22 | `eslint-rules/rules/no-raw-prompt-logging.test.ts` | RuleTester valid/invalid; config test lints planted files under each scope glob | `log.info('x', { prompt })` under `apps/worker/src/model-slots/` fails; `{ promptDigest }` passes |
| T23 | `tests/guards/no-console.test.ts` (lint config test) | A planted `console.log` under `apps/worker/src` fails ESLint; under `scripts/` passes; a planted `print()` under `py/core/src` fails ruff | the planted files themselves |
| T24 | `packages/core/src/observability/metrics.test.ts` | A label key outside the def is a type error (`@ts-expect-error` cases) and a runtime refusal; a label value outside its set becomes `other`; no `METRICS` def lists an id-bearing key | — |
| T25 | `apps/worker/src/queue/carrier.test.ts` (DB) | Sample job run with a known carrier: the sealed payload text contains neither the trace id nor the span id; `JSON.stringify(ctx.span)` contains neither | — |
| T26 | `packages/core/src/shutdown.test.ts` | A stage that never resolves is cut at its budget (real timer, 50 ms budget), outcome `cut`, later stages run; a throwing stage → `threw`, later stages run; order kept | — |
| T27 | `packages/runtime/src/shutdown.process.test.ts` [0e] | Spawned worker main with a hanging fake stage: SIGTERM → exits 70 within grace; second SIGTERM → 70 at once | — |
| T28 | `packages/ledger/tests/shutdown-keeps-spool.test.ts` (DB) [0d] | N lines acknowledged by `SpoolWriter.seal`; the `stop-sealer` stage made to hang and cut; after restart a new sealer seals all N (`countSealed` = N), none lost | — |
| T29 | `tests/guards/shutdown-budget-within-grace.test.ts` | §2.7.4 inequality and stage-key coverage over every `deploy/config/*.yaml` | A fixture config whose stages sum above `grace_ms` fails |
| T30 | `packages/core/src/egress-scan.test.ts` | All `evals/egress-scan/vectors.json` cases; ids only (result never contains input text, checked by property: no returned string is a substring of the input beyond rule ids); depth 33 → depth rule; cycle → hit | — |
| T31 | `py/core/tests/test_egress_scan.py` | The same vector file gives the same ids; prints both Unicode versions | — |
| T32 | `packages/core/scripts/secret-patterns.test.ts` | Generated TS and Python rule tables equal `.secret-patterns`; `--check` fails on a hand edit | A temp copy with one generated rule changed fails `--check` |
| T33 | `packages/ledger/src/record.test.ts` [0d] | A payload with a planted name-anchored key → `LEDGER_PAYLOAD_SECRET` with `ruleIds`, no spool line written, no database call | — |
| T34 | `py/core/tests/test_ledger_payload_secret.py` [0d2] | Same in Python, plus the TS/Python agreement case (`prepare-agrees.test.ts`) — only if 0d2 merged first | — |
| T35 | `apps/worker/tests/sample-job.process.test.ts` (DB) [0e] | Exit criterion: the worker main starts, the sample job runs once for a period, readyz is 200 with the heartbeat check ok | — |

Every guard test runs in `test-ts` and is counted by the population check.

---

## 4. Hardening map

| Item (`phase-00:1826-1836`) | Status | Evidence |
|---|---|---|
| Queue choice backed by fact files and a decision note | Ticked by artefacts | §2.1.1 fact files; implementation note |
| No queue import in `services/executor` or `services/validator`; planted import fails | T6 | |
| `executor` and `validator` roles hold no privilege on any queue table | T4, T5 | |
| Job and ledger record commit together or not at all | T7 | |
| Second enqueue for the same period does nothing | T8, T9 | |
| Registered job with no schedule or caller fails the wiring guard | T14 | |
| Secret or account number in a log field redacted in TS and Python | T20, T21 | |
| Hanging stage cut at budget, later stages run; no acknowledged spool line lost | T26, T27, T28 | A real container SIGTERM (Docker `stop_grace_period`) is deferred to 7b with `(deferral marker)` (needs compose files; plan line 570). |
| Schema installed by migrate; worker does not install at start; retry count a required key | T1, T2, T3; config loader test for `jobs.<class>.retry_limit` (T-CFG-1 pattern **[0e]**) | |
| Shutdown budgets sum below the ceiling (guard) | T29 | |
| Egress scanner: ids only, keys and values after normalisation, hit past depth, no fire on OCC / client order ids / 0a2 no-hit vectors | T30, T31 | Account shapes unverified: fact file with `(deferral marker)` for 1b/5b. |
| `LEDGER_PAYLOAD_SECRET` in TS; in Python once 0f and 0d2 both merged; a still-hitting log line dropped and counted | T33; T34 (conditional); T20 | If 0d2 merges after 0f, 0d2 adds T34 (0d2-spec 2.9). |
| No metric label carries an account id, alias or order id; trace carrier never enters a ledger payload | T24, T25 | |

---

## 5. Dependencies and pins

All read 2026-12-09 with `npm view` (outputs in `prep2/dl/0f-reg/`) and the unpacked tarballs.

| Package | Version | Licence | Source | Where | Conf. |
|---|---|---|---|---|---|
| `pg-boss` | 12.41.0 (latest; published 2026-12-04T02:18:11Z) | MIT | `npm view pg-boss@12.41.0 --json`; tarball `LICENSE` | `apps/worker` dependencies, exact | high |
| `@opentelemetry/api` | 1.10.0 (published 2026-10-20) | Apache-2.0 | `npm view @opentelemetry/api@1.10.0`; tarball | `apps/worker`, exact (peer of pg-boss, loaded at run time, `facts:N6`) | high |
| `pg` | 8.23.1 | MIT | `npm view pg` (2026-09-30) | transitive; same as 0c's pin **[0c]** | high |
| pg-boss tree | 24 packages: cron-parser 5.10.7, luxon 3.7.2, rrule-temporal 2.3.1, temporal-spec 1.0.1 (Apache-2.0), serialize-error 13.1.0, type-fest 5.10.0 `(MIT OR CC0-1.0)`, non-error 0.1.0, pg family, split2, xtend | MIT/ISC/Apache-2.0 + one SPDX `OR` | `prep2/dl/npm-tree-0f/package-lock.json`; `prep2/dl/0f-reg/tree.txt` | lockfile | high |
| `graphile-worker` | 0.18.1 | MIT | `npm view graphile-worker@0.18.1` | measured only, never added | high |
| `pino` | 10.4.0 | MIT | `npm view pino` | **not used** (T5) | high |

- No install scripts anywhere in the pg-boss tree (`facts:N4`). `npm audit`: 0 (`facts:1.3`).
- The licence checker must evaluate the SPDX `OR` for type-fest **[0a2]** (already present on main
  as type-fest 0.21.3).
- No Python dependency. `opentelemetry-api` for Python is not added (no Python spans in 0f).
- Node built-ins used: `Intl.DateTimeFormat` with `America/New_York` (tz 2026e in Node 26.14.0,
  §1 R17), `crypto.randomBytes`, `node:http` (0e).

---

## 6. CI

- **No new required check.** Required names stay: `lint`, `typecheck`, `test-ts`, `test-py`,
  `roadmap`, `audit`, `schema-drift`, `required-checks`, plus 0a2's `change-class` **[0a2]**.
- `test-ts` gains the DB tests on 0c's Postgres 18.7 service **[0c]** and the guards. `test-py`
  gains the scanner and logger tests (no database).
- `schema-drift` gains a step `npm run secret-patterns:check` and covers the new `log-line` schema
  through the existing `schemas:check`. The pgboss migration's `--check`
  (`scripts/queue/write-pgboss-migration.ts --check`) runs there too.
- `lint` gains `no-console`, `no-restricted-imports` for `pg-boss`, `local/no-raw-prompt-logging`;
  ruff gains `T20`.
- Every job keeps `timeout-minutes: 10` (G50). The PR records each job's duration (plan §2.1). If
  `test-ts` approaches the limit, shard **inside** the `test-ts` job name (matrix with the same
  check name aggregated by `required-checks`) rather than adding a check.
- No vendor secret, no network: all DB tests use the local service; the network guard
  (`tests/setup/network-guard`) stays on.

---

## 7. Port notes (inflect-compliance, read only)

| inflect file | Verdict | What granivan takes, and what not |
|---|---|---|
| `src/lib/observability/shutdown.ts` (190 lines) | **Adapt** | Take: one-shot `process.once` so a second signal falls to the default/escalation; ordered stages most-to-least costly to lose; every stage guarded so a throw never skips later ones (`:66-77`); synchronous never-throwing stages need no budget. Leave: the concrete stages (audit stream, agentic runs, MCP/A2A streams, OTel, Sentry); the unguarded `await shutdownTelemetry` / `shutdownSentry` (`:163-166`), which trust a "never throws" contract granivan does not; `Promise.race` without an abort (`:46-54`), which leaves the stage running unsignalled; "never calls `process.exit`" (`:25-27`), because a granivan main owns its lifecycle. |
| `src/lib/observability/shutdown-budget.ts` (41 lines) | **Adapt** | Take: per-stage budgets and a `STAGES_TOTAL < CEILING` invariant with a guard. Leave: source constants (`SHUTDOWN_TOTAL_CEILING_MS = 20_000`, `:31`); granivan puts them in configuration as required keys (prompt; G12) and checks them in the loader and a guard. |
| `tests/guardrails/shutdown-budget-sanity.test.ts` | Adapt | Becomes T29 over config files, with a planted over-budget fixture. |
| `src/app-layer/jobs/worker-heartbeat.ts` (104 lines) | **Adapt (idea only)** | Take: proof of work written from a completed job, never a timer (`:23-33`); "an idle worker still beats" via a scheduled job (`:35-45`); margin sized for misses and asserted `ttl ≥ cron × 3` (`:65-79`). Leave: Redis key with TTL (no Redis, `arch:151`); one global key (granivan: one row per job class); `beat()` swallowing every error after the job succeeded (`:90-104`): granivan writes the beat inside the completion transaction, so a failed beat fails the commit and the job retries, which is the stronger proof. |
| `scripts/worker-healthcheck.ts` (74 lines) | **Leave (replace)** | Take: fail, never skip, when the probe cannot run (`:36-42`); the probe only reads and never enqueues (`:21-24`). Leave: the separate Docker healthcheck command and Redis client; granivan reports through 0e's readyz (`WORKER_STALE`), which the 7b compose healthcheck curls. |
| `src/lib/observability/job-runner.ts` (89 lines) | **Adapt** | Take: a fresh run context per job, start/finish/fail log lines, one span, one outcome metric per run. Leave: `crypto.randomUUID()` run id (granivan uses the pg-boss job id); `performance.now()` directly (granivan uses `Clock.monotonicNs`); logging `error.message` (`:69-75`) (granivan logs the code and class name only); Sentry capture; AsyncLocalStorage (granivan passes `JobContext` explicitly); no idempotency, no transaction (granivan's `runJob` owns both). |
| `src/app-layer/jobs/executor-registry.ts` | Adapt | Name → handler map; renamed `job-handler-registry`; typed by a closed `JobClass` union with payload schemas. |
| `src/app-layer/jobs/schedules.ts` | Adapt | Table with cron and a written reason per row. Leave: UTC crons and BullMQ repeatables; granivan uses America/New_York and pg-boss `schedule`. |
| `src/app-layer/jobs/queue.ts`, `register-schedules.ts`, `tests/guards/scheduler-orphan-reconciliation.test.ts` | Adapt | Orphan removal at every start (T15). No BullMQ code. |
| `src/app-layer/jobs/types.ts` | Adapt | One retry-policy row per class, but from configuration, not code. |
| `tests/guardrails/runtime-wiring-coverage.test.ts` | Adapt | T14, AST-based, planted fixtures. |
| `src/app-layer/jobs/fan-out.ts`, `drain-pages.ts`, `src/lib/agentic/failure-isolation.ts`, `tests/guards/fan-out-bucket-matches-schedule.test.ts` | Adapt | Per-item isolation; per-period keys with a bucket property test (T12, T16). Drop tenant buckets and the integration-metrics import. `drain-pages` is not needed until a paged source exists: leave. |
| `src/app-layer/context-system.ts` | Take the rule | A job re-reads what it acts on when it runs; no snapshot in its payload (§2.3.5 step 4). |
| `tests/guards/worker-import-graph.test.ts` | Adapt | Retargeted to per-zone import rules; G48 is one row (T6). |
| `src/lib/observability/logger.ts` | Adapt | JSON lines; drop tenant enrichment and pino; add Clock-sourced `ts`, code field, redaction, the per-line scan. |
| `src/lib/observability/job-trace.ts`, `instrumentation.ts` | Adapt (shape) | Explicit carrier in the job data; no Next.js hook, no OTel SDK, no exporter. |
| `src/lib/observability/metrics.ts` | Shape only | Counter/histogram/gauge interface; the ~4,000 lines of compliance instruments stay behind. |
| `src/app-layer/ai/guard/egress-scanner.ts` (171 lines) | **Adapt** | Take: ids-only result, keys scanned as well as values (`collectStrings` pushes keys), depth limit that returns a hit, never a pass (`EGRESS_SCAN_MAX_DEPTH = 64`, `EGRESS_UNSCANNED_DEPTH_RULE`). Leave: joining all leaves with `\n` before matching (lets a rule span two fields); the base64 decode-and-append (T7); severity ranks and verdicts (granivan: any id is a hit); inflect's rule list (replaced by `.secret-patterns`). Depth 32 instead of 64 (no granivan payload nests deeper than 10 today). |
| `src/app-layer/ai/guard/normalize.ts` | Adapt (part) | Take NFKC (`:207-212`). Leave the homoglyph fold (an injection-scanner concern; secrets are ASCII after NFKC). |
| `src/app-layer/ai/guard/patterns.ts` | Leave | Replaced by the generated `.secret-patterns` table. |
| `src/lib/text/invisible-chars.ts` | Take (the set) | The invisible/bidi code-point set, rewritten as one shared constant in TS and Python. |
| `tests/unit/egress-high-entropy-paths.test.ts` | Adapt | Becomes the clean-vector half of `evals/egress-scan/vectors.json`. |
| `eslint-rules/rules/no-raw-prompt-logging.js` (696 lines) | **Adapt (rewrite)** | Take: name check at three positions (identifier, final member property, object key), "a reduction is fine" suffixes, the stated no-data-flow limit. Rewrite scope globs and sink names for granivan (§2.5.5). |

---

## 8. Risks and open questions

### 8.1 Owner decisions

None needed. Every choice below is technical and inside the prompt's terms (OD-43 is decided as
D45; OD-87 settled). Two items touch other steps' prompts, which the 0f PR or the next H-series PR
edits; neither needs the owner:

- Add to the 1b and 5b prompts: "verify the account-number shapes in
  `docs/facts/<date>-broker-account-shapes.md` against recorded fixtures and remove its deferral
  marker" (plan line 529).
- Add to the 7b prompt: "images for `executor` and `validator` contain no `pg-boss` in
  `node_modules`" and "`stop_grace_period` ≥ each process's `shutdown.grace_ms`".

If the owner wants to rule on one thing, the candidate is **T1** (Dependabot ignore for pg-boss);
recommended answer: keep the ignore and bump by hand with a regenerated migration.

### 8.2 Technical defaults (decided here)

| # | Default | Reason |
|---|---|---|
| T1 | Dependabot `ignore` for `pg-boss`; bumps are hand PRs that regenerate the migration | 8 schema versions in ~3 months (`facts:N7`); an automatic bump always fails T1's equality test |
| T2 | `registerInstance: false`, `supervise: true`, `schedule: true`, `useListenNotify: false`, `reindex: false`, `persistQueueStats: false`, `persistWarnings: false`, `monitorVacuum: false`, `openTelemetry.enabled: false` | Fewest runtime grants and no runtime DDL; supervise and schedule are needed because the worker is the only queue process |
| T3 | Deferral dates: no step has a planned start date in the repository. Use `2027-03-31` for 1b/1g0/first-Python-process markers and `2027-06-30` for 5b/7b markers | Q16 allows moving them; a marker that expires reddens CI and forces a re-decision, which is the intent |
| T4 | Idempotency in our own table, not pg-boss `singletonKey` | Library keys hold only while a job is live (`facts:B5`, queues page) |
| T5 | No logger package (no pino) | JSON lines plus redaction plus scan is a few dozen lines; one less tree to license-check; Python must match it by hand anyway |
| T6 | A dropped log line writes a fixed replacement line with rule ids and the event name | A silent drop is invisible until 7f's metrics store; the replacement holds no value text |
| T7 | No base64 decoding in the scanner | False positives on content ids and signatures; 0a2's PEM/PKCS#8 rules cover encoded keys |
| T8 | `EGRESS_SCAN_MAX_DEPTH = 32` | Above any granivan payload; a hit past it is a refusal, so lower is safer |
| T9 | Sample job seals a `system.queue_sample` record daily on the `system` chain | Exercises the transactional seal; about 365 small records a year |
| T10 | `runJob` holds the claim transaction for the handler's whole run | Correct and simple for Phase 0 jobs; bounded by `transaction_timeout_ms`; a split claim is Phase 1's when a job makes an external call |
| T11 | `missed: 'skip'` only; no cron within 10 minutes of NY midnight | Keeps `createdOn`-based buckets on the right date (§2.3.4) |
| T12 | Exit 70 when any shutdown stage was cut or threw | The supervisor should see an unclean stop; 0e's table already maps "any other refusal" to 70 |
| T13 | No restart of a dead sealer child in Phase 0 | 0e's T8 kept; restart policy belongs to the 7b supervisor |
| T14 | `job_idempotency` pruning is a non-goal in Phase 0 | A few rows a day |
| T15 | pg-boss is imported from one adapter file, held by `no-restricted-imports` | Keeps the ESM question and G48 to one place |

### 8.3 Technical risks to state in the PR

- **A path by which the Executor or Validator could receive work** (prompt's risk). Held by T4-T6;
  residual: hoisted `node_modules` in images until 7b.
- **A log line that carries a secret** (prompt's risk). Held by redaction, the per-line scan and
  T20/T21; residuals: a secret in a shape no rule knows (Alpaca account numbers have no verified
  shape), and the no-data-flow limit of `no-raw-prompt-logging`.
- **Measurements not done in this prep** (no pg-boss or graphile-worker code was run): install and
  run on Postgres 18.7; Prisma rollback with a job; ESM loading under Jest; the second auto-complete
  being a no-op; the exact runtime grant set; `supervise` with `registerInstance:false`; the scheduled
  job's `createdOn` lag and whether the occurrence time is carried; the `23503` at commit for a
  missing queue; the exact connection option names.
- **Date-dependent install** (`facts:B7`): two databases migrated on different days have differently
  named `queue_stats` partitions; T1 normalises them. With `persistQueueStats:false` they are never
  written.
- **Unicode drift**: Node 17.0 vs Python 15.0; vectors restricted (§2.8.2).
- **Lockfile conflicts** with a parallel 0d2 or 0e: regenerate, never hand-merge (plan §2.1).
- **PR size** against G50 (Q17: one PR; if a session runs out, the rest is a named blocker).
- **Advisory-lock collisions**: pg-boss one-key vs 0d two-key locks cannot collide (0d-spec F21);
  pg-boss keys include `current_database()`, so paper and live never share one.
