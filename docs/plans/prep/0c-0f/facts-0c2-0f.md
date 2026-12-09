# Steps 0c2, 0d2, 0e, 0f: registry and licence facts (read 2026-12-09)

Scope: the new dependencies that Steps 0c2, 0d2, 0e and 0f bring in, and the facts each
step needs about them. Inputs were:

- the "Dependencies" parts of the four prompts in
  `docs/roadmap/phases/phase-00-foundation.md`;
- plan `docs/plans/phase-0-plan.md` §2.1, §5.4 and §5.6-§5.8;
- the pins as built on `main` at 306a098, read from the frozen copy `/home/user/granivan-main-ro`.

Not repeated here: the Postgres 18.7 image, Prisma 7.10.1 and its tree, `pg` and `@types/pg`
8.23.1, `@prisma/adapter-pg` 7.10.1, asyncpg 0.32.0 and asyncpg-stubs 0.32.0. All are in
`/tmp/claude-0/s/375971675767/scratchpad/prep/0c-registry-facts.md`, cited below as **[0c]**.

Every fact was read on 2026-12-09. Confidence is high unless the row says otherwise.
All downloads are under `prep2/dl/`, and Python ran over them with `python3 -I`.

## 0. Ground rules for reading this file

- **The licence allowlist is not on main.** It is planned by Step 0a2, which is not merged.
  The planned file is `deploy/licence-allowlist.yaml` (phase doc line 586). Its ids are MIT,
  Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC, 0BSD and PSF-2.0, plus MPL-2.0 as a
  dependency only. Exceptions name package, version, licence and reason. The plan also says
  the checker evaluates SPDX expressions and maps Python licence text through one table
  (plan line 153, row "adapt").
  - **Every licence verdict below depends on 0a2 as merged.**
- **What was not run:**
  - **The live pg-boss install probe.** This was one node script that imports pg-boss
    12.41.0 from `prep2/dl/npm-tree-0f` and prints `getConstructionPlans()`. The session's
    permission check refused it. Every pg-boss fact below comes from reading the package's
    shipped `dist/` files and its docs. No pg-boss code was executed.
  - **No database probe.** The Docker client 29.9.3 is installed (`docker --version`), but no
    daemon is running (`ls /var/run/docker.sock`: no such file). The only local Postgres
    binaries are 16.15 (`/usr/lib/postgresql/16/bin/postgres --version`), not the 18.7 that 0c
    pins.
  - **Consequences.** Nothing here was measured against Postgres 18.7: neither the install
    of either queue nor same-transaction enqueue with Prisma. Step 0f must measure these
    itself.
  - graphile-worker was not executed either.
  - **What was executed:** only the two YAML parsers, on one vector list (§2.6): npm `yaml`
    2.9.1 from its verified tarball under Node 26.14.0, and PyYAML 6.0.4 from its verified
    wheel under `python3 -I` (Python 3.13.18; the wheel's C extension is cp312 and was not
    loaded, and `safe_load` uses the pure-Python `SafeLoader` either way). Scripts:
    `prep2/scripts-factsrev/vec.mjs` and `vec.py`.
- **Commands and sources.**
  - **npm metadata:** `npm view <pkg>@<ver> --json` and `npm view <pkg> time dist-tags --json`.
    The output is saved in `prep2/dl/npm-meta/`.
  - **npm tarballs:** `npm pack <pkg>@<ver> --ignore-scripts` into `prep2/dl/npm-pack/`,
    extracted to `x-*`. The sha512 was recomputed and matches `dist.integrity`.
  - **npm trees:** `npm install --package-lock-only --ignore-scripts --save-exact` in
    `prep2/dl/npm-tree-0f`, `npm-tree-gw` and `npm-tree-pino`, then `npm audit`.
  - **Merged npm simulation:** run on copies of the repository manifests and lockfile in
    `prep2/dl/npm-merged-0f`.
  - **PyPI metadata:** `https://pypi.org/pypi/<name>/<version>/json`, saved in
    `prep2/dl/pypi-meta/`.
  - **PyPI wheels:** downloaded to `prep2/dl/pypi-wheels/`. The sha256 was checked against
    PyPI, and METADATA and LICENSE were read with `unzip -p`.
  - **Python resolution:** `uv pip compile --universal --python-version 3.12`, run in
    `prep2/dl/uv-compile/` with uv 0.13.13.
  - **Merged Python simulation:** `uv lock` on copies of the repository's `pyproject.toml`
    files, in `prep2/dl/uv-merged/`.
  - **Vendor docs:** https://pgboss.io/ (home), /install, /api/constructor, /api/adapters,
    /opentelemetry, /database-backends and /introduction, saved in `prep2/dl/pgboss-docs/`
    and `prep2/check-facts/web/`;
    https://eemeli.org/yaml/ and https://pyyaml.org/wiki/PyYAMLDocumentation, in
    `prep2/dl/yaml-docs/`; the YAML 1.2.2 spec https://yaml.org/spec/1.2.2/, in
    `prep2/check-facts/web/yaml122.txt`.
  - **Postgres docs:** docs/18 sql-reindex, sql-createschema and functions-uuid, and the
    release-13 notes, in `prep2/dl/pg-docs/`.
  - **Tools:** Node 26.14.0, npm 11.21.3, uv 0.13.13.

## 1. npm

### 1.1 pg-boss 12.41.0: registry and package

| # | Fact | Source | Conf. |
|---|---|---|---|
| N1 | `latest` is **12.41.0**, published 2026-12-04T02:18:11Z. The dist-tag `maint-v10` is 10.4.2. There are 309 published versions (311 keys in `time`; the two extra, `3.0.0-beta3` and `3.2.0`, were unpublished). 83 are 12.x, of which 3 are betas (`12.0.0-beta1` to `-beta3`), so 80 are releases; 12.0.0 was published 2025-11-09. One maintainer is listed. | `npm view pg-boss time dist-tags maintainers --json`; `npm view pg-boss versions --json` | high |
| N2 | The licence is **MIT** in both `package.json` and `LICENSE` ("Copyright (c) 2016 Tim Jones"). | the tarball | high |
| N3 | `engines`: `node >=22.12.0`. The home page and the README list "Node 22.12 or higher, or Bun" and "PostgreSQL 13 or higher", and state no upper Postgres bound. The database-backends page says the full suite passed on a Citus coordinator described as "PostgreSQL 18 + Citus 14". **No page states plain Postgres 18.7 by number**, and it was not probed (see §0). | `package.json`; https://pgboss.io/ (`check-facts/web/home.txt` l.85-86); tarball `README.md:77-78`; pgboss.io/database-backends | high (engines); medium (PG 18.7 works) |
| N4 | Dependencies: `pg ^8.23.1`, `cron-parser ^5.10.7`, `rrule-temporal ^2.3.0`, `serialize-error ^13.1.0`. **Peer dependency `@opentelemetry/api ^1.9.0`, not marked optional.** It has `type: module` and `main: ./dist/index.js`, with **no `exports` field** (ESM only) and a `bin: pg-boss`. No install scripts: `hasInstallScript` is absent from every package in the resolved tree. | `npm view pg-boss@12.41.0 --json`; `npm-tree-0f/package-lock.json` | high |
| N5 | Integrity `sha512-ZYkxHbBmgMOD7WnTtkJFAQmHJa9B8DPy2zJdLCiiXH1Q0Cw+EdbQcosMzg8ElI+Y4+PAiOFaRvn+6A7YpDD4Cg==`. 112 files, 1,461,602 bytes unpacked. | `dist.integrity`; recomputed over the `.tgz` | high |
| N6 | **`@opentelemetry/api` is loaded at run time, not only for types.** The import chain is `dist/index.js` → `manager.js` → `telemetry.js`, which says `import { context, … } from '@opentelemetry/api'`. `types.d.ts` also imports types from it. npm 11 installs the peer automatically and marks it `"peer": true` in the lockfile. The repo's exact-pin guard ignores peers (plan line 527), so pin it directly. The constructor page says of `openTelemetry`: "It's on by default, and does nothing until the application registers an OpenTelemetry SDK. Set enabled: false to turn it off." The OpenTelemetry page says: "Until an OpenTelemetry SDK is registered, every span and instrument is a no-op." The job table has a `trace_context jsonb` column. | the tarball's `dist/`; `npm-tree-0f/package-lock.json`; pgboss.io/api/constructor; pgboss.io/opentelemetry | high |
| N7 | The schema version is **48** (`dist/schema.json` `"version": 48`, `dist/migrationStore.js`). It became 48 in 12.40.0 (2026-11-25); 12.30.0 (2026-09-03) was version 40. That is 8 schema versions in about 3 months, matching plan line 557. | the tarball; `npm view pg-boss time` | high |

### 1.2 pg-boss: behaviour that decides 0f's design

| # | Fact | Source | Conf. |
|---|---|---|---|
| B1 | **No extension is needed.** No `CREATE EXTENSION` appears anywhere in `dist/`. `job.id` defaults to `gen_random_uuid()`, which is core since Postgres 13. | grep over `dist/`; https://www.postgresql.org/docs/release/13.0/; docs/18/functions-uuid.html | high |
| B2 | **No superuser is needed** (derived: the install page asks only for CREATE). Installing needs CREATE on the database. The constructor page: `createSchema` "Set to false to skip the CREATE SCHEMA statement during installation when the role hasn't been granted that privilege." Even then the installing role still needs CREATE on the existing schema to create objects in it (a Postgres rule). The install page: "The role that migrates owns the schema and its objects. Run the instances that use a runtime role with migrate: false."<br>**Vendor-stated runtime rules, not a full grant list:**<br>- "Don't grant a runtime role INSERT or UPDATE on the bam table."<br>- "A runtime role needs DELETE on bam only when it calls deleteQueue() on a partitioned queue."<br>- `GRANT UPDATE (cron_on, flow_on, reindex_on, monitor_backoff_on) ON pgboss.version TO approle;`<br>A runtime role also needs privileges the page does not list: at least SELECT/INSERT/UPDATE/DELETE on `job` (and its partitions), `queue` and the other tables the enabled features touch, and on `instance` (B4). 0f must derive the full set and test it. | pgboss.io/install ("Database install", "Runtime roles"); pgboss.io/api/constructor (`createSchema`) | high (vendor rules); the full set is not known |
| B3 | **The start-up install can be turned off.** `migrate: false`: "start() throws when the schema isn't installed or is older than the version this release uses. Either setting accepts a newer schema, and start() then emits a schema_newer warning." `createSchema` defaults to true; false omits `CREATE SCHEMA`. | pgboss.io/api/constructor; `dist/attorney.js:419` | high |
| B4 | Other constructor defaults (code, `dist/attorney.js:416-421`, and the docs):<br>- `supervise`, `schedule`, `migrate`, `createSchema` and `registerInstance` default to **true**.<br>- **`registerInstance: true` needs SELECT, INSERT, UPDATE and DELETE on `pgboss.instance`.** `#register()` runs `registerInstance` (an `INSERT … ON CONFLICT DO UPDATE`), then `countCrashRestarts` (an `UPDATE`), then `pruneInstanceLives`, which is `pruneDeadInstances`: a `DELETE FROM ${schema}.instance … FOR UPDATE SKIP LOCKED` (`dist/registrar.js:133-140`, `dist/plans.js:509-527`, `:572`). The prune runs at every registration, with or without `supervise`. A failure there does not make `start()` throw: `start()` catches it and emits `error` (`dist/registrar.js:64-69`), so the row is written and the prune fails on every start.<br>- With `supervise` on, maintenance also runs `deleteOldInstances` and `trimDeadInstances`, both DELETEs on `instance`, whether or not this instance registers; a failure is emitted as `error` (`dist/boss.js:235-242`, `:330`; `dist/plans.js:665-669`).<br>- `useListenNotify` false; `persistQueueStats` false; `persistWarnings` false.<br>- `reindex` true. It rebuilds with `REINDEX INDEX CONCURRENTLY`, which on PG 18 needs the MAINTAIN privilege on the table. But **pg-boss rebuilds only indexes the role owns**: it selects `pg_has_role(current_user, i.relowner, 'USAGE') as owned` and filters on `i.owned` (`dist/plans.js:5604`, `:5632`; `dist/boss.js:928`). The constructor page: "Indexes the connected role doesn't own get the same detection without rebuilds." A non-owner runtime role with `reindex: true` does not fail; it detects bloat and raises `index_bloat` warnings. Granting MAINTAIN would not enable rebuilds.<br>- `monitorVacuum` true. | `dist/attorney.js:416-421,451`; `dist/registrar.js`; `dist/plans.js`; `dist/boss.js`; pgboss.io/api/constructor; docs/18/sql-reindex.html | high |
| B5 | **Retry default:** `QUEUE_DEFAULTS` has `retry_limit: 2`, `retry_delay: 0`, `retry_backoff: false`, `expire_seconds` 15 min, `retention_seconds` 14 days, `deletion_seconds` 7 days, `partition: false`. | `dist/plans.js:95-104` | high |
| B6 | **"Never partitioned" can mean only `partition: false` per queue.** `noTablePartitioning` is **not a user option**. `resolveBackend` overwrites every compatibility flag from the backend profile (`dist/attorney.js:479-491`), and the `postgres` profile sets none. So on stock Postgres:<br>- the `job` table is always `PARTITION BY LIST (name)`, with `job_common` attached as `DEFAULT` (`dist/plans.js:866`, `:966`);<br>- the install includes the three partition functions (`job_table_format`, `job_table_run`, `job_table_run_async`);<br>- `queue_stats` is `PARTITION BY RANGE (captured_on)`.<br>A queue created with `partition: true` runs `CREATE TABLE … ATTACH PARTITION` at run time (`dist/plans.js:1135`), which a runtime role without CREATE cannot do. Getting the non-partitioned shape on Postgres would need `backend: 'cockroachdb'`, which also changes locking and fetch strategy. **That is not a fix.** | `dist/attorney.js`, `dist/plans.js`, `dist/contractor.js:32-43` | high |
| B7 | **The install SQL's effect is date-dependent (its text is not).** The code comment: "The date is read in SQL when the statement runs. The emitted DDL is then the same on every call, including in the v35 migration and the exported create plans." (`dist/plans.js:2003-2004`). So a generated Prisma migration file is stable and its checksum does not move. `plans.create()` appends `ensureQueueStatsPartitions` unless partitioning is off (`dist/plans.js:179`). This is a `DO $$` block that creates `queue_stats_YYYYMMDD` for today and tomorrow, using `(job_now() AT TIME ZONE 'UTC')::date` (`dist/plans.js:2007-2030`). Two installs on different days therefore leave differently named partitions. At run time new partitions are made only when `persistQueueStats` is on (`dist/boss.js:293-295`). With it off, the two install-time partitions stay as they are. The plan's "equality test … with date partitions normalised" (plan line 520) is needed. | `dist/plans.js`, `dist/boss.js` | high |
| B8 | **Exported plan helpers, no connection needed:**<br>- `getConstructionPlans(schema?, { createSchema?, backend? })` → string;<br>- `getMigrationPlans(schema?, version?, …)`;<br>- `getRollbackPlans`, `getUninstallPlans`, `getIndexBloatPlans`.<br>`getConstructionPlans` takes **no partitioning option** (`ConstructionPlanOptions`, `dist/types.d.ts:484`). The instance method `detectSchemaDrift()` returns `SchemaDriftReport`, and its `extraIndexes` is "informational only … does not make the schema not ok" (`dist/types.d.ts:1696-1716`). It is weaker than an equality test and needs a running instance. | `dist/index.d.ts:12-26,114`; `dist/types.d.ts` | high |
| B9 | **Schema objects** from `dist/schema.json`, as the version's own expected set.<br>- Partitioned (the stock-Postgres shape):<br>&nbsp;&nbsp;- 11 tables: `bam`, `instance`, `job`, `job_common`, `job_dependency`, `queue`, `queue_stats`, `schedule`, `subscription`, `version`, `warning`;<br>&nbsp;&nbsp;- 197 columns, 19 constraints, 19 indexes;<br>&nbsp;&nbsp;- 6 functions: `create_queue`, `delete_queue`, `job_now`, `job_table_format`, `job_table_run`, `job_table_run_async`;<br>&nbsp;&nbsp;- enum `job_state`: `created`, `retry`, `active`, `completed`, `cancelled`, `failed`;<br>&nbsp;&nbsp;- plus the two date partitions (B7).<br>- Non-partitioned (other backends): 10 tables (no `job_common`), 160 columns, 18 constraints, 20 indexes, 3 functions.<br>`create_queue` is plpgsql with SECURITY INVOKER. | `dist/schema.json`; `dist/plans.js` | high |
| B10 | **Same-transaction enqueue with Prisma.** `fromPrisma(tx)` "Requires Prisma v7+ with @prisma/adapter-pg". It calls `tx.$queryRawUnsafe` and is passed per call as `{ db: fromPrisma(tx) }`. The adapters page: "fromPrisma wraps a transaction for per-call operations. It can't be the constructor db in new PgBoss({ db }) while migrate: true or supervise: true (both the default) is set, because Prisma rejects a multi-statement query." So the constructor keeps its own `pg` pool, and only the per-call `send` runs inside the Prisma transaction. 0c pins the needed `@prisma/adapter-pg` 7.10.1 **[0c]**. Rollback covering both the job and the app row is documented, not measured. | pgboss.io/api/adapters (`check-facts/web/api_adapters.txt` l.79, l.86); `dist/adapters/prisma.js` | high (documented); not measured |
| B11 | **The `clock` option is for tests only:** "These options exist for tests. Leave them unset in production." The `clock` entry: "The clock also takes over the Postgres side, where ${schema}.job_now() reports the same time for pg-boss's own statements." The qualifier matters: only pg-boss's own statements see the test time. That bears on the plan's "Clock adapter" (plan line 539, 0f task 4). | pgboss.io/api/constructor, "Testing" | high |
| B12 | **A global pg-types parser reaches pg-boss:** "Whatever a global pg-types parser returns reaches pg-boss and the public API unchanged, because pg-boss doesn't re-parse the values it reads back." This matters if 0b2/0c set a global timestamptz parser. That depends on 0a2/0b2 as merged. | pgboss.io/api/constructor, "Custom type parsers" | high |

### 1.3 pg-boss resolved tree (pg-boss 12.41.0 + `@opentelemetry/api` 1.10.0, alone)

There are 24 packages (`prep2/dl/npm-tree-0f`). Licence counts: MIT 19, Apache-2.0 2, ISC 2,
`(MIT OR CC0-1.0)` 1. `npm audit`: 0 vulnerabilities.

| Package | Version | Licence | Note |
|---|---|---|---|
| pg-boss | 12.41.0 | MIT | |
| @opentelemetry/api | 1.10.0 | Apache-2.0 | peer |
| cron-parser | 5.10.7 | MIT | → luxon 3.7.2 MIT |
| non-error | 0.1.0 | MIT | |
| pg, pg-connection-string, pg-pool, pg-protocol, pg-types, pgpass | 8.23.1, 2.14.1, 3.14.0, 1.16.1, 2.2.0, 1.0.5 | MIT | same versions as [0c]'s tree |
| pg-cloudflare | 1.4.1 | MIT | optional |
| pg-int8 | 1.0.1 | ISC | |
| postgres-array, postgres-bytea, postgres-date, postgres-interval | 2.0.0, 1.0.1, 1.0.7, 1.2.0 | MIT | |
| rrule-temporal | 2.3.1 | MIT | published 2026-12-04T15:55Z, after pg-boss itself; → temporal-spec 1.0.1 **Apache-2.0** |
| serialize-error | 13.1.0 | MIT | → **type-fest 5.10.0 `(MIT OR CC0-1.0)`** → tagged-tag 1.0.0 MIT |
| split2 | 4.2.0 | ISC | |
| xtend | 4.0.2 | MIT | |

- **rrule-temporal and `Temporal`.** rrule-temporal 2.3.1 takes `globalThis.Temporal` when it
  exists and otherwise a Temporal implementation bundled in the same file:
  `J=globalThis.Temporal??sd` in `dist/src-DgLa5sNy.js` (183,027 bytes), where `sd` is built in
  that file. Node 26.14.0 has `Temporal` as a global (`typeof Temporal` is `object`, checked with
  the pinned node), so the global is used. Confidence high for the code; which one is used was
  not run.
- **Loose transitive ranges.** `rrule-temporal` resolved to 2.3.1 from the range `^2.3.0`, and
  the other transitive dependencies are ranges too. Exact pins at the top level do not freeze
  them; only `package-lock.json` and `npm ci` do.

### 1.4 Merged npm simulation for 0f

- **Command:** on copies of the repository's `package.json` files and `package-lock.json`, run
  `npm install --package-lock-only --ignore-scripts --save-exact -w @granivan/worker pg-boss@12.41.0 @opentelemetry/api@1.10.0`.
- **Result:** 24 packages added, 0 removed, 0 changed; `npm audit` 0 vulnerabilities.
  `type-fest` 5.10.0 nests under `serialize-error/node_modules`, because the root already holds
  type-fest 0.21.3.
- **Licence check:** the only licence outside the plain id list is `type-fest` 5.10.0
  `(MIT OR CC0-1.0)`. It passes if the checker evaluates SPDX `OR` (plan line 153). The same
  expression is already on main in type-fest 0.21.3 (`node_modules/type-fest` in
  `/home/user/granivan-main-ro/package-lock.json`: version 0.21.3, licence
  `(MIT OR CC0-1.0)`). This depends on 0a2 as merged.
- **Not included:** the simulation used the current main lockfile, so it does not include 0c's
  Prisma tree. `pg` 8.23.1 equals 0c's exact pin **[0c]** and will dedupe, but that was not
  simulated with 0c merged. This depends on 0c as merged.

### 1.5 graphile-worker 0.18.1 (the comparison 0f item 1 asks for)

| # | Fact | Source | Conf. |
|---|---|---|---|
| G1 | 0.18.1, published 2026-12-02. **MIT**. `engines`: `node >=22.18.0`. ESM. One maintainer. | `npm view graphile-worker@0.18.1 --json`; the tarball | high |
| G2 | Dependencies include `pg ^8.11.3`, `json5`, `yargs`, `cosmiconfig`, `@types/pg`, `@types/debug`, `@graphile/logger`, and `graphile-config ^0.0.1-beta.16` (a pre-release range). | the same | high |
| G3 | Needs Postgres 12+: `dist/migrate.js` checks `server_version_num < 120000`. Not probed on 18.7. | the tarball | high (code); not measured |
| G4 | **There is no option to skip migration at start; only a graphile-config plugin middleware on `migrate`/`bootstrap` can intercept it.** `getUtilsAndReleasersFromOptions` in `dist/lib.js:325` calls `migrate()` with no option. `migrate()` first runs one SELECT of `server_version_num` and the latest `migrations` ids (`dist/migrate.js:89-93`); that always runs. The install and the migrations then run inside `middleware.run("bootstrap", …)` (`dist/migrate.js:19`) and `middleware.run("migrate", …)` (`:123`). In graphile-config 0.0.1-beta.18 (the version resolved in the tree), `executeMiddleware` calls `middleware(next, arg)` and the activity runs only if `next` is called (`dist/middleware.js:36-46`), so a plugin can return without migrating. With a current schema and no such plugin it only SELECTs; otherwise it runs DDL as the connected role. | the tarball's `dist/lib.js`, `dist/migrate.js`; graphile-config 0.0.1-beta.18 `dist/middleware.js` | high (code); medium (how practical such a plugin is) |
| G5 | Schema: 20 SQL migrations (`sql/000001.sql` … `000020.sql`). Tables `jobs`, `job_queues`, `tasks` and `known_crontabs`, all four renamed to `_private_*` by `sql/000016.sql:2-5`; plus functions, triggers and the type `job_spec`. The `migrations` table is created by the bootstrap in `dist/migrate.js:22-29` (`create table if not exists … migrations`), not by a file in `sql/`. No extension. | `sql/`; `dist/migrate.js` | high |
| G6 | Enqueue in any transaction through the SQL function `graphile_worker.add_job(identifier, payload, queue_name, run_at, max_attempts, job_key, priority, flags, job_key_mode)` (created by `sql/000016.sql:8`, redefined with the same signature by `CREATE OR REPLACE` in `sql/000018.sql:4` and `sql/000020.sql:1`; the current definition is `sql/000020.sql:1`). Callable through Prisma `$executeRaw`, but not measured. | `sql/000016.sql`, `000018.sql`, `000020.sql` | high (code); not measured |
| G7 | **Retry default:** `max_attempts` 25 (table default, `sql/000011.sql:58`). Back-off is `exp(least(attempts, 10))` seconds (`dist/sql/failJobs.js:21`). | the tarball | high |
| G8 | Resolved tree (`prep2/dl/npm-tree-gw`): 68 packages. MIT 58, ISC 8, `0BSD` 1 (tslib 2.9.1), and **`Python-2.0` 1 (argparse 2.0.1), outside the allowlist**. `PSF-2.0` is a different SPDX id. `npm audit`: 0. | `npm-tree-gw/package-lock.json` | high |

### 1.6 `@opentelemetry/api`

- Newest 1.x is **1.10.0**, published 2026-10-20T18:23Z; the previous was 1.9.1 (2026-03-25).
  Only majors 0 and 1 exist.
- Licence **Apache-2.0**, in `package.json` and the Apache text in `LICENSE`. There is no
  `NOTICE` file in the tarball. `engines`: `node >=8.0.0`. No dependencies. Exports `.` and
  `./experimental`.
- Integrity `sha512-lMkyes8iHrG+mk6WH7X70MdCLI2RS0FwNBY1PyQ8UemaijE2m5mv5A0Niy3HtbYTFrgkUEQjFMXmSAk2hQDuPQ==`.
- It satisfies pg-boss's peer range `^1.9.0`.
- Source: `npm view @opentelemetry/api time dist-tags --json`, and the tarball. Confidence high.

### 1.7 zod

- `latest` is **4.6.7**, published 2026-10-12. This **equals the pin** already on main in
  `packages/core/package.json` (`"zod": "4.6.7"`).
- **MIT** ("Copyright (c) 2025 Colin McDonnell"). No dependencies, no `engines`; ships ESM and CJS.
- Integrity `sha512-g8W2D2kU6a8untc053fX1uVBKzM7yqAxW/3zwk83+6RyF2+SKOuV+c0wBDhUwzV1PaGapmZH+rmcUzPf+3CGwg==`.
- Nothing to change. Confidence high.

### 1.8 Logger

- **The plan names no logger package.** 0f's goal says "a JSON logger in TS and …"
  (plan line 511), and the Python side uses stdlib `logging`. inflect-compliance uses
  `pino ^10.4.0` (its `package.json`), for reference only.
- If a package is wanted, **pino 10.4.0** is the candidate:
  - published 2026-10-02, MIT, CommonJS, no `engines`;
  - a 13-package tree, MIT 12 and ISC 1 (split2), in `prep2/dl/npm-tree-pino`;
  - `npm audit`: 0.
- **A hand-written JSON line writer needs no dependency.** Choosing one is 0f's decision, not
  a registry fact.
- Confidence: high for the registry facts.

### 1.9 yaml (npm), for 0e

- `latest` is **2.9.1** and **equals the pin** on main; the `next` tag is 3.0.0-2. Licence ISC.
  `engines`: `node >= 14.6`.
- The docs say `version` defaults to `'1.2'`, `parse('No')` gives `'No'`, and `uniqueKeys`
  defaults to `true`. A duplicate key is the error `DUPLICATE_KEY`. For `merge` the options
  table gives the default as "1.1: true 1.2: false" with "Enable support for << merge keys.
  Default value depends on YAML version." Since `version` defaults to `'1.2'`, **`<<` is not
  merged under the defaults** (`check-facts/web/yaml.txt` l.222-225, l.255-258). Running the
  library confirmed it (§2.6).
- See §2.6 for how this differs from PyYAML.
- Source: https://eemeli.org/yaml/ (`prep2/dl/yaml-docs/e.txt` lines 202-205, 1586-1587).
  Confidence high.

## 2. PyPI

All packages are for CPython 3.12. Wheel hashes are sha256 and were checked against PyPI.

### 2.1 Versions, licences, Python ranges

| Package | Version / date | Licence (metadata / file) | Requires-Python | Requires | Typed | Conf. |
|---|---|---|---|---|---|---|
| pydantic-settings | **2.16.4**, 2026-12-03 (latest) | `License-Expression: MIT` / MIT | `>=3.11` | `pydantic>=2.7.0`, **`python-dotenv>=1.2.2` (mandatory)**, `typing-extensions>=4.0.0`, `typing-inspection>=0.4.0`; extra `yaml` → `pyyaml>=6.0.1` | `py.typed` | high |
| python-dotenv | **1.2.4**, 2026-10-01 | `License: BSD-3-Clause` (free text; **no `License-Expression`, no classifier**) / BSD-3 text | `>=3.10` | none (extra `cli` → click) | — | high |
| pydantic | **2.14.4**, 2026-11-19 (latest; equals the pin on main) | `License-Expression: MIT` | `>=3.10` | `annotated-types>=0.6.0`, `pydantic-core==2.50.5`, `typing-extensions>=4.16.0`, `typing-inspection>=0.4.4` | yes | high |
| pydantic-core | 2.50.5, 2026-11-19 | MIT | `>=3.10` | `typing-extensions` | yes | high |
| typing-inspection | 0.4.5, 2026-11-04 | MIT | | | | high |
| annotated-types | 0.8.0, 2026-07-23 | MIT | | | | high |
| typing-extensions | 4.16.0, 2026-07-02 | PSF-2.0 | | | | high |
| PyYAML | **6.0.4**, 2026-11-20 (latest; already in `uv.lock` as a dev-only transitive) | `License: MIT` plus an MIT classifier (no `License-Expression`) / MIT | `>=3.10` | none | **no** `py.typed`; ships the C extension `_yaml.cpython-312-*.so` | high |
| types-PyYAML | **6.0.12.20261206**, 2026-12-06 | `License-Expression: Apache-2.0` / the typeshed Apache-2.0 text, which also says parts are MIT | `>=3.10` | none | stubs only (`yaml-stubs/py.typed`) | high |
| asyncpg, asyncpg-stubs | 0.32.0, 0.32.0 | see **[0c]** | | | | — |
| opentelemetry-api (Python) | 1.46.1, 2026-12-04 | `License-Expression: Apache-2.0` | `>=3.10` | `typing-extensions>=4.5.0` | yes | high |

- **opentelemetry-api (Python) is not named by the plan or the phase doc** for these steps.
  It is listed only so 0f can decide.
- **The license-metadata point** (python-dotenv and PyYAML carry free text, not an SPDX
  expression) matters only for how 0a2's checker reads Python metadata. The plan maps text
  through one table (plan line 153). Both strings are exact SPDX ids. This depends on 0a2 as
  merged.

### 2.2 Wheels (cp312)

| Package | Wheel | sha256 |
|---|---|---|
| pydantic-settings 2.16.4 | `py3-none-any` | `4847e7bee4579e8cc3c74beb22e462807270811e6aaadb4d07271a481e9daa75` (sdist `673acf91cd87e608bdebb9fe45796ba643714357299f9484642d5601b145b508`) |
| python-dotenv 1.2.4 | `py3-none-any` | `42269a8a5b3fd54ffa6f3d84b18abed50064717576b4ecf03dc4a55d8aa04fdc` (sdist `f0d53e69935a851c0dcc78f3ab7aaccd8cabef0b92382b576b824212902873c0`) |
| pydantic-core 2.50.5 | `cp312-manylinux2014_x86_64` | `470bbc2495367f60d3ca849a8039e4c164701d10637e7743f4427d92651bdb6d` |
| | `cp312-manylinux2014_aarch64` | `07a62d44515d674d750cfd86b7ce1dd93111be870f378d7c27b37aeb78d0cb4a` |
| | `cp312-macosx_11_0_arm64` | `a9bcf23628860d5a90cacdc188ee3b7d0547a38eb985214f03e7002a6ca0e558` |
| PyYAML 6.0.4 | `cp312-manylinux2014_x86_64.manylinux_2_17_x86_64.manylinux_2_28_x86_64` | `93bfb2459195406a518e2f487a9bbf01df240175f31e06f5a252ac6734c7bbf0` |
| | aarch64, same tag set | `45e37dd647db9d67b757444c74060c064ace5fdaa08f42bf4fda3812275d423e` |
| | `cp312-macosx_11_0_arm64` | `4d30c2f186612bd2f9f07c08a4c96721af59cfc8da3ec7cb27dfa2834e8bb019` |
| | sdist | `e24bf71af8a432d7808fabff134d38dfe16d3cbb41f2873bb4b1e42422de0a1a` |
| types-PyYAML 6.0.12.20261206 | `py3-none-any` | `ff9edf01ca2e513a10bfee745e6be045dc4e835491ecb4b2c55b583bfc6675a6` (sdist `1acf26554738b7149f32e6ee4337cbee0ac2223d385f8369fdfb0c2c6b70a44e`) |
| opentelemetry-api 1.46.1 | `py3-none-any` | `d1250d198381c8e55dc42239e073a9c413cd4149281419971ab766f9e8e2e4b5` |

All three platforms have cp312 binary wheels for the two compiled packages, pydantic-core
and PyYAML. asyncpg's wheels are in **[0c]**.

Source: the `urls` member of `https://pypi.org/pypi/<name>/<ver>/json`, and the downloaded files.
Confidence high.

### 2.3 Resolved Python sets (`uv pip compile --universal --python-version 3.12`)

- **Runtime set** (`prep2/dl/uv-compile/runtime.txt`), with no platform markers:
  `annotated-types==0.8.0`, `asyncpg==0.32.0`, `pydantic==2.14.4`, `pydantic-core==2.50.5`,
  `pydantic-settings==2.16.4`, `python-dotenv==1.2.4`, `pyyaml==6.0.4`,
  `typing-extensions==4.16.0`, `typing-inspection==0.4.5`.
- **The dev set** adds `asyncpg-stubs==0.32.0` and `types-pyyaml==6.0.12.20261206`.
- **Licences in the transitive tree:** MIT, BSD-3-Clause, Apache-2.0 and PSF-2.0. **All are in
  the planned allowlist.** This depends on 0a2 as merged.

### 2.4 Merged `uv lock` simulation

- **Setup:** copies of the repository's `pyproject.toml` files in `prep2/dl/uv-merged/`.
  - `py/core` dependencies: `asyncpg==0.32.0`, `pydantic==2.14.4`, `pydantic-settings==2.16.4`,
    `pyyaml==6.0.4`.
  - Root dev group adds: `asyncpg-stubs==0.32.0`, `types-pyyaml==6.0.12.20261206`.
- **Result:** 66 packages resolved with CPython 3.12.13. Added: `asyncpg`, `asyncpg-stubs`,
  `pydantic-settings`, `python-dotenv`, `types-pyyaml`. `pyyaml` 6.0.4 moves into
  `granivan-core`'s `requires-dist`. Nothing else changed.
- **Shape matches the plan.** The lock gets the cp312 wheels for asyncpg (manylinux_2_28
  x86_64/aarch64, macOS arm64), pyyaml and pydantic-core. This is the plan §2.1 shape: the
  lock is regenerated, and `uv sync --all-packages --frozen` fails on a stale lock.
- Confidence high.

### 2.5 pydantic-settings behaviour that 0e's helper must override

| # | Fact | Source | Conf. |
|---|---|---|---|
| P1 | **`import pydantic_settings` imports `dotenv` at module load** (`sources/providers/dotenv.py:12`). Disabling the dotenv source does not remove the package. It is a mandatory runtime dependency. | wheel `pydantic_settings/sources/providers/dotenv.py` | high |
| P2 | **The env source is on by default.** The default `settings_customise_sources` returns `init_settings, env_settings, dotenv_settings, file_secret_settings`. To get "configuration is data", the helper must override it to return only its own source(s). | wheel `pydantic_settings/main.py` | high |
| P3 | `BaseSettings.model_config` defaults (`main.py:699-740`):<br>- `extra='forbid'`, `validate_default=True`;<br>- **`case_sensitive=False`**;<br>- `env_ignore_empty=False`, so an empty env value is kept as `""`;<br>- `secrets_dir=None`, `yaml_file=None`. | wheel `pydantic_settings/main.py` | high |
| P4 | **Missing directory, missing file and stripping differ.**<br>- **Strip:** the flat `SecretsSettingsSource` returns `value.strip()` (`sources/providers/secrets.py:168`); the `NestedSecretsSettingsSource` also strips (`.strip()`, `sources/providers/nested_secrets.py:251`).<br>- **Missing directory:** the flat source only **warns** (`warnings.warn(f'directory "{path}" does not exist')`, `secrets.py:85`). A setting `secrets_dir_missing: 'ok' \| 'warn' \| 'error'` exists (`main.py:91`, default `None` at `:737`), but **only the nested source reads it** (`nested_secrets.py:56-62`, `:151-158`, where `'error'` raises `SettingsError`). The flat source ignores it.<br>- **Missing file in an existing directory:** skipped with **no warning at all**: "path does not exist, we currently don't return a warning for this", then `continue` (`secrets.py:138-142`; a debug log only when debug logging is on).<br>The TS side must strip identically, or neither side should. OD-91 reads a password from a file path, so the missing-file case is the one that matters. | wheel `pydantic_settings-2.16.4-py3-none-any.whl` (sha256 matches PyPI): `main.py`, `sources/providers/secrets.py`, `sources/providers/nested_secrets.py` | high |
| P5 | `YamlConfigSettingsSource` loads with `yaml.safe_load(yaml_file) or {}`, so it inherits PyYAML's YAML 1.1 behaviour and silently keeps the last duplicate key (§2.6). | wheel `pydantic_settings/sources/providers/yaml.py` | high |

### 2.6 YAML: TS `yaml` 2.9.1 (YAML 1.2) and PyYAML 6.0.4 `safe_load` (YAML 1.1) disagree

| Input | PyYAML 6.0.4 `safe_load` (YAML 1.1) | npm `yaml` 2.9.1 `parse`, defaults (YAML 1.2 core) | Agree? |
|---|---|---|---|
| `yes`, `no`, `on`, `off` in three casings each (`yes`/`Yes`/`YES`, `no`/`No`/`NO`, `on`/`On`/`ON`, `off`/`Off`/`OFF`) | bool (run: `yes` → `True`) | string (run: `yes` → `'yes'`; docs: `parse('No')` → `'No'`) | **no** |
| mixed case, e.g. `yEs`, `oN` | string: the resolver regex lists only the three casings | string | yes |
| `y`, `n` | string (not in the regex) | string | yes |
| `true`/`True`/`TRUE` | bool | bool (run: `True` → `true`) | yes |
| `017` | int 15 (octal: `[-+]?0[0-7_]+`) | int 17 (decimal) | **no** |
| `0o17` | string | int 15 | **no** |
| `1:30` | int 90 (sexagesimal) | string | **no** |
| `1_000` | int 1000 | string | **no** |
| `1e3` | **string**: the float regex needs a `.` | float 1000 | **no** |
| `2026-12-09` | `datetime.date` (timestamp resolver) | string (the 1.2 core schema has no timestamp tag) | **no** |
| `<<` merge key | merged (`SafeConstructor.flatten_mapping`; run: `c` became `{k: 1}`) | **not merged** under the default version 1.2 (`merge` default false): `c` became `{'<<': {k: 1}}` | **no** |
| a duplicate key | **last one wins, silently**: `construct_mapping` has no duplicate check (`constructor.py:132-145`, `:218-221`; run: `{a: 2}`) | **error `DUPLICATE_KEY`** (`uniqueKeys` default `true`; run: "Map keys must be unique at line 2, column 1") | **no** |

- **Sources.** PyYAML: `yaml/resolver.py` (bool regex at l.171-175:
  `^(?:yes|Yes|YES|no|No|NO|true|True|TRUE|false|False|FALSE|on|On|ON|off|Off|OFF)$`) and
  `yaml/constructor.py` in wheel `pyyaml-6.0.4-cp312-…manylinux_2_28_x86_64.whl` (sha256
  `93bfb245…`, matches PyPI), plus the PyYAML docs. npm `yaml`: https://eemeli.org/yaml/ and
  the YAML 1.2.2 spec https://yaml.org/spec/1.2.2/ §10.3.2 (int `[-+]? [0-9]+` base 10,
  `0o [0-7]+` octal, float `[-+]? ( \. [0-9]+ | [0-9]+ ( \. [0-9]* )? ) ( [eE] [-+]? [0-9]+ )?`,
  no timestamp tag; `check-facts/web/yaml122.txt` l.4378-4384).
- **Both columns were run** on every row above (§0, "What was executed"), with the yaml tarball's
  sha512 matching `npm view yaml@2.9.1 dist.integrity`. Confidence high.
- **0e consequence:** use a strict PyYAML loader (a `SafeLoader` subclass that refuses
  duplicate keys and restricts implicit resolvers), or restrict config files to quoted strings
  and plain decimal integers. Prove both languages agree with one shared vector file, and
  include in it the three bool casings, a mixed-case case (`yEs`), `017`, `0o17`, `1e3`, a
  date, a `<<` key and a duplicate key.

## 3. Step 0c2: Prisma facts (no new dependency)

Plan §5.4 says "New dependencies. None." 0c2 reuses 0c's Prisma 7.10.1 **[0c]**. Plan line 345
says to scope the drift and enum checks to the Prisma-managed schemas, so that 0f's `pgboss`
schema does not trip them. The facts below were read statically from the 0c tarballs
(`prisma` 7.10.1 extracted to `prep2/dl/prisma-x`, `@prisma/config` 7.10.1 to
`prep2/dl/prisma-config-x`).

| # | Fact | Source | Conf. |
|---|---|---|---|
| R1 | `prisma migrate diff` accepts exactly one `--from-…` and one `--to-…` from `empty`, `config-datasource`, `schema`, `migrations`. It also takes `--script`, `--exit-code` (exit 2 when there are changes), `--output`/`-o` and `--config`. It **refuses** with a message: `--from-url`/`--to-url`, `--[from/to]-schema-datasource`, `--[from/to]-schema-datamodel` and `--[from/to]-local-d1`. | `prisma-x/package/build/cli.js`, the `parse` of the diff command | high |
| R2 | `@prisma/config` 7.10.1 fields (`dist/index.d.ts`):<br>- `datasource.shadowDatabaseUrl` (l.28);<br>- `migrations.path`;<br>- `migrations.initShadowDb`: "Provide a SQL script that will be used to setup external tables and enums during migration diffing." (l.131);<br>- `migrations.seed`;<br>- `enums.external` (l.54) and `tables.external` (l.219): "Prisma will not modify the structure of these tables and not generate migrations for those tables." (the enum text says the same of enums);<br>- `experimental.externalTables`: "Enable experimental external tables support." (l.69).<br>**The gate is in `dist/index.js`, not the `.d.ts`.** `validateExperimentalFeatures` refuses `tables.external`, `enums.external` and **`migrations.initShadowDb`** unless `experimental.externalTables` is `true`: "The `tables.external` configuration requires `experimental.externalTables` to be set to `true`.", and the same for the other two (`dist/index.js:239`, `:245`, `:411`, `:416`, `:422`).<br>**Which commands get the filter** (`prisma` `build/cli.js`): the migrate class passes `filters:this.schemaFilter` (`{externalTables, externalEnums}`) to `createMigration`, `diagnoseMigrationHistory`, `devDiagnostic`, `applyMigrations`, `evaluateDataLoss` and `schemaPush`, and `filter:this.schemaFilter` to `reset`. The `migrate diff` handler builds its own: `migrateDiff({…, filters:{externalTables:n.tables?.external??[], externalEnums:n.enums?.external??[]}})`. So `migrate dev`, `migrate deploy`, `migrate status`, `migrate reset`, `db push` and `migrate diff` all honour it. | `prisma-config-x/package/dist/index.d.ts` and `dist/index.js`; `prisma-x/package/build/cli.js` | high |
| R3 | `tables.external` filters **tables**, not namespaces. Whether a separate `pgboss` schema is invisible to `migrate diff` depends on which namespaces the engine introspects: the datasource's `schemas` list, or the connection's default schema when that list is absent. **That is in the Rust/Wasm schema engine and was not read or probed today.** 0c2 should prove it with a test: install an object in `pgboss` and assert that `migrate diff --exit-code` still exits 0. | — | low (unverified) |

## 4. Licences outside the planned allowlist

Every item depends on 0a2 as merged.

| Package | Licence | Who brings it | Verdict |
|---|---|---|---|
| type-fest 5.10.0 | `(MIT OR CC0-1.0)` | pg-boss → serialize-error 13.1.0 (0f) | Passes if the checker evaluates SPDX `OR` (plan line 153). Otherwise it needs a version-pinned exception. The same expression is already on main in type-fest 0.21.3. |
| argparse 2.0.1 | `Python-2.0` (not `PSF-2.0`) | graphile-worker 0.18.1 → … (0f, if chosen) | Outside the list; needs an exception. One more point against graphile-worker. |
| (none) | — | 0c2, 0d2, 0e | All Python licences are MIT, BSD-3-Clause, Apache-2.0 or PSF-2.0. |

Exceptions already known from 0c, and BlueOak/CC-BY on main: see **[0c]** §5 and plan Q7
(plan line 81).

## 5. What each step should pin

### Step 0c2 (DB integrity and drift; plan §5.4)

- **No new package.** Use 0c's `prisma` 7.10.1 **[0c]** with
  `migrate diff --from-migrations prisma/migrations --to-schema <prisma schema> --exit-code`.
  Wire the shadow database through `datasource.shadowDatabaseUrl` in `prisma.config.ts`,
  because the URL flags are refused (R1).
- **Scope both checks to the Prisma-managed schemas** (plan line 345).
  - Prove with a planted `pgboss` object that the diff ignores it (R3, unverified).
  - Do not depend on `tables.external`: it is gated by `experimental.externalTables` (R2).
    `migrations.initShadowDb` is gated by the same flag, so both are experimental. If 0c2 does
    use them, `migrate diff` honours `tables.external`/`enums.external` (R2).
  - The enum check should read `pg_enum` joined to `pg_namespace` and filter to the Prisma
    schemas, so that pg-boss's `job_state` enum (B9) is out of scope.

### Step 0d2 (Python ledger client; plan §5.6)

- `asyncpg==0.32.0` as a runtime dependency of `granivan-core`.
- `asyncpg-stubs==0.32.0` in the dev group.
- **Move them together.** asyncpg-stubs needs `asyncpg>=0.32,<0.33`.
- Licences: Apache-2.0 and BSD-3-Clause. Item 7's fact file: **[0c]** §3 has the values; record
  them against 0a2's allowlist (depends on 0a2 as merged).

### Step 0e (configuration and secrets; plan §5.7)

- **Python runtime (`py/core`):**
  - `pydantic-settings==2.16.4`;
  - `pyyaml==6.0.4`, moved from dev-only transitive to a direct runtime pin;
  - `python-dotenv==1.2.4` arrives as a mandatory transitive (P1). Leave it unpinned at the top
    level, or pin it for clarity; uv locks it either way.
- **Python dev:** `types-pyyaml==6.0.12.20261206`. PyYAML ships no `py.typed`, and pyright is
  strict.
- **TS:** no change. `zod` 4.6.7 and `yaml` 2.9.1 are already pinned on main and are the
  latest.
- **Design consequences, from facts not opinions:**
  - override `settings_customise_sources` (P2);
  - set `case_sensitive=True` (P3);
  - refuse a missing secrets directory, and refuse a missing per-secret file (P4). Neither is
    the library default: the flat source warns on the first and is silent on the second.
    `secrets_dir_missing='error'` exists but only the nested source reads it, so it covers the
    directory case only, and only on that source;
  - one rule on stripping secret-file values, shared by both languages (P4; both Python sources
    strip);
  - a strict YAML loader on the Python side, or a scalar subset both sides read alike, proved
    by a shared vector file (§2.6).

### Step 0f (worker and queue; plan §5.8)

- **Queue: pg-boss.** On the facts above it beats graphile-worker on the phase doc's own test.
  - **Start-up install:** off with `migrate:false` (B3); graphile-worker has no option for it,
    and only a graphile-config plugin middleware could intercept it (G4).
  - **Retry defaults:** pg-boss's are explicit and overridable (B5); graphile-worker's are 25
    attempts with exp back-off (G7).
  - **Licences:** pg-boss's tree is clean bar an `OR` expression; graphile-worker's has
    Python-2.0 (§4).
  - **Against pg-boss:** one maintainer and schema churn of 8 versions in about 3 months (N1, N7).
- **Pins** (npm, exact, in `apps/worker` only):
  - `pg-boss` 12.41.0;
  - `@opentelemetry/api` 1.10.0, pinned directly because the pin guard ignores peers (N6).
  - `pg` 8.23.1 dedupes with 0c's pin (depends on 0c as merged).
  - Add a Dependabot ignore, or require a matching migration in the same PR, for every pg-boss
    bump (N7).
- **Constructor:**
  - `migrate:false`; `createSchema:false` (the Prisma migration creates the schema);
    `reindex:false`; `persistQueueStats:false`; `persistWarnings:false`;
    `useListenNotify:false`.
  - `supervise` and `schedule` decided explicitly. Both need runtime grants (B2).
  - `registerInstance` decided. If on, the role needs SELECT, INSERT, UPDATE and DELETE on
    `pgboss.instance`, because the prune runs at every registration, even with
    `supervise:false` (B4). `supervise` on also deletes from `instance`.
  - `openTelemetry.enabled` decided, or the `trace_context` column used (N6).
  - `clock` left unset (B11).
- **Queues:**
  - every queue `partition:false` (B6);
  - every job class sets `retryLimit`, `retryDelay` and `retryBackoff` from configuration,
    because the library's are 2/0/false (B5).
- **Schema install:**
  - put `getConstructionPlans('pgboss', { createSchema: false })` output for 12.41.0, after an
    explicit `CREATE SCHEMA pgboss`, into a Prisma migration;
  - the equality test compares the catalogue with the date-named `queue_stats_YYYYMMDD`
    partitions normalised (B7);
  - do not rely on `detectSchemaDrift()` for equality, because it ignores extra indexes (B8).
- **Transactional enqueue:** per call, `send(…, { db: fromPrisma(tx) })` with 0c's
  `@prisma/adapter-pg` 7.10.1. Never the constructor `db` (B10).
- **Logger:** none is named by the plan. Python uses stdlib `logging`. For TS, either no
  dependency, or `pino` 10.4.0 (MIT, tree MIT/ISC) if a package is chosen (§1.8). Python
  `opentelemetry-api` 1.46.1 (Apache-2.0) only if 0f wants Python spans.
- **Measure in 0f, not done here:**
  - install and run on Postgres 18.7;
  - rollback of a Prisma transaction holding a job;
  - ESM loading of pg-boss under Jest (plan line 539);
  - the full runtime grant set. B2 holds only the vendor's stated rules; 0f must derive the
    whole set for the options it chooses (B2, B4) and test that the runtime role works with
    exactly those grants and fails without each one.

## 6. Checker findings: review (2026-12-09)

Each finding was re-checked against the same tarballs, wheels and saved pages
(`prep2/check-facts/`, `prep2/dl/npm-pack/`), and by running the two YAML parsers. Fourteen
findings were received; all fourteen were accepted. Two were accepted with a correction.

| # | Finding | Verdict | Where fixed |
|---|---|---|---|
| 1 | `registerInstance` also DELETEs from `instance` | accepted, corrected: the prune does fail, but `start()` does not throw. `Registrar.start()` catches the registration error and emits `error` (`dist/registrar.js:64-69`). | B4; §5 0f |
| 2 | G4 overstated; graphile-config middleware can intercept | accepted | G4; §5 0f |
| 3 | R2 citation, `initShadowDb` gate, filter list, line order | accepted | R2; §5 0c2 |
| 4 | P4 incomplete (nested source, missing file, strip) | accepted | P4; §5 0e |
| 5 | PyYAML bool is three casings, not any case | accepted; confirmed by running (`yEs` → `'yEs'`) | §2.6 |
| 6 | npm `yaml` does not merge `<<` under 1.2 | accepted; confirmed by running | §1.9; §2.6 |
| 7 | pg-boss rebuilds only owned indexes | accepted | B4 |
| 8 | B7 title: effect, not text, is date-dependent | accepted | B7 |
| 9 | N3 quote is on the home page and README | accepted | N3 |
| 10 | N1 counts | accepted (309 published, 311 in `time`, 3 betas in 12.x) | N1 |
| 11 | Paraphrases in quote marks (N6, B10, B11, B12) | accepted; all four now verbatim | N6, B10, B11, B12 |
| 12 | B2 is not a full grant list; `createSchema` source | accepted | B2; §5 0f |
| 13 | G5 table list and source; G6 current definition | accepted | G5, G6 |
| 14 | Unsourced facts | accepted, corrected: rrule-temporal does not require a global `Temporal`; it falls back to a bundled one (`J=globalThis.Temporal??sd`). The npm `yaml` rows are no longer unverified: the library was run on them. | §0; §1.3; §1.4; §2.6 |

**Rejected findings:** none.
