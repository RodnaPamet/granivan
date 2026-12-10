# Step 0c2 design spec: migration safety and schema hygiene guards

Prepared 2026-12-09 for the session that builds Step 0c2. Read-only prep: nothing in any
repository was changed. Every fact names its source, the date read (2026-12-09 for all of
them) and a confidence. Facts are numbered F1 to F41 in the appendix.

- **Base.** granivan `main` at `306a098` (frozen copy `/home/user/granivan-main-ro`), with
  the owner rulings of 2026-12-09.
- **Revision of 22:45.** This version applies the checker's findings (`prep2/check-0c2/`).
  The 21:13 version is kept at `prep2/history-0c2/0c2-spec.2113.md`. The 0c prep spec was
  re-read at its 22:31 version, and every `0c-spec.md:<line>` below cites that version. Main
  changes: every DB check now reads through one ephemeral check role, never the migrator
  credential (§2.2); the checks refuse any cluster that is not a throwaway (§2.2); planted
  drift tests run on databases built from the migrations alone (§3.3); the Prisma diff config
  resolves its paths from its own directory (§2.3c); client freshness compares generated
  bytes (§2.3f); the orchestrator asserts the base build read the base files (§2.5); a rollback
  plan is added (§6.1); OQ-1 and OQ-4 became technical defaults TD17 and TD18 (§8.3). Rejected
  findings are listed at the end.
- **The 21:13 version replaced the 20:10 draft** (kept at `prep2/history-0c2/0c2-spec.2010.md`).
  That draft assumed Prisma's `_prisma_migrations` table and `prisma migrate deploy`. The 0c
  prep spec (`prep2/0c-spec.md`, 21:04) chose its own runner over `pg` and a history table
  `granivan_migration` (0c spec §2.1 and §8.2 T1). Every check here is written against that
  runner. §8.3 TD16 maps the design back to `_prisma_migrations` in case 0c as merged differs.
  OD-94 (2026-12-10) settled the runner, and Step 0c2's prompt now reads `granivan_migration`.
- **Not merged.** Steps 0a2, 0b2 and 0c are not merged.
  - **[0c]** marks a point that depends on 0c as merged ("depends on 0c as merged").
  - **[0a2]** marks a point that depends on 0a2 as merged.
  - 0c2 needs nothing from 0b2. No point here is marked [0b2].
- **The prompt.** `docs/roadmap/phases/phase-00-foundation.md:1104-1175`.
- **The plan.** `docs/plans/phase-0-plan.md:335-361` (§5.4).
- **Local probes.** All database probes ran on PostgreSQL 16.15 (`/usr/lib/postgresql/16/bin`)
  with Prisma 7.10.1. The 0c image, Postgres 18.7, could not run because no Docker daemon is
  present (F14; re-checked 2026-12-09 22:40: `docker info` reports no server, and
  `/var/run/docker.sock` is absent). Scripts are in `prep2/scripts-0c2/` and
  `prep2/scripts-0c2b/`; outputs are in `prep2/probe-0c2/`, `prep2/probe-0c2b/`,
  `prep2/probe-0c2c/`, the checker's `prep2/check-0c2/` and, for this revision,
  `prep2/probe-0c2r/` (P9 and P10, no database: the `nobody` user that Postgres needs cannot
  reach the scratchpad, so no new cluster was started).

## 1. Read-as-built checks

The prompt says: "check that these exist as this prompt assumes … If one differs, stop and
report." Rows 1-12 are the prompt's own items. Rows 13-27 are further stop conditions that the
design relies on.

| # | Item | At 306a098 | Evidence | Verdict for the builder |
|---|---|---|---|---|
| 1 | `02-architecture.md` §3.4 | present | `docs/roadmap/02-architecture.md:179-215` | Read. `migrator` may write "schema changes", not data. On live it is used only by the updater under a promoted manifest (G31). Group roles are bare names; LOGIN roles are `<base>_<binding>` (plan line 279). |
| 2 | §11 G35, G36, G37 | present | `02-architecture.md:1378-1384` | Name a guard for its invariant (G35). Every guard has a planted failure (G36). `account_id` is on every account row (G37). |
| 3 | §13.6 | present | `02-architecture.md:1529-1543` | No row covers migrations. 0c2's tests follow G36 and the "real Postgres" pattern of the `services/*` rows. |
| 4 | `00-decisions.md` row D1 | present | `00-decisions.md:34` | "`account_id` on every row, no global singletons, no hard-coded account." The account-index guard keys on it. |
| 5 | `prisma/schema/` | **absent** | `git ls-files` at 306a098 lists no `prisma/` (F10) | **[0c]** 0c spec §2.0 plans `base.prisma`, `database-binding.prisma`, `account.prisma`, `owner-command.prisma` and `migration-history.prisma`, and a root `prisma.config.ts` with no datasource URL. Re-read the file list as merged. |
| 6 | 0c's forward-only migrations | **absent** | no `prisma/migrations/` | **[0c]** 0c spec §2.0 plans five directories `<ts>_{schema_hygiene,append_only_helper,database_binding,account,owner_command}` plus `migration_lock.toml`. The base build of item 1 needs at least one. |
| 7 | Bootstrap command | **absent** | no `scripts/db/` | **[0c]** 0c spec §6: `node scripts/db/bootstrap-roles.ts --binding both --host --port --superuser postgres --superuser-password-file <f> --secrets-dir <d>`. It writes one file per LOGIN role, named `db-<base>-<binding>` (OD-91). Confirm it works on a second cluster with only another `--port` (OD-54 (a)). |
| 8 | Per-binding migrate runs | **absent** | no `scripts/db/migrate.ts` | **[0c]** `node scripts/db/migrate.ts --binding paper\|live [--i-am-applying-a-promoted-manifest] --host --port --secrets-dir <d> [--database <n>]`. The 22:31 0c spec has no `--password-file`: it is refused `MIGRATE_ARGS_INVALID`, and a `--database` that does not fit the binding is `MIGRATE_DATABASE_NAME_REFUSED` (`0c-spec.md:1498`). Live without the flag gives `LIVE_MIGRATION_NOT_ALLOWED`. **Also read how it finds `prisma/migrations`.** The base build (§2.5, TD3) runs the `migrate.ts` of a hard-linked copy of the workspace, so the path must resolve from the script's own location (`import.meta.dirname`) or from the cwd. It must not come from an absolute repo root. The orchestrator's base-build assertion (§2.5 step 3.2) catches it if it does. |
| 9 | Postgres service in `ci.yml` | **absent** | `grep -c 'services:' .github/workflows/*.yml` gives 0 for every file (F10) | **[0c]** 0c spec §6 puts the service in `test-ts` and `test-py`: image `postgres:18.7-trixie@sha256:64c8b0d3…a9328`, password `ci-${{ github.run_id }}-${{ github.run_attempt }}`, SCRAM initdb args, health check. `deploy/postgres/Dockerfile` holds the one image reference. 0c's guard `postgres-image-pinned-once` makes every `ci.yml` service image equal to it, so 0c2's two services inherit the rule. |
| 10 | repo-files helper of 0a2 | in the old place | `tests/guards/lib/repo-files.ts` (20 lines). `required-checks.test.ts:4` imports it. | **[0a2]** 0a2 moves it to `tests/helpers/repo-files.ts` (`REPO_ROOT`, `repoFiles(root?)`, `readRepoFile`, `listGitFiles`). |
| 11 | source-blocks helper of 0a2 | **absent** | no `tests/helpers/` | **[0a2]** `tests/helpers/source-blocks.ts` (`declarationOf`, `functionBodyOf`). 0c2 uses it only to bound reads in the workflow-shape guard. The `findMany` guard uses the TS AST (§2.9). |
| 12 | Step 0a's required-check list | present | header `ci.yml:3-4`; `REQUIRED_CHECKS` in `tests/guards/required-checks.test.ts:6-7`; aggregate `ci.yml:131-149`, `needs` on line 134 | **[0a2]** 0a2 may restructure the guard per workflow. Add `migration-safety` to whatever shape 0a2 leaves. |
| 13 | 0c's schema has no drift from its own migrations | **fails in the 0c draft** | Probe P1 (F25): the 0c draft migrations against the 0c draft schema give exit 2 and four `DROP DEFAULT` statements, on `account.created_at`, `database_binding.set_at`, `granivan_migration.applied_at` and `granivan_migration.applied_by`. The SQL sets `DEFAULT clock_timestamp()` and `DEFAULT current_user`. The schema (0c spec §2.4b) declares none. With `@default(dbgenerated("clock_timestamp()"))` on three fields and `@default(dbgenerated("CURRENT_USER"))` on `appliedBy`, the diff is empty, exit 0 (P2). | **[0c] Resolved in the 22:31 0c spec, re-check as merged.** That version declares the four defaults as `@default(dbgenerated(…))` and holds them with its own `tests/tamper/prisma-schema-matches-migrations.test.ts` (`0c-spec.md:742-749`, `:1525`). If 0c merges without them, 0c2's fresh-drift check is red on `main`, and the fix (a schema edit, no migration) is 0c's to make (OQ-3). |
| 14 | Every 0c table with `account_id` has an index leading with it; every FK is indexed | holds in the 0c spec | `account`: `account_id` is the PK. `owner_command`: `@@index([accountId, receivedAt], map: "owner_command_account_received")` with `CREATE INDEX owner_command_account_received ON owner_command (account_id, received_at)` (0c spec lines 660, 699). The only FK is `owner_command.account_id`, which that index leads. The earlier gap (F23) is closed in the 0c spec. | **[0c]** Re-check as merged. A failure is a stop (OQ-3). |
| 15 | No `findMany` without `take` outside tests | holds in the 0c spec | The only repository `findMany` in 0c is `tx.account.findMany({ select: …, take: 1000 })` (0c spec line 754). `findMany()` without arguments appears only in tests (lines 120, 1251), which the guard does not scan. | **[0c]** Re-check as merged. |
| 16 | 0c's Postgres enums, if any | none in the 0c spec | `binding` is `text` with a CHECK (0c spec §2.4b, `binding String`) | The enum guard's real-repo population is 0 enum types. That is allowed; the planted fixtures carry the proof (G36). |
| 17 | `prisma generate` in the setup action; client gitignored; output path | **absent** | `.github/actions/setup/action.yml:6-39` has no prisma step (F8) | **[0c]** 0c spec §6: the setup action fetches the hash-checked engine (`PRISMA_SCHEMA_ENGINE_BINARY`) and generates into `packages/db/src/generated/prisma` (gitignored). The client-freshness check reads that path. |
| 18 | Which schemas Prisma manages | `public` only in the 0c spec | `base.prisma` datasource has `provider = "postgresql"` and no `schemas` list (`prep2/probe-0c2b/prisma/schema/base.prisma`) | **[0c]** The scope is `prismaManagedSchemas()`: the `schemas` list, or `["public"]` when absent. 0f's `pgboss` sits outside (plan line 520). |
| 19 | How Prisma's diff gets a connection when passwords live in files (OD-91) | conflict, resolved here | OD-91: "Process configuration reads a database password from a secret-file path, never from a connection URL" (`docs/decisions/OD-91.md`). Prisma ignores `PGPASSWORD` (P3, F27). It passes the whole URL, password included, on the schema engine's argv (P4, F28). | Technical default TD5 (§2.2): an ephemeral read-only check role with a random password, created and dropped by each check, on throwaway clusters only. No OD-91 role password ever enters a URL. Owner decision OQ-5 confirms it. |
| 20 | Migrator role names | conflict in the documents | The prompt says `granivan_migrator` (phase-00 lines 970, 1007 and 1694, and line 1206 in Step 0d's prompt). Plan §3.4 and the 0c spec say `migrator_paper` / `migrator_live`. | **[0c]** Use 0c's names. The catalogue normaliser (§2.3e) is written against `<base>_<binding>`. |
| 21 | 0c's harness | **absent** | 22:31 0c spec §2.8 (`0c-spec.md:1036-1066`): `tests/helpers/db/tamper.ts` has **one** export, `withSuperuserForTamperTest(fn, db?)`, confined to `^(tests\|packages/[^/]+/tests)/tamper/`. Its `TamperContext` gives `superuser`, `migrator(b)`, `scratchDatabase(b, fn, { empty? })` (a template clone, or with `empty: true` an empty database owned by `migrator_<b>` named `granivan_test_c_<run>_<b>`) and `dbCli()` (`--host --port --superuser --superuser-password-file` and `--secrets-dir`). | **[0c]** 0c2 adds **no** export to `tamper.ts`: 0c's guard checks that it exports one name. The planted DB tests pass `t.dbCli().args` to the spawned check scripts. Stop if `dbCli()` as merged does not carry the superuser's name and file. |
| 22 | A declared list of databases | **absent** | 0c spec line 360: `export const TRADING_DATABASES = [{ name: 'granivan_paper', binding: 'paper' }, { name: 'granivan_live', binding: 'live' }] as const;` in `packages/db/src/roles.ts` | **[0c]** The orchestrator reads it and never hard-codes paper and live. |
| 23 | Ruleset (OA-30) | read by the plan, not by me | Plan line 12: the `main` ruleset (id 29114388) requires the 8 names and a PR, and blocks force pushes and deletion. "Require branches to be up to date" is **not stated**. | Read it through the API in 0c2's session; OQ-2 depends on it. |
| 24 | Merge queue | none | `ci.yml:13-17`: triggers are `pull_request`, `push` to `main` and `workflow_dispatch`. There is no `merge_group` (F18). | The design covers these three triggers only (TD13). |
| 25 | 0c's runner semantics | 0c spec §2.1 | Lock `pg_advisory_lock(hashtext('granivan_migration'))`. Per file: `BEGIN`; the file as one simple-protocol query; `INSERT INTO granivan_migration (name, sha256)`; `COMMIT`. Refusals before any apply: `MIGRATION_MISSING`, `MIGRATION_EDITED`, `MIGRATION_OUT_OF_ORDER`. A failure gives `MIGRATION_FAILED`. Names must match `^\d{14}_[a-z0-9_]+$` (`MIGRATION_NAME_INVALID`). | **[0c]** 0c2 reuses these five codes with the same meanings and never redefines them. |
| 26 | A migration file can defeat the runner's transaction | **true** (probe P6, F30) | A file `CREATE TABLE p_a …; COMMIT; CREATE TABLE p_b …; SELECT 1/0;` run by the runner's sequence fails with 22012. It leaves `p_a` committed and **no history row**: a half-applied database the runner cannot see. `CREATE INDEX CONCURRENTLY` fails cleanly (25001) and leaves nothing. | 0c2 adds the guard `migration-files-run-in-one-transaction` (§2.7b). It is the granivan form of inflect's "failed migration in the history". 0c spec T1 notes the CONCURRENTLY limit; it does not cover an explicit `COMMIT`. |
| 27 | `prisma.config.ts` has no datasource | 0c spec §2.1 | `export default { schema: 'prisma/schema', migrations: { path: 'prisma/migrations' } };` | 0c2 does **not** add a datasource to it: 0c's guard `prisma-config-has-one-candidate` keeps one config file. Probe P7 (F31) shows that `migrate diff --from-empty` with this config prints nothing and exits 0, a silent pass. So 0c2 never calls `--from-empty` or `--from-config-datasource` against the root config. Its diff config is passed with `--config` and lives under `scripts/db/` (§2.3c). Prisma resolves a config file's paths from the config file's own directory (P9, F34), so that file names `../../prisma/schema`. **[0c]** Check whether 0c's one-candidate guard also refuses a `--config` file under `scripts/db/`. If it does, widen that guard's allowlist by exactly this path in 0c2, with a reason. |
| 28 | The harness templates hold seven authority fixture tables | **true in the 0c spec** | `tests/fixtures/db/authority-fixtures.sql` creates `device_registry`, `mandate`, `ladder_state`, `slot_authority`, `trading_state`, `trading_trigger`, `promotion` in `public`, applied "to each template **before** the migrations" (`0c-spec.md:838-854`, `:977`). No Prisma model names them. Probe A7 (F14): a stray public table gives `DROP TABLE` and exit 2. | **[0c] Coordination item.** Every `migrate diff` on a template clone reports seven `DROP TABLE`. 0c2's drift tests therefore run on a database built from the migrations alone (§3.3). The same defect hits 0c's own `prisma-schema-matches-migrations.test.ts`, which runs on "a scratch clone of each template" (`0c-spec.md:1525`): feed it back to 0c now (OQ-3). |
| 29 | 0c's `role-grants.test.ts` reads every role's CONNECT on `granivan_*` databases | **true in the 0c spec** | "`has_database_privilege(role, db, 'CONNECT')` is true exactly for the LOGIN roles of that binding" for every `granivan_test_*` database (`0c-spec.md:1485`); "no unexpected role holds CONNECT on a `granivan_*` database, and scratch roles hold none"; "No prefix is ignored anywhere" (`0c-spec.md:1545-1554`, `:1989`). | **[0c] Coordination item.** 0c2's check role holds CONNECT on one test database while a planted DB test runs, so it races `role-grants` in `test-ts` (G51 flake). The fix is a shape exception in `role-grants`, agreed with 0c (§2.2, OQ-3). Stop if 0c as merged refuses it. |
| 30 | The migrator credential has fixed users | **true in the prompt** | Step 0c's prompt: "The granivan_migrator credential is used only by the migrate command and is never mounted into a running service" (`phase-00-foundation.md:1007-1008`). 0c's secrets table: `db-migrator-paper` is for "the migrate command only: in CI the migrate step of section 6, the template builder and the tamper helper" (`0c-spec.md:520`). | 0c2's checks never read a migrator file (§2.2). Only `migrate.ts` does, called by the orchestrator. The checks read the cluster superuser's file, which CI already holds for the bootstrap. **[0c]** Check that 0c's privileged-connection guard (`tests/guards/lib/privileged-db.ts`, `0c-spec.md:1242-1250`) admits `scripts/db/check-*.ts`, `catalogue-snapshot.ts`, `mark-throwaway-cluster.ts` and `migration-safety.ts` reading the superuser file. If it does not, extend its allowlist by exactly these paths, with a reason. |

**Stop conditions (summary).**

- 0c is not merged. Neither are 0a2's helpers.
- Row 13: if 0c merges without the four `dbgenerated` defaults, `migration-safety` is red on
  `main`. The fix belongs to 0c (OQ-3); 0c2 does not edit 0c's schema.
- Rows 14-15: if either fails as merged, the fix needs a migration, which the prompt forbids
  ("Out of scope: any new table, grant or migration"). Stop and report (OQ-3).
- Row 21: `dbCli()` gives tamper tests no superuser name and file to hand a spawned script.
- Row 28: report the fixture tables to 0c; 0c2's own tests avoid them.
- Row 29: `role-grants` admits no check role. Agree the shape exception with 0c first.

## 2. Design

### 2.0 Shape

- **One CI job on real Postgres.** The `migration-safety` job checks every database in
  `TRADING_DATABASES` (paper and live today). It uses two service clusters:
  1. **Upgraded cluster.** Each binding is built from the base commit's migrations through
     the real `migrate.ts`. Its catalogue is snapshotted. Then the head's migrations are
     applied through the head's `migrate.ts`.
  2. **Fresh cluster.** Each binding is built from the head's migrations alone.
  3. **Comparison.** Each database's history is checked against the files and against the
     migrator. Each database's schema is checked against the Prisma schema. The builds are
     checked against each other.
- **Static guards in `test-ts`.** These need no database:
  - enum members append-only;
  - every migration file runs in one transaction;
  - an `account_id` index on every account table;
  - an index on every foreign key;
  - `findMany` bounded by `take`;
  - the shape of the `migration-safety` job.
- **Planted DB failures** in `tests/tamper/migration-safety/`, in `test-ts`. Drift tests run on
  a scratch database built from the migrations alone (`scratchDatabase(b, fn, { empty: true })`
  plus the real migrate CLI), because the templates hold 0c's fixture tables (row 28). History
  and catalogue tests run on template clones. Every test spawns the real check scripts.

All new code is TypeScript. Scripts follow `scripts/ci/` conventions, as 0c's `scripts/db/`
does: a `package.json` with `"type": "module"`, run as `node <file>.ts` (Node 26 strips types;
`package.json:22-23` runs `.ts` this way), erasable syntax only (`tsconfig.json:13`), and `.ts`
import extensions (`tsconfig.json:14`). 0c adds `scripts/db` to `tsconfig.json` `include`.

### 2.1 Files

| Path | Kind | Role |
|---|---|---|
| `scripts/db/lib/check-target.ts` | new | `parseTargetArgs` (pure, with the `--database` rule), `throwawayVerdict` (pure, §2.2 step 2), `connectAsSuperuser` (`pg`, password read from the file), `assertTarget`, `EXIT` constants, `resolvePrismaCli()`, `prismaManagedSchemas()`. |
| `scripts/db/lib/history.ts` | new | `readHistory(conn)`, `classifyHistory(rows, files, binding)` (pure). |
| `scripts/db/lib/catalogue.ts` | new | The fingerprint SQL, role normalisation, snapshot write and read, `compareEqual`, `compareEnumsAppendOnly`. |
| `scripts/db/lib/migration-sql.ts` | new | `splitSqlStatements` (port of inflect's splitter: quotes, dollar quotes, comments) and `classifyStatement`. Shared by the enum guard and the transaction guard. |
| `scripts/db/lib/git-diff.ts` | new | `classifyMigrationChanges(entries, baseNames)` (pure) and a thin `git diff --name-status --no-renames -z` wrapper. |
| `scripts/db/lib/base-ref.ts` | new | `resolveBase({ event, headParents, before })` (pure) plus a git wrapper. |
| `scripts/db/lib/check-role.ts` | new | `withCheckRole(superuser, database, fn)`. Creates the check role with 0c's `scramVerifier` (`scripts/db/lib/scram.ts` **[0c]**), hands `fn` a connection and, for the diff only, a URL, and drops the role in `finally` (§2.2). |
| `scripts/db/prisma-diff.config.ts` | new | Prisma config used only by the diff (§2.3c). Not a candidate for automatic discovery, because it is not named `prisma.config.*`. |
| `scripts/db/mark-throwaway-cluster.ts` | new | Creates the NOLOGIN marker role `granivan_throwaway_cluster`, only on a cluster that holds no database but `postgres`, `template0` and `template1` (§2.2 step 2). Run by the CI job before the bootstrap. |
| `scripts/db/check-migration-history.ts` | new (ports `check-failed-migration.mjs` and `check-applied-migration-drift.mjs`; the plan's task 2 names two scripts, merged here, recorded as an adapt in the PR, §7) | One target. Exit 0/1/2. |
| `scripts/db/check-fresh-db-schema-drift.ts` | new (port) | One target plus a superuser file. Runs Prisma's diff and the enum-order comparison. Used on the fresh and the upgraded database alike. |
| `scripts/db/check-migrations-unedited.ts` | new | `--base <sha> --head <sha>`; no database. |
| `scripts/db/check-prisma-client-fresh.ts` | new (port) | Schema names against generated-client names; no database. |
| `scripts/db/catalogue-snapshot.ts` | new | Writes a fingerprint file for one target. |
| `scripts/db/check-catalogues.ts` | new | `--equal <a> <b>`, or `--enums-append-only <base> <head>`. |
| `scripts/db/resolve-base.ts` | new | Prints `base=<sha>`, or exits 2 with `MIGRATION_BASE_MISSING`. |
| `scripts/db/migration-safety.ts` | new | The orchestrator the CI job runs (§2.5). Exports the pure `planRuns` and `runPlan(plan, runner)`, whose step runner is injected (T-U9). |
| `tests/helpers/prisma-schema-models.ts` | **[0c]** ported by 0c; extended | Adds block attributes with field lists (`@@index`, `@@unique`, `@@id`, including `map:`, `sort:` and `type:` arguments), field-level `@id` and `@unique`, relations with `fields` and `references`, `@map` to the database column, `@@schema`, the `/// @scope` tag, and enum blocks with member `@map`. |
| `tests/helpers/prisma-enum-order.ts` | new (port) | Replays enum DDL from migrations, `DO` blocks included. Uses `scripts/db/lib/migration-sql.ts`. |
| `tests/helpers/find-many-calls.ts` | new | The AST scan with the TypeScript compiler API. |
| `tests/helpers/exemptions.ts` | new | `exemptionProblems(...)`: the reason rule and the stale rule, shared by four guards. |
| `tests/tamper/migration-safety/lib/migrated-scratch.ts` | new **[0c]** | `withMigratedScratch(t, binding, fn, migrationsDir?)`: `t.scratchDatabase(binding, …, { empty: true })`, then the real migrate CLI with `t.dbCli()` (and the live flag for live). It hands `fn` the database name and `t.dbCli().args`: file paths, never a password value. No edit to `tests/helpers/db/tamper.ts` (row 21). |
| `tests/db/role-grants.test.ts` | edit **[0c]**, only if row 29 is agreed so | Admits the check role's exact shape (§2.2), with the reason in the test. |
| `tests/guards/enum-members-are-append-only.test.ts` | new | Item 2. |
| `tests/guards/migration-files-run-in-one-transaction.test.ts` | new | Item 1, the static half of "a failed migration" (§2.7b). |
| `tests/guards/account-tables-lead-with-account-id-index.test.ts` | new | Item 3a. |
| `tests/guards/foreign-keys-are-indexed.test.ts` | new | Item 3b. |
| `tests/guards/find-many-is-bounded.test.ts` | new | Item 3c. |
| `tests/guards/migration-safety-runs-for-every-binding.test.ts` | new (ports `schema-drift-gate-runs-in-ci`) | The job's shape plus the orchestrator's plan. |
| `tests/guards/required-checks.test.ts` | edit **[0a2]** | Adds `migration-safety`. |
| `tests/migration-safety/*.test.ts` | new | Unit tests of the pure logic, and git tests on temporary repositories. |
| `tests/tamper/migration-safety/*.test.ts` | new **[0c]** | Planted DB failures on clones. |
| `tests/fixtures/migration-safety/**` | new | Planted schemas, migrations, snapshots and workflow YAML. |
| `.github/workflows/ci.yml` | edit | Adds the `migration-safety` job, the header line, and the aggregate's `needs` (§6). |
| `docs/runbooks/failed-migration-recovery.md` | new (port) | Both bindings, live only under the flag, and the codes table (§2.6). |
| `packages/db/CLAUDE.md` | edit **[0c]/[0a2]** | The migration rules this step adds: append-only enums, one transaction per file, indexes, `take`. §13.5: "a new rule goes into the CLAUDE.md of the directory it binds". Add a root index line if 0a2's index lists guards. |
| `docs/implementation-notes/<date>-migration-safety.md` | new | The note, with measured job time. |
| `docs/facts/<YYYY-MM-DD>-<slug>.md`, one file per fact | new | One measured fact per file, in the format `scripts/roadmap/build-facts.mjs` reads: a `# CI-<n>` heading and the lines `- Statement:`, `- Confidence:`, `- Source:`, `- Measured:`, `- Binds:`, with no `\|` (`parseDated`; example `docs/facts/2026-12-09-ci-wall-time-first-reading.md`). Ids from `node scripts/roadmap/build-facts.mjs --next CI` at build time (`CI-4` at 306a098). Candidates, each measured on 18.7 from the CI run that T-D6 and T-D7 belong to: `migrate diff` ignores enum order; it ignores a dropped CHECK; it ignores triggers, functions and grants; a missing SQL default shows as `DROP DEFAULT`; the job's measured duration. |
| `docs/roadmap/01-facts.md` | regenerated | `node scripts/roadmap/build-facts.mjs` in the same PR, or `roadmap:check` fails. |

### 2.2 Common target contract (all DB checks)

Flags:

```text
--binding paper|live                 required
--host <h> --port <p>                required
--database <name>                    optional; defaults to TRADING_DATABASES' name for the binding.
                                     Any other value must match 0c's test-name rule for this
                                     binding: ^granivan_test_[tc]_[0-9a-f]{12}_<binding>(_w[0-9]{1,2})?$
                                     (0c-spec.md:277, :575).
--superuser <name>                   required
--superuser-password-file <path>     required; the cluster superuser's file
```

No DB check reads a migrator file (row 30). The migrator credential stays with `migrate.ts`.

Every DB check runs these steps before its own query, in this order:

0. **Arguments** (pure, before any connection). A `--database` that is neither the
   `TRADING_DATABASES` name for `--binding` nor a test name ending in `_<binding>` gives exit 2,
   `MIGRATION_CHECK_TARGET_INVALID database=<x> binding=<b>`. This is what refuses
   `--binding live` against a `…_paper` database.
1. Read the superuser file and connect to the target database as the superuser. If that fails,
   print `MIGRATION_CHECK_UNAVAILABLE` and exit 2.
2. **Throwaway gate** (`throwawayVerdict`, pure over what step 1 read). The check runs only on a
   database that cannot be a production one. It passes when either:
   - the database name is a test name and its COMMENT parses as 0c's harness run marker
     (`parseRunMarker`, `0c-spec.md:1082`); or
   - the database is `granivan_<binding>` and the cluster holds the NOLOGIN role
     `granivan_throwaway_cluster`. Only `mark-throwaway-cluster.ts` creates that role, and it
     refuses (`MIGRATION_CLUSTER_NOT_EMPTY`, exit 2, nothing created) unless the cluster holds no
     database but `postgres`, `template0` and `template1`. A production cluster always holds
     `granivan_paper` and `granivan_live` after its bootstrap, so it can never be marked.

   Otherwise exit 2, `MIGRATION_CHECK_NOT_THROWAWAY`, before any role is created. The host is
   not part of the rule: on Docker Desktop (OD-32) a production cluster can be published on
   loopback too.
3. **The check role** (`withCheckRole`, TD5), created over the superuser connection:

   ```sql
   CREATE ROLE <r> LOGIN PASSWORD '<SCRAM verifier>' VALID UNTIL '<server now + 10 min>'
     CONNECTION LIMIT 2 NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT;
   GRANT CONNECT ON DATABASE <db> TO <r>;
   GRANT pg_read_all_data TO <r>;
   ```

   - `<r>` is `granivan_check_` plus 12 hex characters from `randomBytes(6)`. That name fits no
     `<base>_<binding>` pattern, so the catalogue normaliser never mistakes it for an
     application role.
   - The password is 0c's `generatePassword()` (32 random bytes, base64url), kept in memory,
     written to no file and never printed. The statement carries only the SCRAM verifier from
     0c's `scramVerifier` (`0c-spec.md:476-486`), so the plaintext never reaches the server.
     This matters: under the default `log_min_error_statement = error`, a `CREATE ROLE` that
     fails is written to the server log with its full text (probe C2, F35), whatever
     `log_statement` says. A logged verifier is not the password.
   - `VALID UNTIL` is read from the server (`SELECT now() + interval '10 minutes'`), not from the
     runner's clock.
   - The check then connects as `<r>` and does all its reads as `<r>`. `finally` runs
     `REVOKE CONNECT` and `DROP ROLE` under the superuser. Either failing gives exit 2,
     `MIGRATION_CHECK_ROLE_LEFT <r>`, never silent. A role left by a crashed run also shows in
     the next catalogue snapshot (§2.3e).
   - **What the role can reach.** It can read every table of the one database it was granted,
     through `pg_read_all_data`, `account.broker_account_number` included. G37 reserves that
     column to `validator` and `executor`. The gate of step 2 limits this to throwaway clusters,
     where no real number exists: Phase 0 writes no LIVE account row (OD-89), and the paper seed
     holds fake numbers (`TESTPAPER01` …, `0c-spec.md:978`). After 0c's bootstrap, PUBLIC holds no
     CONNECT on `postgres` or `template1` (`0c-spec.md:403-415`, `:1485`), so the role reaches
     only its one database **[0c]**. On a cluster 0c did not bootstrap, PUBLIC's default CONNECT
     on those two still applies (probe C1, F36).
   - **§3.4.** The role table says "A step that needs a role this table lacks adds the row"
     (`02-architecture.md:195-199`). 0c2 adds a row in its PR, subject to OQ-5: `check`
     (ephemeral, one per check run, throwaway clusters only): may write nothing; reads the
     catalogue and, through `pg_read_all_data`, every table of one database.
   - **Under `test-ts`** the role exists while other Jest workers run 0c's
     `role-grants.test.ts`, which refuses any unexpected role with CONNECT on a `granivan_*`
     database (row 29). The agreed fix (OQ-3) is a shape exception there, not a name prefix: a
     role named `^granivan_check_[0-9a-f]{12}$` that is LOGIN with none of SUPERUSER, CREATEDB,
     CREATEROLE, REPLICATION or BYPASSRLS, `rolconnlimit = 2`, `rolvaliduntil` at most ten
     minutes after the server's `now()`, member of `pg_read_all_data` and of nothing else, owner
     of nothing, and holding CONNECT on exactly one database, which is a test name. Any other
     shape stays a failure. T-D3 and T-D7 also assert that no `granivan_check_%` role is left.
4. Read `SELECT binding FROM database_binding` **[0c table]** as `<r>`. If the result is not
   exactly one row equal to the binding in 0c's stored form (`PAPER` or `LIVE`), or the table
   does not exist (SQLSTATE 42P01), print `MIGRATION_CHECK_WRONG_BINDING expected=<B>
   actual=<rows or sqlstate>` and exit 2.
5. Print one line: `target database=<current_database()> binding=<row> server=<server_version_num>
   schemas=<list> migrations_on_disk=<n>`.

There is no "wrong database" code. A connection either fails (step 1) or lands in exactly the
database named, so a `current_database()` comparison could never fail. The name is judged in
step 0 instead, against `TRADING_DATABASES` and the test-name rule.

Exit codes follow inflect's three-way rule (`scripts/check-applied-migration-drift.mjs`):

| Exit | Meaning |
|---|---|
| 0 | clean |
| 1 | finding |
| 2 | cannot check |

The orchestrator treats 1 and 2 alike, as failures. "Unavailable" is never a pass (TD6).

### 2.3 The checks

#### (a) The migrate step itself

A failing migration file is the commonest failed migration. 0c's runner rolls it back, stops
with `MIGRATION_FAILED` (exit 2 by 0c's CLI) and writes no row. The orchestrator runs every
migrate step through the real CLI and turns any non-zero exit into a red row
`migrate <cluster> <binding>`. It skips that binding's later checks and reports them as
`not run`. The run still ends red.

#### (b) `check-migration-history.ts`

This one script ports both `check-failed-migration.mjs` and `check-applied-migration-drift.mjs`.
granivan has no "failed row" state: a file that fails leaves no row (row 25). What can be wrong
in the history instead is a row nobody can explain, a file with no row, or a row someone wrote
by hand to "resolve" a failure. Query:

```sql
SELECT name, sha256, applied_by FROM granivan_migration ORDER BY name COLLATE "C";
```

`classifyHistory(rows, files, binding)` returns findings. Every finding is exit 1, except where
the table says exit 2:

| Code | Meaning |
|---|---|
| `MIGRATION_HISTORY_EMPTY` | no rows. Exit 2: an empty history is never a pass. |
| `MIGRATION_APPLIED_MISSING <name>` | a row has no file on disk. This covers a hand-inserted "failed" row. |
| `MIGRATION_APPLIED_EDITED <name>` | the row's `sha256` differs from the SHA-256 of the file's bytes (0c: hash over file bytes) |
| `MIGRATION_PENDING <name>` | a file has no row. After a migrate that reported success, this means an interrupted or half-applied run. |
| `MIGRATION_APPLIED_BY_UNEXPECTED <name> <role>` | `applied_by` is not `migrator_<binding>` (0c's column default is `current_user`). A superuser or another role wrote this row, so it is a repaired failure or a forgery. |
| `MIGRATION_HISTORY_UNORDERED` | the applied names are not a prefix of the file names in byte order |

- **Runtime overlap with 0c's runner.** The runner refuses `MIGRATION_MISSING` and
  `MIGRATION_EDITED` before it applies anything. This check reports the same states after the
  fact, on a database the runner did not just touch, and adds the last three codes. The
  findings use the `APPLIED_` prefix so they never collide with the runner's codes.
- **The runbook pointer.** Every finding line names `docs/runbooks/failed-migration-recovery.md`.
- **Order of runs.** The orchestrator runs this check only after the head migrate. After the
  base migrate, pending files are expected.
- **Which files.** The files are read from `prisma/migrations` at the repo root, resolved from
  the script's location. `--migrations-dir <dir>` overrides it for planted tests only (T-D1).
  The orchestrator never passes it, and T-U9 asserts that no planned step carries it. The
  target line prints the directory used.

#### (c) `check-fresh-db-schema-drift.ts`

Flags: the §2.2 flags plus `[--schema <dir>]`. The default schema dir is `prisma/schema` at the
repo root, resolved from the script's location; only tests override it.

**Step 1: the diff, as the check role (§2.2 step 3, TD5).**

- Probe P5 (F29): a role with CONNECT only gets an incomplete introspection. It reports missing
  unique indexes, an index and the FK, so it would see drift that does not exist. With
  `pg_read_all_data` granted, the output is identical to the superuser's. An incomplete
  introspection also *hides* a database-only object. T-D3's SQL-only-index plant is the test
  that the role sees enough.
- The Prisma CLI is spawned with `--config <abs>/scripts/db/prisma-diff.config.ts`:

  ```ts
  // scripts/db/prisma-diff.config.ts
  // Prisma resolves these paths from this file's directory, not from the cwd (P9, F34).
  export default {
    schema: process.env.GRANIVAN_DIFF_SCHEMA_DIR ?? '../../prisma/schema',
    migrations: { path: '../../prisma/migrations' },
    datasource: { url: process.env.GRANIVAN_DIFF_URL },
  };
  ```

  `@prisma/config` 7.10.1 resolves `schema` and `migrations.path` with
  `path.resolve(path.dirname(<config file>), value)` (`dist/index.js`,
  `transformPathsInConfigToAbsolute`). With `'prisma/schema'` the config fails to load
  ("Could not load schema from `<root>/scripts/db/prisma/schema`", exit 1), so every run would
  be `MIGRATION_CHECK_UNAVAILABLE`. `../../prisma/schema` loads (P9). The defaults are relative
  to the file rather than built from `import.meta.dirname`, because the file is loaded by
  Prisma's own config loader, and whether that loader sets `import.meta.dirname` was not probed.
- The arguments are `migrate diff --config <abs config> --from-config-datasource --to-schema
  <abs schema dir> --script --exit-code`. The script resolves `--schema` (or the default) to an
  absolute path and passes the same value as `GRANIVAN_DIFF_SCHEMA_DIR`, so the config and the
  argument always name one directory.
- **The child's environment is explicit.** It gets `PATH`, `HOME`, `GRANIVAN_DIFF_URL`,
  `GRANIVAN_DIFF_SCHEMA_DIR`, 0c's `PRISMA_SCHEMA_ENGINE_BINARY` and `CHECKPOINT_DISABLE=1`, and
  nothing else. `GRANIVAN_DIFF_URL` exists only there.
- The engine argv carries the check role's URL with its password (P4, F28). That password
  belongs to a role that can only read, reaches one throwaway database (§2.2 steps 2-3), expires
  in ten minutes and is dropped when the check ends. It is never an OD-91 role password. OQ-5
  asks the owner to confirm this.
- **The real config is tested.** T-D7 spawns this script, with this config file and the real
  Prisma CLI, against a migrations-only database on the `test-ts` service. A path regression
  therefore turns a test red, not only the job.

Read Prisma's exit code:

| Prisma exit | Result |
|---|---|
| 0 | clean |
| 2 | `MIGRATION_SCHEMA_DRIFT`; the script is printed, statements only, no data |
| any other | exit 2 (`MIGRATION_CHECK_UNAVAILABLE`), with Prisma's stderr after the URL is redacted |

Probes P1/P2 (F25, F26) show exit 2 on drift and exit 0 with "This is an empty migration" when
there is none.

**Step 2: enum order against the schema.** Probe A8 (F14) shows `migrate diff` ignores a
reordered enum. The check reads `pg_enum` joined to `pg_type` and `pg_namespace`, limited to
`prismaManagedSchemas()` and ordered by `enumsortorder`. It also parses the schema's `enum`
blocks, applying `@@map` and member `@map`. Any difference in members or order is
`MIGRATION_ENUM_ORDER_DRIFT <type>`, and so is an enum present on one side only.

**Step 3: denominators.** The check prints tables in scope, models in the schema and enums. No
table in scope gives `MIGRATION_SCOPE_EMPTY`, exit 2.

**Scope.**

- `migrate diff` ignores objects outside the Prisma-managed schemas (probes A5 and A6, F14). 0f's
  `pgboss` schema does not trip it.
- `migrate diff` also ignores CHECK constraints, triggers, functions and grants (probes A4 and A10,
  F14). The catalogue comparison in (e) covers those.

**Rejected route: build the expected schema from Prisma's DDL and compare catalogues.** This
route uses no URL. `migrate diff --from-empty --to-schema` prints the schema's DDL with a
datasource URL that is never contacted (P7: `postgresql://unused@127.0.0.1:1/unused`, exit 0).
The plan would be to apply that DDL to a scratch database and compare its catalogue with the
migrated one. Probe P8 (F32) compared the two over tables, columns, PK/unique/FK constraints,
indexes and enums. It found differences that Prisma's own diff treats as equal:

- `timestamptz` in the migrations against `timestamptz(6)` from Prisma;
- `UNIQUE` constraints in the migrations against `CREATE UNIQUE INDEX` from Prisma.

Matching Prisma here means re-implementing its equivalence rules, and a missed rule is either a
false red or a false green. Kept only as the fallback if OQ-5 is answered "no URL at all".

#### (d) `check-migrations-unedited.ts --base <sha> --head <sha>`

The source is `git diff --name-status --no-renames -z <base> <head> -- prisma/migrations`, plus
`git ls-tree --name-only <base> prisma/migrations/` for the base directory names. It fails on
each of these:

| Change | Code |
|---|---|
| any `M`, `D` or `T` of a path that exists at base | `MIGRATION_MERGED_EDITED <path>` |
| an `A` of a file inside a directory that exists at base | `MIGRATION_MERGED_EDITED <path>` |
| any change to `prisma/migrations/migration_lock.toml` **[0c]** | `MIGRATION_LOCK_CHANGED` |
| a new directory whose name does not sort after every base directory name (byte order) | `MIGRATION_OUT_OF_ORDER <new> <= <last base>` (0c's code, same meaning) |
| a new directory whose name does not match `^\d{14}_[a-z0-9_]+$`, or that holds anything but `migration.sql` | `MIGRATION_NAME_INVALID` (0c's code) |

- A rename shows as `D` plus `A`, so it fails.
- If the base tree has no `prisma/migrations`, the check exits 2 with
  `MIGRATION_BASE_HAS_NO_MIGRATIONS`. After 0c merges, every legitimate base has migrations.
- If the base object is missing, the check exits 2 with `MIGRATION_BASE_MISSING`.
- **Defence in depth.** The upgraded build applies the head's files over a history written from
  the base's files, so an edited merged file also makes 0c's runner refuse `MIGRATION_EDITED`.
  An out-of-order new file makes it refuse `MIGRATION_OUT_OF_ORDER`. The static check names the
  path; the runtime refusal proves it on both bindings.

#### (e) Catalogue fingerprint (`catalogue-snapshot.ts`, `check-catalogues.ts`)

The query emits one line per object over **every non-system schema** (`pg_namespace` minus
`pg_catalog`, `information_schema`, `pg_toast%` and `pg_temp%`). It covers `pgboss` too, because
paper and live must match there as well. It adds one `db|acl` line for the database's own ACL.
The draft SQL is `prep2/scripts-0c2/fingerprint.sql`.

| Kind | What the line holds |
|---|---|
| schema | owner, ACL |
| relation | kind, persistence, RLS flags, owner, ACL, `reloptions` |
| column | ordinal among live columns, type, collation (`attcollation`), not-null, default, identity, generated, ACL |
| constraint | name, type, `pg_get_constraintdef` |
| index | `pg_get_indexdef` |
| trigger | name, enabled state, `pg_get_triggerdef` |
| rule | every `pg_rewrite` row that is not a view's `_RETURN` rule: name, `pg_get_ruledef` |
| event trigger | `pg_event_trigger`: name, event, enabled state, function, tags. The catalogue is per database, not shared (F41), so each snapshot reads its own database's event triggers. |
| function | every `prokind` (`f`, `p`, `a`, `w`): kind, identity arguments, owner, ACL, and `md5(pg_get_functiondef)` for `f` and `p` (`pg_get_functiondef` refuses aggregates; for `a` the `pg_aggregate` row's fields instead). The definition includes `SECURITY DEFINER` and `SET search_path`. |
| enum | labels by `enumsortorder` |
| domain or composite type | owner, ACL |
| policy | the policy's fields |
| sequence | parameters |
| default ACL | the entry |
| extension | the entry |
| database | ACL from `pg_database.datacl` |

- **Probe B (F16)** ran the draft on 16.15. It caught a dropped CHECK, a disabled trigger, a new
  grant and an enum order change. `migrate diff` misses each of these. The draft SQL
  (`prep2/scripts-0c2/fingerprint.sql`) reads `prokind IN ('f','p')` only and has no rule, event
  trigger, collation or `reloptions` line. The rows added above are **not probed**; T-D5 gets one
  planted case for each (a non-view rule, an event trigger, a column collation, a table storage
  parameter, an aggregate).
- **Who takes the snapshot.** `catalogue-snapshot` reads as its own check role (§2.2), which
  holds CONNECT while it reads. The snapshot drops exactly one ACL entry: its own role's CONNECT
  on the database, matched by the exact name it created. Any other `granivan_check_*` grantee or
  role is a finding, `MIGRATION_CHECK_ROLE_LEFT <role>`, exit 2. So a REVOKE or DROP that failed
  in an earlier check shows in the next snapshot.
- **ACLs in the TS version** are read through `aclexplode()` (F19), not as `aclitem` text. Each
  entry becomes `(grantor, grantee, privilege, grantable)` with role names resolved. This avoids
  parsing a text format that changes between majors (PG 17 added `m`, MAINTAIN).
- **Role normalisation.** A role named `<x>_<binding>` with this database's binding becomes
  `<x>_<BINDING>`. Examples: the owner `migrator_paper`, and CONNECT for `desk_paper`. A role
  whose suffix is the **other** binding is a finding, `MIGRATION_CROSS_BINDING_ROLE <role> on
  <object>`, and is never normalised. Bare group roles (`desk`, `worker`, …, plan line 279) stay
  as they are.
- **The header line** holds the database, the binding, `server_version_num` and the schema list.
- **`--equal a b`** compares the object lines and, from the header, only `server_version_num`
  and the schema list. The database name and the binding are left out, because fresh paper
  against fresh live, and two clones, always differ there. A different `server_version_num`
  gives exit 2 (`MIGRATION_CATALOGUE_VERSIONS_DIFFER`); a different schema list or any differing
  object line gives `MIGRATION_CATALOGUE_MISMATCH` and prints the differing lines.
- **`--enums-append-only base head`** is limited to `prismaManagedSchemas()`. For each enum in
  base, the head list must start with the base list. A type removed is a failure. The code is
  `MIGRATION_ENUM_NOT_APPEND_ONLY <type> base=[…] head=[…]`.
- **Comparisons the orchestrator makes:**
  - for each binding, upgraded against fresh, equal. This catches what a half-applied file left
    behind, and anything a base-then-head run creates that a fresh run does not;
  - for each binding, the base snapshot against upgraded, enums append-only;
  - fresh paper against fresh live, equal after normalisation. Both run the same migration
    directory (0c spec §2.0, one `prisma/migrations`), and a promoted manifest names one schema
    version (`02-architecture.md:562`).
- **No data is read.** `database_binding` rows and `granivan_migration` rows differ between
  databases by design.
- **Not `pg_dump`.** `pg_dump` refuses a server newer than its own major (F19), and the runner's
  client version is not pinned. The queries run inside the server, so the client version does
  not matter.

#### (f) `check-prisma-client-fresh.ts`

- **What it compares.** The plan offers "regenerate into a temporary directory and compare, or
  assert that generation is deterministic" (`phase-0-plan.md:346`), and the 22:31 0c spec makes
  no choice. 0c2 does both:
  1. Copy `prisma/schema` into two temp directories, each as `<tmp>/prisma/schema`, so the
     generator's relative `output` (`../../packages/db/src/generated/prisma`, `0c-spec.md:297`)
     lands inside the temp directory. Run `prisma generate --no-hints` in each, with a minimal
     config there and 0c's engine and `CHECKPOINT_DISABLE` / `PRISMA_HIDE_UPDATE_MESSAGE`.
  2. If the two outputs differ, exit 2, `PRISMA_CLIENT_NONDETERMINISTIC`: a byte comparison
     cannot be trusted.
  3. Compare one output byte for byte with `packages/db/src/generated/prisma` **[0c]**. Any
     missing, extra or differing file gives exit 1, `PRISMA_CLIENT_STALE <file>`.
- **Probe P10 (F37).** On Prisma 7.10.1 with 0c's generator block, two generate runs in two
  different absolute directories gave byte-identical trees, and a rerun gave the same bytes.
  Changing `alias String` to `String?`, with every name unchanged, changed
  `internal/class.ts` and `models/Account.ts`. A name-level comparison would have missed it.
- **No CI skip.** inflect exits early under `CI` (`check-prisma-client-fresh.mjs:252`) and has
  `SKIP_PRISMA_FRESHNESS` (line 253). Both are dropped.
- **Codes.** A missing client gives exit 2, `PRISMA_CLIENT_MISSING`.
- **What it proves in CI.** The setup action's `prisma generate` ran, and its output is what the
  schema generates.
- **Technical default TD11.** Regenerate and compare bytes, with a determinism check first. If
  0c as merged chose another path, follow 0c.

### 2.4 Base selection (`resolve-base.ts`)

The checkout at `ci.yml:42` fetches `GITHUB_SHA` at depth 1 (F2), which has no parent. The
job's own checkout step fetches more:

| Event | Fetch | Base | Refuse (exit 2, `MIGRATION_BASE_MISSING`) when |
|---|---|---|---|
| `pull_request` | `--depth=2 origin "$GITHUB_SHA"` | `HEAD^1`. `GITHUB_SHA` is "the last merge commit of the pull request merge branch" (F18), so `HEAD^1..HEAD` is exactly the PR's change against the base tip it was merged with. | HEAD does not have exactly 2 parents, or `HEAD^1` is missing |
| `push` (main) | `--depth=1 origin "$GITHUB_SHA" "$BEFORE"` | `BEFORE`, from `github.event.before`: "the SHA of the most recent commit on ref before the push" (F18). It is passed through `env:`, never inlined. | the value is empty, all zeros or not 40 hex characters, or the object cannot be fetched |
| `workflow_dispatch` on `refs/heads/main` | `--depth=2 origin "$GITHUB_SHA"` | `HEAD^1`, the commit before main's tip | HEAD has no parent |
| `workflow_dispatch` on any other ref | — | — | always, with `MIGRATION_DISPATCH_NOT_MAIN` (exit 2). On a feature branch `HEAD^1` is not `main`, and the prompt says "compare against main". A merge base would need the branch's whole history since it left `main`, which a shallow fetch does not give. A branch is checked by its pull request. |
| anything else | — | — | always |

- **Step order in the job** (§6). The checkout step only fetches. `resolve-base.ts` runs in its
  own step **after** `./.github/actions/setup`, which installs Node 26.14.0 from `.nvmrc`
  (`.github/actions/setup/action.yml:15-33`, F40). Every other `ci.yml` job runs checkout, then
  setup, before any `node` call (`ci.yml:31-46`). The runner image's own Node is never relied on.

- The job log prints the resolved base and the event. On a pull request it also prints
  `github.event.pull_request.base.sha` for the reader. That value is not used: it can be older
  than the merge commit's first parent.
- **Squash merges.** On a PR, the merge commit holds the PR's net change. On `main`, the squashed
  commit is `before..after`. An edit to a merged migration shows as `M` in both; T-U2 covers both
  history shapes.
- **Force pushes.** A force push to the PR branch changes nothing, because the base is always the
  merge commit's first parent. Force pushes to `main` are blocked by the ruleset (plan line 12).

### 2.5 The orchestrator (`scripts/db/migration-safety.ts`)

Inputs:

- `--base <sha>`;
- `--upgraded-port <p> --upgraded-secrets <dir> --fresh-port <p> --fresh-secrets <dir>`;
- `--host <h> --superuser <name> --superuser-password-file <f>`. The two services share the CI
  throwaway superuser password.

The binding list is `TRADING_DATABASES` **[0c]**, never a flag.

```ts
export type Cluster = 'upgraded' | 'fresh';
export type Step =
  | { kind: 'unedited'; base: string }
  | { kind: 'migrate'; cluster: Cluster; tree: 'base' | 'head'; database: string; binding: Binding; liveFlag: boolean }
  | { kind: 'base-build'; database: string; binding: Binding; base: string }
  | { kind: 'snapshot'; cluster: Cluster; database: string; binding: Binding; label: string }
  | { kind: 'history' | 'fresh-drift'; cluster: Cluster; database: string; binding: Binding }
  | { kind: 'compare-equal' | 'compare-enums'; a: string; b: string }
  | { kind: 'client-fresh' };
export function planRuns(databases: readonly { name: string; binding: Binding }[], base: string): Step[];
export type StepRunner = (step: Step, argv: readonly string[], env: Readonly<Record<string, string>>) => Promise<StepResult>;
export function runPlan(plan: readonly Step[], ctx: RunContext, run: StepRunner): Promise<Report>;
```

- `planRuns` is pure. It refuses with `MIGRATION_CHECK_BINDING_MISSING` (exit 2) unless the list
  holds a `paper` and a `live` entry. Every DB step carries its database name from the list, and
  `runPlan` passes it as `--database` explicitly, so no script falls back to its own default.
- Every `migrate` step for live carries `liveFlag: true`, run through 0c's own `migrate.ts` with
  `--i-am-applying-a-promoted-manifest`. Every `migrate` step for paper carries `false`, because
  0c refuses the flag on paper.
- `runPlan` builds each step's argv and environment (the cluster's port, the cluster's secrets
  dir for `migrate.ts`, the superuser file for the checks) and calls the injected runner. `main()`
  passes a runner that spawns `node`; T-U9 passes a recording one.

Steps:

1. `check-migrations-unedited --base <base> --head HEAD` (once).
2. **Build the base tree.** `cp -al "$GITHUB_WORKSPACE" "$RUNNER_TEMP/base-tree"` (hard links).
   In the copy, remove `prisma/migrations`, then run
   `git archive <base> prisma/migrations | tar -x -C "$RUNNER_TEMP/base-tree"`. The head checkout
   is never modified (TD3).
3. For each binding, on the **upgraded** cluster:
   1. `node "$RUNNER_TEMP/base-tree/scripts/db/migrate.ts" --binding <b> …` (base files, head
      runner code: the copy is of the head workspace, §8.3 TD3).
   2. **Base-build assertion.** Read `granivan_migration` names (as a check role, §2.2) and
      compare with the directory names of `git ls-tree --name-only <base> prisma/migrations/`.
      They must be equal as sets and in count. When the head adds a migration, they must also
      differ from the head's names. Otherwise exit 1, `MIGRATION_BASE_BUILD_MISMATCH
      expected=<n base> applied=<n>`, and that binding's upgraded checks are `not run`. This is
      what proves the upgraded build started from the base (R14). The report prints both counts
      as the denominator.
   3. `catalogue-snapshot` gives `base-<b>`.
   4. `node scripts/db/migrate.ts --binding <b> …` (head files, head runner).
   5. Then these checks:
      - `check-migration-history`;
      - `check-fresh-db-schema-drift` (on the upgraded database too: an upgraded schema must
        also equal the Prisma schema);
      - `catalogue-snapshot` gives `upgraded-<b>`;
      - `check-catalogues --enums-append-only base-<b> upgraded-<b>`.
4. For each binding, on the **fresh** cluster:
   1. `node scripts/db/migrate.ts --binding <b> …` (head files).
   2. Then these checks:
      - `check-migration-history`;
      - `check-fresh-db-schema-drift`;
      - `catalogue-snapshot` gives `fresh-<b>`;
      - `check-catalogues --equal upgraded-<b> fresh-<b>`.
5. `check-catalogues --equal fresh-paper fresh-live`, and the same for every other pair in the
   list that shares a migration directory (today: one pair).
6. `check-prisma-client-fresh` (once).
7. Print a table. Rows are binding × check; cells are the verdict and the denominator
   (migrations at base and at head, history rows, tables, enums, fingerprint lines). Exit 1 if
   any step failed.

A step that fails does not stop the later independent steps, so one run reports every finding.
A failed migrate stops that binding's later steps on that cluster; they are reported as
`not run`, and the run exits 1.

Each spawned script gets an explicit environment with no inherited secrets. `migrate.ts` gets
`--secrets-dir <cluster secrets>` and reads `db-migrator-<binding>` there itself (OD-91 naming;
0c's bootstrap writes it). The check scripts get only the superuser's name and file (row 30).

The planted half of each check is in §3. What only the orchestrator does (order, live flag, both
clusters, both bindings, explicit `--database`, the secrets dir per cluster, carrying on after a
failed step) is tested by T-U9 through `runPlan` with a recording runner.

### 2.6 Codes (all NEW unless marked "0c")

None of these goes in §6.3.1. That table holds only the Validator's and the Executor's codes:
"codes of tools that are not on the order path … live in that tool's own document"
(`02-architecture.md:822-825`). These live in the runbook's codes table and in
`packages/db/CLAUDE.md`.

| Code | Exit | Raised by |
|---|---|---|
| `MIGRATION_CHECK_TARGET_INVALID` | 2 | every DB check (arguments, before any connection) |
| `MIGRATION_CHECK_UNAVAILABLE` | 2 | every DB check |
| `MIGRATION_CHECK_NOT_THROWAWAY` | 2 | every DB check, before the check role exists |
| `MIGRATION_CHECK_WRONG_BINDING` | 2 | every DB check |
| `MIGRATION_CHECK_ROLE_LEFT` | 2 | every DB check (its own role); `catalogue-snapshot` (any other) |
| `MIGRATION_CLUSTER_NOT_EMPTY` | 2 | `mark-throwaway-cluster` |
| `MIGRATION_CHECK_BINDING_MISSING` | 2 | orchestrator |
| `MIGRATION_BASE_BUILD_MISMATCH` | 1 | orchestrator (§2.5 step 3.2) |
| `MIGRATION_BASE_MISSING` | 2 | `resolve-base`, `check-migrations-unedited` |
| `MIGRATION_DISPATCH_NOT_MAIN` | 2 | `resolve-base` |
| `MIGRATION_BASE_HAS_NO_MIGRATIONS` | 2 | `check-migrations-unedited` |
| `MIGRATION_HISTORY_EMPTY` | 2 | `check-migration-history` |
| `MIGRATION_APPLIED_MISSING` | 1 | `check-migration-history` |
| `MIGRATION_APPLIED_EDITED` | 1 | `check-migration-history` |
| `MIGRATION_PENDING` | 1 | `check-migration-history` |
| `MIGRATION_APPLIED_BY_UNEXPECTED` | 1 | `check-migration-history` |
| `MIGRATION_HISTORY_UNORDERED` | 1 | `check-migration-history` |
| `MIGRATION_SCHEMA_DRIFT` | 1 | `check-fresh-db-schema-drift` |
| `MIGRATION_ENUM_ORDER_DRIFT` | 1 | `check-fresh-db-schema-drift` |
| `MIGRATION_SCOPE_EMPTY` | 2 | `check-fresh-db-schema-drift` |
| `MIGRATION_MERGED_EDITED` | 1 | `check-migrations-unedited` |
| `MIGRATION_LOCK_CHANGED` | 1 | `check-migrations-unedited` |
| `MIGRATION_OUT_OF_ORDER` (0c) | 1 | `check-migrations-unedited`; 0c's runner |
| `MIGRATION_NAME_INVALID` (0c) | 1 | `check-migrations-unedited`; 0c's `listMigrations` |
| `MIGRATION_CATALOGUE_MISMATCH` | 1 | `check-catalogues` |
| `MIGRATION_CATALOGUE_VERSIONS_DIFFER` | 2 | `check-catalogues` |
| `MIGRATION_CROSS_BINDING_ROLE` | 1 | `catalogue-snapshot` |
| `MIGRATION_ENUM_NOT_APPEND_ONLY` | 1 | `check-catalogues` |
| `PRISMA_CLIENT_MISSING` | 2 | `check-prisma-client-fresh` |
| `PRISMA_CLIENT_NONDETERMINISTIC` | 2 | `check-prisma-client-fresh` |
| `PRISMA_CLIENT_STALE` | 1 | `check-prisma-client-fresh` |

The static guards report through Jest failure messages. They use these message tags, which are
not process codes: `ENUM_INSERTED_OUT_OF_ORDER`, `ENUM_VALUE_RENAMED`, `ENUM_TYPE_DROPPED`,
`ENUM_TYPE_RENAMED`, `ENUM_DDL_UNREADABLE`, `MIGRATION_TRANSACTION_CONTROL`,
`MIGRATION_NOT_TRANSACTIONAL`, `ACCOUNT_TABLE_WITHOUT_ACCOUNT_INDEX`, `FOREIGN_KEY_NOT_INDEXED`,
`FIND_MANY_WITHOUT_TAKE`, `EXEMPTION_STALE`, `EXEMPTION_UNKNOWN`, `EXEMPTION_REASON_INVALID`.

### 2.7 Static migration guards

The population for both guards is every `prisma/migrations/*/migration.sql` that git lists
(`repoFiles` **[0a2]**). Statements are split by `splitSqlStatements`, which understands quotes,
dollar quotes and comments, and strips the PL/pgSQL preamble so `DO $$ … $$` bodies are read.

#### (a) `enum-members-are-append-only`

Replay per enum type in a Prisma-managed schema:

| Statement | Result |
|---|---|
| `CREATE TYPE t AS ENUM (…)` | opens the list |
| `ALTER TYPE t ADD VALUE [IF NOT EXISTS] 'x'` | appends. With `IF NOT EXISTS`, a no-op when `x` is present. |
| `ALTER TYPE t ADD VALUE … BEFORE\|AFTER 'y'` | **fail**, `ENUM_INSERTED_OUT_OF_ORDER` |
| `ALTER TYPE t RENAME VALUE` | **fail**, `ENUM_VALUE_RENAMED`. A rename removes one member and adds another; plan line 352 forbids it. |
| `DROP TYPE t`, or a second `CREATE TYPE t` | **fail**, `ENUM_TYPE_DROPPED` |
| `ALTER TYPE t RENAME TO u` | **fail**, `ENUM_TYPE_RENAMED` |
| enum-shaped DDL the splitter cannot read, such as `EXECUTE format(…)` building `ALTER TYPE` | **fail**, `ENUM_DDL_UNREADABLE` |

- **Comparison with the schema.** Each replayed list must equal the schema's enum (after `@map`),
  in order, and the two sets of types must match.
- **Scope.** A statement on a type qualified with a schema that Prisma does not manage (for
  example `pgboss.job_state`) is counted and reported as out of scope. An unqualified enum
  statement in a file that also runs `SET [LOCAL] search_path` fails as unreadable.
- **Inside one transaction.** 0c's runner wraps each file in a transaction. A value added by
  `ADD VALUE` cannot be used until commit (F19), so a file that adds a value and uses it fails at
  migrate time. The new value is used in a later file. The runbook says so.
- **Why it holds.** Postgres cannot remove or reorder enum values without dropping the type
  (F19), and `migrate diff` ignores order (probe A8, F14). This guard is the static layer. §2.3c
  step 2 and §2.3e (base is a prefix of head) are the runtime layers (TD7).
- **No signed-off list.** inflect keeps `SIGNED_OFF`; granivan has nothing to grandfather.
- **Denominator.** At 0c the real repo has 0 enum types (row 16). The guard prints the file count
  (must be > 0), statements read and types found. The planted fixtures carry the proof.

#### (b) `migration-files-run-in-one-transaction`

0c's runner gives each file one transaction (row 25). Probe P6 (F30) shows a file can defeat that
by committing on its own: the run fails, yet part of the file stays applied and no history row
records it. The guard refuses, at statement level, outside string, comment and dollar-quote
bodies:

| Statement | Tag |
|---|---|
| `BEGIN`, `START TRANSACTION`, `COMMIT`, `END`, `ROLLBACK`, `ABORT`, `SAVEPOINT`, `RELEASE`, `PREPARE TRANSACTION`, `COMMIT PREPARED`, `ROLLBACK PREPARED` | `MIGRATION_TRANSACTION_CONTROL` |
| `CREATE INDEX CONCURRENTLY`, `DROP INDEX CONCURRENTLY`, `REINDEX … CONCURRENTLY`, `VACUUM`, `CREATE DATABASE`, `DROP DATABASE`, `CREATE TABLESPACE`, `ALTER SYSTEM`, `CLUSTER` without a table, `DETACH PARTITION … CONCURRENTLY` | `MIGRATION_NOT_TRANSACTIONAL` |

- `COMMIT` inside a `CREATE PROCEDURE` body is a dollar-quote body and is not refused; calling
  such a procedure from a migration (`CALL`) is refused as `MIGRATION_TRANSACTION_CONTROL`
  because the call can commit.
- `DO` blocks are read after preamble stripping. A `COMMIT` inside `DO` is refused.
- 0c spec T1: "a later step that needs one adds a per-file marker with its own review". This
  guard has no marker today. The first step that needs one adds it, with an exemption entry
  carrying a reason (§2.8 rules).
- **Scope.** This turns "a failed migration in the history" into something CI can refuse before
  it reaches a database: a file that can half-apply is refused before merge. **This guard is the
  control.** In the CI job, a file that half-applies also makes its migrate step fail, which is
  red on its own, and the orchestrator then skips that binding's checks (§2.5). So
  `MIGRATION_PENDING` (§2.3b) and upgraded-against-fresh (§2.3e) are diagnostic layers: they
  name what a half-applied file left behind when the migrate step wrongly reported success, or
  on a database repaired by hand. T-D1 shows they see it.

### 2.8 Index guards

Both read `parseSchemaModels()` over the git-listed `prisma/schema/*.prisma`.

- **`account-tables-lead-with-account-id-index`.** The population is the union of:
  - every model with a field whose database column is `account_id` (by name or `@map`);
  - every model tagged `/// @scope account`, `account-or-binding` or `account-root` **[0c tags]**.

  A model passes when it has any of: `@@index`, `@@unique` or `@@id` whose first field maps to
  `account_id`; or `@id` or `@unique` on that field. A tagged model with no `account_id` column is
  left to 0c's guard `account-scoped-tables-carry-account-id` and is not double-reported.
- **`foreign-keys-are-indexed`.** For each relation with `fields: [...]` (the FK side), let G be
  the ordered list of database columns. It passes when some index, unique, PK, or field-level
  `@id`/`@unique` has columns that start with G, or start with `account_id` followed by G. This is
  the prompt's rule ("leading, or second after `account_id`"), extended to composite keys (TD8).
- **On the real repo at 0c:** `Account` passes through `@id` on `accountId`. `OwnerCommand` passes
  both guards through `owner_command_account_received (account_id, received_at)`. `DatabaseBinding`
  and `GranivanMigration` have no `account_id` and no relation.

**Why the schema is enough.** The fresh-drift check makes the schema's index list the database's.
An index missing from the database shows in `migrate diff` (probe A11, F14). An index present only
in SQL should show as `DROP INDEX`. That is **not probed** (medium confidence); T-D3 plants it.

**Exemptions.** Each guard exports one list, `Record<string, string>` (key to reason), and it
starts empty. Keys are `Model` for the account guard and `Model.relationField` for the FK guard.
`exemptionProblems(guard, list, offenders, known)` in `tests/helpers/exemptions.ts` fails on:

- a key that names nothing known (`EXEMPTION_UNKNOWN`);
- a key that is not a current offender (`EXEMPTION_STALE`: "an exemption that no longer matches
  anything fails");
- a reason under 25 characters, or one matching `^(todo|tbd|n/?a|none|temp|legacy)\b`
  (`EXEMPTION_REASON_INVALID`).

**Parser sanity.** The number of models parsed must equal the count of `^model\s` lines in the
schema files, and must be greater than 0. This is the denominator, printed.

### 2.9 Bounded `findMany` (`tests/guards/find-many-is-bounded.test.ts`)

**Population.** Every git-listed `.ts`, `.tsx`, `.mts`, `.cts`, `.js` and `.mjs` file under
`apps/`, `services/`, `packages/` and `scripts/`, except `*.test.*`, `__tests__/`, any `tests/`
directory, and `prisma/`. The generated client is gitignored **[0c]**, so `repoFiles` already
excludes it.

- **Wider than "repository".** 0c's no-direct-Prisma rule confines Prisma to repositories, so the
  wider population costs nothing and keeps working if that confinement slips.

**Scan.** `ts.createSourceFile(..., setParentNodes = true)`, syntax only. Probed with TypeScript
6.0.3, already pinned at `package.json:37` (F17). Every `CallExpression` whose callee is a
property access, or a string element access, named `findMany`:

| Argument | Verdict |
|---|---|
| none | `NO_ARGUMENT` |
| not an object literal | `NOT_AN_OBJECT_LITERAL` |
| an object literal with no own `take` property (a spread does not count) | `NO_TAKE` |
| `take: undefined` | `NO_TAKE` |
| `take: <any other expression>` | bounded; the value cannot be judged statically |

All three failing verdicts report as `FIND_MANY_WITHOUT_TAKE`.

**Exemption key.** `<path>::<nearest named enclosing declaration or <top>>::<delegate expression
text>`. There is no inline pragma, so stale detection is possible. The §2.8 rules apply.

**Denominator.** Files scanned (must be > 0) and `findMany` calls found are both printed. 0c has
one call (row 15).

**Not in scope.** Python and raw SQL have no `findMany`. Unbounded `SELECT` in Python or raw SQL
is a recorded gap (R12).

### 2.10 What is not built

- **A residue file of accepted drift** (inflect's `fresh-db-schema-drift.expected.sql`). No owner
  decision allows one, and it is an exemption list in another form (TD4).
- **inflect's Layer C** (curated list-query composites) **and D1** (N+1). The prompt asks for
  neither.
- **A seeded upgrade path** (TD18).
- **Any schema, grant or migration change.** Out of scope. The only edits in 0c's area are test
  and guard files: if row 27 requires it, one allowlist line in 0c's config guard; if row 30
  requires it, the check scripts' paths in 0c's privileged-connection guard; if row 29 is agreed
  so, the check role's shape in `tests/db/role-grants.test.ts`. `tests/helpers/db/tamper.ts` is
  not edited (row 21).

## 3. Tests

Every check and guard has at least one planted failure (G36). "Both" means the test runs on
the paper and the live template.

### 3.1 Unit tests, no database (`tests/migration-safety/`, run in `test-ts`)

| ID | File | Asserts | Planted failure |
|---|---|---|---|
| T-U1 | `base-ref.test.ts` | Each event gets its base, as in §2.4. | A zero `before`, an empty `before`, a malformed SHA, a one-parent PR head and an unknown event each give `MIGRATION_BASE_MISSING`; a dispatch on `refs/heads/feature` gives `MIGRATION_DISPATCH_NOT_MAIN`. |
| T-U2 | `migrations-unedited.test.ts` | Temporary git repos under `os.tmpdir()` in two history shapes, merge and squash. A clean new directory gives 0. A base with no migrations gives 2. An unknown base gives 2. | An edited `migration.sql` (`MIGRATION_MERGED_EDITED`); a deleted dir; a renamed dir; a file added to an existing dir; a lock change (`MIGRATION_LOCK_CHANGED`); a new dir sorting before the last base (`MIGRATION_OUT_OF_ORDER`); a bad name (`MIGRATION_NAME_INVALID`). |
| T-U3 | `catalogue-compare.test.ts` | Equal snapshots pass. Two snapshots that differ only in the header's database name and binding pass `--equal`. Owners `migrator_paper` and `migrator_live` normalise equal. `--equal` across different server versions gives 2 (`MIGRATION_CATALOGUE_VERSIONS_DIFFER`). The snapshot's own role's CONNECT entry is dropped. | A missing `con` line (`MIGRATION_CATALOGUE_MISMATCH`, naming it); a different schema list (`MIGRATION_CATALOGUE_MISMATCH`); `desk_live` in a paper snapshot (`MIGRATION_CROSS_BINDING_ROLE`); a second `granivan_check_*` grantee (`MIGRATION_CHECK_ROLE_LEFT`); a head enum `[A,C,B]`, `[B,A]` or missing against base `[A,B]` (`MIGRATION_ENUM_NOT_APPEND_ONLY`). |
| T-U4 | `history-classify.test.ts` | `classifyHistory` on planted rows and file lists: clean; and each code of §2.3b. An empty history is exit 2, never 0. | A row named `29991231235959_planted_failure` with no file (the prompt's "failed migration row"); a row with `applied_by = 'postgres'`. |
| T-U5 | `prisma-client-fresh.test.ts` | Runs the real `prisma generate` (0c's hash-checked engine, no network) on a fixture schema into a fixture client dir: comparing with itself gives 0. An absent client dir gives 2. | A model added in the schema only; a field type changed (`String` to `Int`); a field made optional (`String` to `String?`), every name unchanged. Each gives `PRISMA_CLIENT_STALE` naming a file. A comparison step whose two generate runs are made to differ (a fake generate that writes a timestamp) gives `PRISMA_CLIENT_NONDETERMINISTIC`. |
| T-U6 | `orchestrator-plan.test.ts` | `planRuns(TRADING_DATABASES)` **[0c]** holds every check for every binding in §2.5 order, the `base-build` step right after each base migrate. Every live `migrate` step has `liveFlag: true`; every paper step has `false`. Both clusters appear for both bindings. | A list without live, and one without paper (`MIGRATION_CHECK_BINDING_MISSING`). |
| T-U7 | `check-role.test.ts` | `withCheckRole` with a fake connection: the statements are issued in order; the `CREATE ROLE` text carries a string matching 0c's SCRAM verifier grammar and never the plaintext (the fake records every statement; the plaintext appears in none and in no log line); `VALID UNTIL` comes from the server's answer; `REVOKE` and `DROP ROLE` run when `fn` throws. | A fake whose `DROP ROLE` fails, and one whose `REVOKE` fails, each give `MIGRATION_CHECK_ROLE_LEFT`. |
| T-U8 | `migration-sql.test.ts` | `splitSqlStatements` and `classifyStatement` on quotes, `$tag$` bodies, nested comments, `E''` strings and `DO` blocks. | `COMMIT` hidden after a `--` comment on the line before it, and `;COMMIT` after a dollar-quoted body, are both found. |
| T-U9 | `orchestrator-run.test.ts` | `runPlan(planRuns(TRADING_DATABASES, base), ctx, recorder)` with a recording runner that answers 0: the executed sequence equals the plan, step for step; each step's argv names its own cluster's port; every `migrate` argv carries `--secrets-dir` of its own cluster and the live flag exactly when `liveFlag`; every check argv carries `--database` from `TRADING_DATABASES`, the superuser file, and no `--migrations-dir`, `--schema` or migrator file; no step's environment holds a variable the recorder did not expect. | The recorder answers 1 for the upgraded `fresh-drift` of paper: every later independent step still runs, the run exits 1, and the report names that step. It answers 2 for the fresh `migrate` of live: that binding's fresh checks are `not run`, everything else runs. It answers 1 for `base-build`: that binding's upgraded checks are `not run`. |
| T-U10 | `check-target.test.ts` | `parseTargetArgs` and `throwawayVerdict` (pure). `granivan_paper` with `--binding paper`, and a test name ending `_live` with `--binding live`, pass the argument rule. A test name with a parsable run marker, and `granivan_<b>` on a cluster holding `granivan_throwaway_cluster`, pass the gate. | `--binding live --database granivan_test_c_<hex>_paper`, `--database granivan_paper --binding live` and `--database postgres` give `MIGRATION_CHECK_TARGET_INVALID`. `granivan_paper` without the marker role, and a test name without a marker or with an unparsable one, give `MIGRATION_CHECK_NOT_THROWAWAY`. The marker script's planner refuses a cluster listing `granivan_paper` (`MIGRATION_CLUSTER_NOT_EMPTY`). |

### 3.2 Guards (`tests/guards/`, run in `test-ts`)

| ID | File | Asserts | Planted failure (in-memory fixtures under `tests/fixtures/migration-safety/`) |
|---|---|---|---|
| T-G1 | `enum-members-are-append-only.test.ts` | The real repo is green. The denominator is printed, and the file count is > 0. A `pgboss.`-qualified enum counts as out of scope. | A reorder in the schema; `ADD VALUE … BEFORE`; `… AFTER`; `RENAME VALUE`; `DROP TYPE` plus re-create; `RENAME TO`; an unreadable `EXECUTE format(...)`; an unqualified enum absent from the schema. Each is the prompt's "reordered enum" or "removed member". |
| T-G2 | `migration-files-run-in-one-transaction.test.ts` | The real repo is green. `COMMIT` inside a `CREATE FUNCTION … $$ … $$` body is allowed. | A file with `COMMIT;` (the P6 shape); `BEGIN;`; `CREATE INDEX CONCURRENTLY`; `VACUUM`; `COMMIT` inside a `DO` block; `CALL p()`. |
| T-G3 | `account-tables-lead-with-account-id-index.test.ts` | The real repo is green with an empty list. `@@index([accountId])`, `@@id([accountId, seq])`, field `@unique`, and a `@map("account_id")` field all pass. | A model whose only index is `@@index([createdAt, accountId])`; a model tagged `@scope account` with no index at all. |
| T-G4 | `foreign-keys-are-indexed.test.ts` | The real repo is green with an empty list. `[orderId, x]`, `[accountId, orderId]`, a composite FK with a matching prefix, and an FK with `@unique` all pass. | A relation `fields: [orderId]` with no index; an index `[x, orderId]`. |
| T-G5 | `find-many-is-bounded.test.ts` | The real repo is green. Files scanned > 0. Bounded fixtures (`take: 50`, `{...o, take: 10}`, `tx.m['findMany']({ take: 1 })`) pass. Test files are not scanned. | `findMany({ where })`; `findMany()`; `findMany(args)`; `findMany({ ...o })`; `take: undefined`. |
| T-G6 | `tests/helpers/exemptions.test.ts`, plus one case each in T-G3, T-G4 and T-G5 (the guards with an exemption list; the transaction guard and the enum guard have none, §2.7) | The rules for a valid exemption. | A stale key ("matches nothing"); an unknown key; a reason of `"legacy"`. This is the prompt's "a stale exemption". |
| T-G7 | `migration-safety-runs-for-every-binding.test.ts` | The `ci.yml` shape (list below) and `planRuns` (T-U6). | YAML fixtures: the job missing; `if:` on the job or a step; `continue-on-error`; `timeout-minutes: 15`; the orchestrator step before bootstrap; the marker step after a bootstrap; the resolve-base step before the setup step; a `node` call in the checkout step; a service image unequal to `deploy/postgres/Dockerfile`'s; the `pull_request` arm missing from the fetch; a `paths:` filter on the workflow. |
| T-G8 | `required-checks.test.ts` (edit) | `migration-safety` is in `REQUIRED_CHECKS`, the header and the aggregate's `needs`. | The existing planted-test pattern (`required-checks.test.ts:16-27`). |
| T-G9 | `tests/helpers/prisma-schema-models.test.ts` | Parser sanity on a fixture: multi-line block attributes, `map:`, `sort:`, `@@schema`, comments, field `@unique`, relations and `/// @scope`. On the real repo, models parsed equals the count of `^model ` lines. | `@@index([a(sort: Desc), b], map: "x")` must parse to columns `[a, b]`. |

The `ci.yml` shape that T-G7 checks:

- the job `migration-safety` exists, with `runs-on: ubuntu-24.04` and `timeout-minutes: 10`;
- no job-level `if:` or `continue-on-error`;
- two services whose image equals the one reference in `deploy/postgres/Dockerfile` **[0c]**;
- the step order: checkout (fetch only, no `node`), then `./.github/actions/setup`, then the
  resolve-base step, then the marker step for both clusters, then both bootstrap steps, then the
  orchestrator;
- the checkout step's fetch handles `pull_request`, `push` and `workflow_dispatch`, contains no
  `|| true`, and reads `github.event.before` only through `env:`;
- the orchestrator step runs `node scripts/db/migration-safety.ts --base` with the base step's
  output, and has no `if:` or `continue-on-error`;
- the workflow has no `paths:` or `paths-ignore:` filter, because a required check skipped by a
  path filter blocks the aggregate.

### 3.3 Planted DB failures (`tests/tamper/migration-safety/`, real Postgres 18.7 in `test-ts`) [0c]

Each test runs inside `withSuperuserForTamperTest(async (t) => …)` (0c's one export, row 21).

- **Drift tests** (T-D3, T-D6, T-D7) use `withMigratedScratch`: an empty scratch database
  (`t.scratchDatabase(b, fn, { empty: true })`) migrated by the real migrate CLI. It holds what
  the migrations make and nothing else. A template clone also holds 0c's seven authority fixture
  tables (row 28), which have no Prisma model, so every diff on a clone would report seven
  `DROP TABLE`.
- **History, target and catalogue tests** (T-D1, T-D2, T-D4, T-D5) use template clones
  (`t.scratchDatabase(b, fn)`). The fixtures are on both sides of every comparison there.
- Plants are made with `t.superuser` or `t.migrator(b, db)`. The real script is spawned with
  `t.dbCli().args` (host, port, superuser name and file) and the scratch database's name. No
  test passes a password value.
- Every test asserts both directions: the clean database exits 0, and the planted one exits with
  the stated code, naming exactly the planted object. Every test that creates a check role also
  asserts, afterwards, that `pg_roles` holds no `granivan_check_%` role it created.

| ID | File | Planted failure | Asserts |
|---|---|---|---|
| T-D1 | `failed-migration.test.ts` | Both bindings. (1) As superuser, `INSERT INTO granivan_migration (name, sha256) VALUES ('29991231235959_planted_failure', repeat('a', 64))`. (2) On a clone, run 0c's `applyMigrations` from a temp dir holding a copy of the repo's files plus a planted `29991231235959_half_applied/migration.sql` with the P6 shape (`CREATE TABLE …; COMMIT; …; SELECT 1/0;`). | (1) exit 1 with `MIGRATION_APPLIED_MISSING` and `MIGRATION_APPLIED_BY_UNEXPECTED`, both naming that row. (2) migrate exits non-zero with `MIGRATION_FAILED`; `check-migration-history --migrations-dir <that temp dir>` then gives `MIGRATION_PENDING 29991231235959_half_applied`; a fingerprint of the clone differs from a clean clone's by exactly the leftover table. The guard T-G2 rejects the same file. These show the diagnostic layers see a half-applied file; T-G2 is the control (§2.7b). |
| T-D2 | `applied-drift.test.ts` | Both bindings. Change one row's `sha256`; delete all rows. | First a pin: every row 0c's runner wrote equals the SHA-256 of the repo file's bytes (inflect's checksum pin, adapted). Then `MIGRATION_APPLIED_EDITED` naming only that migration (the prompt's "an applied migration whose file was edited"); an empty history gives exit 2, never 0. |
| T-D3 | `schema-drift.test.ts` | Both bindings, each on a migrated scratch. (a) A temporary copy of `prisma/schema` with an added model (the prompt's "a schema change with no migration"). (b) A migrated scratch built with one planted extra migration (`withMigratedScratch`'s `migrationsDir`) that creates an enum and a table using it, checked against a schema copy whose model and enum match it except for member order. (c) The same schema copy with the order matching (clean). (d) An extra SQL-only index created as the migrator. | (a) exit 1 with `MIGRATION_SCHEMA_DRIFT` (the statement shown). (b) Prisma's part reports "empty migration", and the script exits 1 with `MIGRATION_ENUM_ORDER_DRIFT`. (c) exit 0. (d) the index shows as `MIGRATION_SCHEMA_DRIFT` under the check role, which closes the unprobed half of §2.8 and proves the role sees enough. |
| T-D4 | `wrong-target.test.ts` | Both bindings. (a) On a clone, as superuser, the binding row is rewritten to the other binding (its append-only guard is two triggers made by `granivan_make_append_only`, `0c-spec.md:910-916` **[0c]**; the superuser runs `ALTER TABLE database_binding DISABLE TRIGGER USER` on the clone, then the change, then `ENABLE TRIGGER USER`). (b) On a clone, the row is deleted the same way. (c) Each DB script is run with `--binding live` against a `…_paper` clone. | (a) every DB script exits 2 with `MIGRATION_CHECK_WRONG_BINDING expected=PAPER actual=LIVE` (and the reverse on live). (b) the same code with `actual=0 rows`. (c) exit 2 with `MIGRATION_CHECK_TARGET_INVALID`, and no check role is created. If the binding comparison were deleted, (a) and (b) would exit 0 and fail. This is the prompt's stated risk. |
| T-D5 | `catalogue.test.ts` | Two clones of one template. Drop a CHECK in one; disable a trigger in one; `GRANT SELECT … TO PUBLIC` in one; grant CONNECT to `desk_live` on a paper clone; a non-view rule; an event trigger (cluster-wide, so created and dropped inside the test with a unique name); a column with a non-default collation; a table storage parameter; an aggregate. Also a paper clone against a live clone. | The clean pair is equal. Each plant gives `MIGRATION_CATALOGUE_MISMATCH` naming its line, and the CONNECT plant gives `MIGRATION_CROSS_BINDING_ROLE`. Paper and live are equal after normalisation, though their header lines differ. |
| T-D6 | `prisma-blind-spots.test.ts` | On a migrated scratch: a dropped CHECK; the reordered-enum case of T-D3 (b). | The script's printed Prisma result is "empty migration" for both. This pins on 18.7 the blind spots (F14) that §2.3c step 2 and §2.3e exist for. If a Prisma bump closes one, the test goes red and the facts files are updated. |
| T-D7 | `fresh-drift-on-0c.test.ts` | None: the clean direction, both bindings, on a migrated scratch. | `check-fresh-db-schema-drift`, spawned with the repo's real `scripts/db/prisma-diff.config.ts` and the real Prisma CLI, exits 0 and prints "empty migration"; its target line names the scratch database and the binding. This is row 13 as a test, and the test of the config paths (P9): with the 21:13 config text it would exit 2 (`MIGRATION_CHECK_UNAVAILABLE`). |
| T-D8 | `throwaway-gate.test.ts` | (a) Each DB script against `granivan_paper` on the `test-ts` cluster, which 0c bootstraps and migrates and never marks. (b) As superuser, an empty database `granivan_test_c_<hex12>_paper` with no COMMENT, dropped in `finally`. (c) `mark-throwaway-cluster.ts` against the `test-ts` cluster. | (a) and (b) exit 2 with `MIGRATION_CHECK_NOT_THROWAWAY`, and `pg_roles` gains no role. (c) exit 2 with `MIGRATION_CLUSTER_NOT_EMPTY`, and no `granivan_throwaway_cluster` role exists afterwards. The clean direction of the marker path is the job itself (§2.5, §6). |

### 3.4 Evidence run (artefact, not a test)

On the 0c2 PR branch, push two planted commits and revert each one:

1. **An edit to a merged 0c migration** (one comment line). Expect `migration-safety` red with
   `MIGRATION_MERGED_EDITED`, and 0c's runner refusing `MIGRATION_EDITED` on the upgraded cluster,
   for paper **and** live.
2. **A model added with no migration.** Expect `MIGRATION_SCHEMA_DRIFT` for paper and live, on
   both clusters.

The PR body links both red runs and the green run after the reverts. The squash merge removes the
commits from `main`. This proves the job, not only the scripts (TD14).

## 4. Hardening map

| Item (prompt) | Ticked by | Status |
|---|---|---|
| A failed migration, an edited merged migration and drift between migrations and schema each fail CI, for both bindings. | Failed: T-G2 (the control), the migrate step's exit (§2.3a), T-D1 (both bindings). Edited merged: T-U2, T-D2 (both bindings), evidence run 1. Drift: T-D3 (both bindings), evidence run 2. Both bindings in the job: T-G7, T-U6, T-U9. The right database: T-D4, T-U10, the base-build assertion (§2.5). | tickable at merge |
| A fresh database built from migrations matches the Prisma schema. | T-D7, and the first green `migration-safety` run on the PR showing "fresh: empty migration" for paper and live (link in the PR). | tickable at merge, if rows 13 and 28 hold as merged; otherwise stop (OQ-3) |
| A reordered or removed enum member fails the enum guard. | T-G1 (reorder, `BEFORE`/`AFTER`, drop, rename); T-D3 enum reorder; T-U3 append-only. | tickable at merge |
| An account table without a leading `account_id` index, an unindexed foreign key and a `findMany` without `take` each fail their guard. | T-G3, T-G4, T-G5 | tickable at merge, if rows 14-15 hold as merged; otherwise stop (OQ-3) |
| An exemption that matches nothing fails the guard. | T-G6 | tickable at merge |
| Exit: "The migration-safety job is a required check" | At merge, the job is in the aggregate's `needs`, and the aggregate `required-checks` is already a required name. The owner adds `migration-safety` by name after the job's first run (OA-30, `00-decisions.md:696-702`; plan §3.2 Q8). The PR body says so. Record the ruleset read as a dated fact once added. | owner action after the first run; not a deferral |
| Exit: "guards green on `main` with empty exemption lists" | The `test-ts` and `migration-safety` runs on the merge commit to `main`. | first push run |

Nothing is deferred with a date. Rows 13-15 of §1 are stops, not deferrals (§8, OQ-3).

## 5. Dependencies and pins

**No new dependency** (plan line 357). Reused pins, read today unless marked:

| Package or image | Version | Licence | Source | Status |
|---|---|---|---|---|
| `typescript` | 6.0.3 | Apache-2.0 | `package.json:37` at 306a098. `npm view typescript@6.0.3 license dist.integrity --json`, saved to `prep2/dl/npm-0c2/typescript-6.0.3.json`. Integrity `sha512-y2TvuxSZPDyQakkFRPZHKFm+KKVqIisdg9/CZwm9ftvKXLP8NRWj38/ODjNbr43SsoXqNuAisEf1GdCxqWcdBw==`. | already pinned; high |
| `yaml` | 2.9.1 | ISC | `package.json` at 306a098; already used by `tests/guards/lib/workflows.ts` | already pinned; high |
| `prisma` (CLI) | 7.10.1 | Apache-2.0 | 0c spec §5: `npm view prisma dist-tags` gives `latest` = `8.0.0-rc.42` and `prev` = `7.10.1`. Do not take `latest`. | **[0c]** pins it; high as read by that spec |
| `@prisma/client` | 7.10.1 | Apache-2.0 | 0c spec §5; `prep/0c-registry-facts.md:84` | **[0c]** |
| `pg` | 8.23.1 | MIT | `prep/0c-registry-facts.md:86` | **[0c]** |
| Postgres image | `postgres:18.7-trixie@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328` | PostgreSQL | 0c spec §6; `prep/0c-registry-facts.md:33` | **[0c]** use 0c's `deploy/postgres/Dockerfile` reference verbatim. PostgreSQL 19.0 is GA (same file, line 43); that is not 0c2's change. |
| Prisma schema engine | from `@prisma/engines` 7.10.1, hash-checked | Apache-2.0 | 0c spec §6 and `prep/0c-registry-facts.md:191` | **[0c]** Every spawned Prisma call gets `PRISMA_SCHEMA_ENGINE_BINARY` and `CHECKPOINT_DISABLE=1`. The probes ran this way (engine `prep2/probe-0c-final/engine/schema-engine`). |

The licence allowlist is 0a2's `deploy/licence-allowlist.yaml` **[0a2]**; it needs no new entry.
Nothing here was read from a registry today beyond the TypeScript entry. The others are taken
from the 0c spec's reads of the same day and must be re-read in 0c2's session only if 0c's
lockfile differs.

## 6. CI

**Job `migration-safety` in `ci.yml`** (sketch; the service block is 0c's, verbatim):

```yaml
  migration-safety:
    name: migration-safety
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    services:
      pg-upgraded:
        image: postgres:18.7-trixie@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328
        env:
          POSTGRES_PASSWORD: ci-${{ github.run_id }}-${{ github.run_attempt }}
          POSTGRES_INITDB_ARGS: --auth-local=scram-sha-256 --auth-host=scram-sha-256
        ports: ['127.0.0.1:5432:5432']
        options: >-
          --health-cmd "pg_isready -U postgres -h 127.0.0.1" --health-interval 2s
          --health-timeout 5s --health-retries 30
      pg-fresh:
        # identical, ports: ['127.0.0.1:5433:5432']
    steps:
      - name: Check out the commit under test and the commits its base needs
        shell: bash
        env:
          TOKEN: ${{ github.token }}
          EVENT: ${{ github.event_name }}
          BEFORE: ${{ github.event.before }}
        run: |
          set -euo pipefail
          # the same init/remote/auth lines as ci.yml:36-41; no node here (setup has not run)
          # pull_request, workflow_dispatch: git fetch --no-tags --depth=2 origin "$GITHUB_SHA"
          # push:                            git fetch --no-tags --depth=1 origin "$GITHUB_SHA" "$BEFORE"
          git checkout -q --detach "$GITHUB_SHA"
      - uses: ./.github/actions/setup
        with:
          python: 'false'
      - name: Resolve the base
        id: base
        env:
          EVENT: ${{ github.event_name }}
          BEFORE: ${{ github.event.before }}
          REF: ${{ github.ref }}
        run: node scripts/db/resolve-base.ts --event "$EVENT" --before "$BEFORE" --ref "$REF" >> "$GITHUB_OUTPUT"
      - name: Write the throwaway superuser password file and two secrets directories
        run: |
          install -d -m 0700 "$RUNNER_TEMP/secrets-upgraded" "$RUNNER_TEMP/secrets-fresh"
          umask 077; printf '%s' "ci-${{ github.run_id }}-${{ github.run_attempt }}" > "$RUNNER_TEMP/pg-superuser"
      - name: Mark both clusters throwaway (refused on a cluster that holds any database)
        run: |
          set -euo pipefail
          for port in 5432 5433; do
            node scripts/db/mark-throwaway-cluster.ts --host 127.0.0.1 --port "$port" --superuser postgres --superuser-password-file "$RUNNER_TEMP/pg-superuser"
          done
      - name: Bootstrap the upgraded cluster
        run: node scripts/db/bootstrap-roles.ts --binding both --host 127.0.0.1 --port 5432 --superuser postgres --superuser-password-file "$RUNNER_TEMP/pg-superuser" --secrets-dir "$RUNNER_TEMP/secrets-upgraded"
      - name: Bootstrap the fresh cluster
        run: node scripts/db/bootstrap-roles.ts --binding both --host 127.0.0.1 --port 5433 --superuser postgres --superuser-password-file "$RUNNER_TEMP/pg-superuser" --secrets-dir "$RUNNER_TEMP/secrets-fresh"
      - name: Migration safety, every binding
        env:
          BASE: ${{ steps.base.outputs.base }}
        run: >-
          node scripts/db/migration-safety.ts --base "$BASE" --host 127.0.0.1
          --superuser postgres --superuser-password-file "$RUNNER_TEMP/pg-superuser"
          --upgraded-port 5432 --upgraded-secrets "$RUNNER_TEMP/secrets-upgraded"
          --fresh-port 5433 --fresh-secrets "$RUNNER_TEMP/secrets-fresh"
```

- **Ports.** `127.0.0.1:5432:5432` is copied from 0c's service block. The 0c spec rates whether
  `ports` accepts a host address, and binds to loopback only, as **low** confidence, to check on
  the first CI run (`0c-spec.md:129`, `:1722`). The same check covers both services here.
- **Bootstrap and the marker role.** 0c's bootstrap checks expected roles and their edges
  (`0c-spec.md:1483`, `:1989`); `granivan_throwaway_cluster` is not one and touches none, so the
  bootstrap ignores it. **[0c]** Re-check as merged.

Rules for the job:

- **No conditions.** There is no job-level or step-level `if:`, no `continue-on-error` and no
  `|| true`.
- **No path filter.** The job runs on every PR, also one that touches no migration. A path filter
  would leave a required check pending, which blocks the aggregate. The cost is about 3 minutes
  of runner time, in parallel.
- **Values in `env:`.** `github.event.before` and the step output go through `env:`, never
  inline.
- **Actions.** No third-party action is used (`ci.yml:7-9`: "No third-party action runs here").
- **Permissions** stay `contents: read`.
- **Secrets.** The CI passwords are throwaway values derived from the run id, as 0c's `test-ts`
  does. They are never committed (OD-91). The migrator files sit under `$RUNNER_TEMP` and are
  mounted in no service.

**Required-check names.** After 0c2: `lint`, `typecheck`, `test-ts`, `test-py`, `roadmap`, `audit`,
`schema-drift`, **`migration-safety`**, `required-checks`, plus whatever 0a2 adds in its own
workflow (for example `change-class`) **[0a2]**. The edits are:

- the header `ci.yml:3-4`;
- `REQUIRED_CHECKS` (`tests/guards/required-checks.test.ts:6`, or 0a2's per-workflow list);
- the aggregate's `needs` (`ci.yml:134`).

**OA-30.** The owner adds `migration-safety` to the ruleset by name after the job's first run on
the PR (plan §3.2 Q8; `00-decisions.md:696-702`). Until then, `required-checks` blocks on it
through `needs`, so a red `migration-safety` already stops a merge. The PR body states the exact
name to add and that it has run once.

**Pull request and `main`.**

| Check | `pull_request` | `push` to `main` | `workflow_dispatch` |
|---|---|---|---|
| `migration-safety` (all of §2.3, both bindings, both clusters) | yes; base = `HEAD^1` of the merge commit | yes; base = `before` | on `main` only, base = `HEAD^1`; any other ref is refused `MIGRATION_DISPATCH_NOT_MAIN` |
| static guards T-G1..T-G9 and unit tests T-U* (in `test-ts`) | yes | yes | yes |
| planted DB tests T-D* (in `test-ts`, on 0c's service) | yes | yes | yes |

- There is no scheduled run.
- A red push run opens an issue through `main-ci-failure-notice.yml`, which exists at 306a098.
- Concurrency stays as `ci.yml:22-24`: pull-request runs cancel in progress; push runs do not.

**Timeout and wall time.** `timeout-minutes: 10` (G50). Estimate: checkout plus setup about
1-1.5 min; service start about 0.3 min; two bootstraps under 0.2 min; four migrate runs plus
two base migrate runs under 0.1 min (five small files); about 4 Prisma diff calls at about 1.5 s
and 8 fingerprints at well under a second; two `prisma generate` runs for client freshness at
about 0.1 s each (P10 printed 33 ms); about 16 check roles created and dropped. In total **about 2.5-4 min**, in parallel with the
other jobs, so the PR p90 (G50, at most 15 min) should not move. This is an estimate, because
18.7 could not run here. The PR records the measured duration, using `scripts/ci/ci-wall-time.ts`,
which exists at 306a098. The `test-ts` additions (T-D*, about 30 spawned scripts on clones and migrated scratches)
add an estimated 20-40 s; measure them.

**Network inside the job.** Outbound fetches go to GitHub (git) and the package registries
(setup). The Prisma CLI gets 0c's engine path and `CHECKPOINT_DISABLE=1`, so it downloads no
engine and sends no telemetry **[0c]**.

### 6.1 Rollback plan and risk note (for the PR body)

The prompt asks for both in the pull request ("Rollback is a revert; no schema changes").

**Rollback.**

1. **If the owner has already added `migration-safety` to the `main` ruleset (OA-30), the owner
   removes it first, or in the same sitting as the revert.** A required check that never runs
   leaves every pull request pending for ever ("A check required before it has ever run blocks
   every merge", `00-decisions.md:696-702`). A revert that removes the job without this step
   blocks every merge, the revert's own follow-ups included.
2. Revert the 0c2 squash commit. It removes the job, its line in the `ci.yml` header, its entry in
   the aggregate's `needs` and in `REQUIRED_CHECKS`, the scripts, the guards and the tests.
3. The revert also restores what 0c2 changed in 0c's area, if it changed it: the allowlist line in
   0c's config guard (row 27), the check scripts' paths in 0c's privileged-connection guard
   (row 30), and the check role's shape exception in `tests/db/role-grants.test.ts` (row 29).
   Each of those returns to 0c's text; none affects a database.
4. Nothing to undo in any database. 0c2 adds no table, grant or migration. Check roles are
   dropped by each check; the marker role exists only on the CI job's throwaway services.

**Risk note.**

- The prompt's risk: a check that passes because it reads the wrong database or only one
  binding. Controls: the `--database` argument rule and the binding row (§2.2, T-D4, T-U10); the
  binding list from `TRADING_DATABASES` and `planRuns` refusing one without paper and live
  (T-U6); `runPlan` passing `--database` explicitly (T-U9); the base-build assertion (§2.5); the
  evidence runs (§3.4).
- A required check that cannot run blocks merges. The job's own failure modes (a missing base, a
  service that does not start, Prisma not loading its config) are all exit 2 and red, never
  green. If `migration-safety` is red on `main` for a reason outside a migration, the fix is a
  forward PR; the rollback above is the last resort.
- The check role can read every table of a throwaway database (G37, §2.2 step 3, OQ-5).

## 7. Port notes

| inflect file | Decision | Reason |
|---|---|---|
| `scripts/check-failed-migration.mjs` (71 lines) | **adapt**, merged into `scripts/db/check-migration-history.ts` | granivan has no `finished_at IS NULL` row: 0c's runner rolls back a failed file and writes no row. Keep: "fail, do not skip" with no database, and the runbook pointer. Replace the query with `granivan_migration` and add `MIGRATION_APPLIED_BY_UNEXPECTED` (a hand-repaired failure). Drop the warning about `applied_steps_count`, which has no analogue. Replace the URL with the password file (OD-91). |
| `scripts/check-applied-migration-drift.mjs` (302 lines) | **adapt**, same file | Keep: SHA-256 of raw bytes, `edited` and `missing`, exit codes 0/1/2, empty history as unavailable. Add `pending` and order. inflect runs this as a dev tool, because a fresh database has nothing to drift; here it becomes a gate by building from the base first (plan line 343). Leave out the URL redaction and `PRISMA_ONLY_PARAMS`, since no URL reaches it. |
| `scripts/check-fresh-db-schema-drift.mjs` (286 lines) | **adapt** | Keep: `migrate diff --from-config-datasource --to-schema`, the `createRequire` CLI resolver, statement parsing for the report. **Leave**: the residue file `prisma/fresh-db-schema-drift.expected.sql`, its `SENTINEL` and `--write` (TD4). **Change**: the datasource comes from a dedicated `--config` file whose paths are relative to its own directory (P9, F34), and from the check role of §2.2 step 3 (TD5), never from the root config. **Add**: enum order against the schema, and the denominators. |
| `tests/guardrails/enum-member-order-matches-migrations.test.ts` (432) + `tests/helpers/prisma-enum-order.ts` (479) | **adapt** | Keep the splitter, the preamble strip, `unreadableDdl` and `danglingAnchors`. **Leave** `SIGNED_OFF` and `ORDINAL_SENSITIVE`, since nothing is grandfathered. **Change**: `BEFORE`, `AFTER` and `RENAME VALUE` fail outright (inflect allows positioned `ADD VALUE`). Scope to the Prisma-managed schemas. The splitter moves to `scripts/db/lib/migration-sql.ts` and is shared with the transaction guard. |
| `tests/guardrails/schema-index-coverage.test.ts` (1572) | **adapt, Layers A and B only** | `tenantId` becomes `account_id`, plus 0c's `@scope` tags. Empty lists. `repoFiles` replaces the `fs.readdirSync` walk. The FK rule moves from "`group[0]` leads, or `[tenantId, fk]`" to a full prefix (TD8). **Leave** Layer C and C-completeness: the prompt does not ask for them, and they are curated lists. |
| `tests/guardrails/query-shape-guardrails.test.ts` (487) | **adapt, D2 only** | The budget of 45 with slack 5 becomes zero tolerance. Regex plus balanced parentheses becomes the TS AST. The inline `// guardrail-allow: unbounded` pragma becomes a central list with reasons and stale detection. **Leave** D1 (N+1): not asked for. |
| `tests/helpers/prisma-schema-models.ts` (393) | **take** (0c ports it) **and extend** | Add index argument parsing (`map:`, `sort:`, `type:`), field `@unique`, relation `references`, `@@schema`, `/// @scope` and enum blocks. Keep the line parser; add no grammar dependency. |
| `tests/guardrails/schema-drift-gate-runs-in-ci.test.ts` (518) | **adapt**, as `migration-safety-runs-for-every-binding.test.ts` | Keep: the job exists, the step is unconditional and runs after migrate, and its subjects exist. **Leave** the residue floor and ceiling and the header-number checks (no residue file). **Add**: both bindings through `planRuns`, timeout 10, the image from `deploy/postgres/Dockerfile`, no path filter. |
| `scripts/check-prisma-client-fresh.mjs` (393) | **adapt** | **Change** the name-level comparison to a byte comparison of a fresh `prisma generate` against the committed tree, after a determinism check (§2.3f, P10, F37): a name-level check misses a type or nullability change. **Leave** the `CI` early exit (line 252) and `SKIP_PRISMA_FRESHNESS` (line 253): in CI the check is the proof that generate ran. Not a `pretypecheck` hook, to keep `typecheck` free of a schema-dependent step. Run as an npm script locally. |
| `docs/runbooks/failed-migration-recovery.md` (118) | **adapt** | Rewrite for 0c's runner. A failed file leaves no row and nothing applied, **unless** it carried transaction control, which the guard now refuses. Recovery is: fix the file before merge, or, after merge, a new forward migration; never edit a merged file and never insert a history row by hand (`MIGRATION_APPLIED_BY_UNEXPECTED`). Keep the trap "check the catalogue, not only one table". **Drop** inflect's Prisma-specific `--rolled-back` / `--applied` steps and the claim "Prisma wraps a migration in one [transaction]" (lines 92-93; contradicted on 7.10.1 by probe C, F15/F22). Add both bindings, live only under the flag, the codes table, and "never migrate on start". Say that the checks refuse a cluster that is not throwaway (`MIGRATION_CHECK_NOT_THROWAWAY`), so production diagnosis uses `migrate.ts`'s own refusals and a manual read as the migrator. Leave out the incident numbers and links. |
| `tests/integration/applied-migration-checksum-drift.test.ts` (350) | **adapt**, into T-D2 | Not in the prompt's list. Its first test is the evidence that the checksum rule holds against the runner's own rows. |
| `tests/guardrails/migration-enum-isolation.test.ts` (named in inflect's runbook, lines 96-97) | **leave** | Not in the prompt. The one-transaction guard covers the granivan risk it addresses. |

## 8. Risks and open questions

### 8.1 Risks

| # | Risk | Mitigation in this design |
|---|---|---|
| R1 | **A check that reads the wrong database or only one binding** (the prompt's stated risk). | The §2.2 target contract (argument check, throwaway gate, binding row, printed line; exit 2 on mismatch); T-D4, T-D8 and T-U10. The binding list comes from `TRADING_DATABASES`, and `planRuns` refuses one without paper and live (T-U6). `runPlan` passes each step its own `--database` and `--binding`, and T-U9 records every call. The base-build assertion (§2.5 step 3.2) proves the base build read the base files. T-G7 holds the job shape. The §3.4 evidence shows both bindings red. |
| R2 | A vacuous base: missing, zero or shallow. | `resolve-base` exits 2; the base must contain `prisma/migrations`. T-U1, T-U2. |
| R3 | `migrate diff` blind spots: enum order, CHECK, triggers, functions, grants (F14). | Enum order against the schema (§2.3c); the catalogue fingerprint (§2.3e); T-D6 pins the blind spots on 18.7. |
| R4 | A migration file commits on its own and half-applies with no history row (P6). | The one-transaction guard (T-G2) is the control. `MIGRATION_PENDING` and upgraded-against-fresh equality (T-D1) are diagnostic only: they show the effect after the fact and cannot stop it. |
| R5 | The check role sees less than the schema holds, and so hides a database-only object (P5). | `pg_read_all_data`; T-D3's SQL-only-index plant runs under that role on 18.7. |
| R6 | The check role's password appears on the engine argv, visible to processes on the runner (P4). It must also never reach a server log or a cluster that holds real data. | The role is created from a SCRAM verifier, so the plaintext never reaches the server, even in a failed `CREATE ROLE` (C2, F35). The throwaway gate (§2.2 step 2) refuses any cluster that is not a test scratch or marked throwaway. The role is read-only, valid ten minutes, connection limit 2, and dropped; a failed drop is `MIGRATION_CHECK_ROLE_LEFT`. OQ-5. |
| R7 | The CI databases hold no rows, so a migration that fails only on populated tables passes. | Not addressed in 0c2; TD18. |
| R8 | Every probe ran on 16.15, not 18.7 (F14). | Treat P1-P8 and F14-F16 as provisional. T-D3, T-D5, T-D6 and T-D7 re-measure on 18.7 in CI, and the facts file is written from those runs. |
| R9 | A cancelled pending push run (`queue: single` default, F21) can leave one push range unchecked by the push backstop. | The PR run is the gate (PRs are required, plan line 12). OQ-2 (`queue: max` is not allowed with `cancel-in-progress: true`, F39). |
| R10 | Two PRs each add a migration. Without "require branches to be up to date", neither PR run saw the merged order. | The push run catches `MIGRATION_OUT_OF_ORDER` after the fact (statically and in 0c's runner), and `main-ci-failure-notice.yml` opens an issue. OQ-2. |
| R11 | Catalogue false mismatches between paper and live, if a migration embeds the binding in DDL (for example `CHECK (binding = 'PAPER')`). | The 0c spec reads the binding from `database_binding` inside a trigger, the same in both databases. If 0c as merged embeds it, stop and report; do not add a normaliser for it. |
| R12 | Python and raw SQL are not scanned for unbounded reads. | Recorded gap. 0d2's Python client is the first Python SQL; raise it there. |
| R13 | A hard-linked base tree shares inodes with the checkout. | The orchestrator only deletes and re-extracts `prisma/migrations` in the copy. Deleting a hard link never changes the other link. It writes nothing else there. |
| R14 | 0c's `migrate.ts` resolves the migrations directory from an absolute repo root, so the base build would read the head's files. | Row 8 checks it. The base-build assertion (§2.5 step 3.2, `MIGRATION_BASE_BUILD_MISMATCH`) compares the history names with `git ls-tree <base> prisma/migrations/` on every run, so a wrong path fails the job rather than passing it (T-U9). |
| R15 | 0c's tests and 0c2's tests share a cluster. 0c's authority fixture tables sit in the clones' `public` schema, and 0c's role-grants test lists every role while a check role may exist. | Planted drift tests run on a migrations-only scratch (`withMigratedScratch`), not on a clone (§2.0, §3.3). The role-grants test gets an exact shape exception for `granivan_check_<hex12>` (§2.2 step 3, row 29). Both are coordination items with 0c (rows 28-29, OQ-3). |

### 8.2 Owner decisions (recommended answer first)

OQ-1 and OQ-4 of the 21:13 draft were technical choices inside the step's scope, not owner
questions. They are now TD17 and TD18. The remaining numbers are kept so that earlier references
still resolve.

- **OQ-2. Require branches to be up to date before merging on `main`, and keep every push run?**
  - **Recommended: turn on "require up to date"** (an OA-30 extension, `00-decisions.md:696-702`).
    Then a PR's `migration-safety` verdict is about the tree that lands, and out-of-order names
    cannot merge (R10).
  - Push runs (R9): `ci.yml:22-24` sets `cancel-in-progress: ${{ github.event_name ==
    'pull_request' }}`. GitHub refuses `queue: max` together with `cancel-in-progress: true` with a
    validation error (F39). The page read does not say whether `queue` takes an expression or how a
    `cancel-in-progress` expression that is true at run time combines with `queue: max`. So the
    only shape known to be valid is a second concurrency setting for push runs alone, for example
    the `migration-safety` job's own `concurrency:` with `queue: max` and `cancel-in-progress:
    false`, keyed on `github.ref`. Its effect on the workflow-level group is not verified; prove it
    on a scratch branch before relying on it. It is the owner's call because it changes how push
    runs queue.
  - Alternative: accept detection after merge, and the R9 gap.
- **OQ-3. What if 0c as merged fails one of the new checks, or collides with them?** That covers
  row 13 (the four missing `dbgenerated` defaults, resolved in the 22:31 0c spec), row 14 (an
  account table or FK without its index), row 15 (an unbounded `findMany`), row 28 (0c's seven
  authority fixture tables in the clones' `public` schema, which also affect 0c's own
  prisma-schema-matches-migrations test) and row 29 (0c's role-grants test listing every role while
  a check role exists).
  - **Recommended:** fix it in 0c before 0c2 merges. For row 28, 0c moves the fixtures out of the
    clone's `public` schema or out of the template; 0c2 does not depend on which, because its
    planted drift tests use a migrations-only scratch. For row 29, 0c's role-grants test takes the
    exact shape exception `^granivan_check_[0-9a-f]{12}$` with no privilege but the check role's
    own (§2.2 step 3). If 0c has already merged: a small Significant PR on 0c's files before 0c2.
  - The alternatives each break a rule. An exemption breaks "empty exemption lists" (Exit), and a
    residue file breaks TD4. Letting 0c2 carry the fix breaks "Out of scope" for rows 14-15, and
    for row 13 makes 0c2 edit another step's model. For row 29, 0c2 edits one assertion in 0c's
    test, listed in §2.1 as optional, and only if 0c's session has not taken it.
- **OQ-5. Prisma's diff needs a URL with a password, and puts it on the engine's argv.**
  - **Recommended:** accept it on throwaway clusters only, through the check role of §2.2 step 3
    (TD5). The role is created from a SCRAM verifier, so the plaintext never reaches the server
    (C2, F35). It is read-only, valid ten minutes, connection limit 2, and dropped. Never with an
    OD-91 role's password. The throwaway gate (§2.2 step 2) refuses any database that is not a
    test scratch with a run marker or `granivan_<binding>` on a cluster marked throwaway by
    `mark-throwaway-cluster.ts`. The host is not part of the rule (OD-32). This matches 0c spec T1
    ("a per-run password in the engine's argv on the runner is accepted, and never with a
    production credential").
  - What the role can read: `pg_read_all_data` covers every table, including
    `broker_account_number` (G37). On a throwaway cluster that column holds only the fake seed
    `TESTPAPER01` (OD-89). The check role needs a §3.4 row "check" in `02-architecture.md`; that
    row is the owner's to approve with this answer.
  - Alternative 1: no URL at all. Use the `--from-empty` DDL and compare catalogues (§2.3c,
    rejected route). P8 shows it needs Prisma's equivalence rules reimplemented, at the cost of
    false results.
  - Alternative 2: a role with only `REFERENCES` or catalogue access instead of
    `pg_read_all_data`. Not probed: whether `migrate diff` introspects fully under it is unknown,
    and a role that sees less hides database-only objects (R5).

### 8.3 Technical defaults (with reasons)

- **TD1. Base per event** (§2.4). It uses only GitHub's documented meanings of `GITHUB_SHA` and
  `before` (F18).
- **TD2. Two Postgres service containers**, upgraded and fresh, instead of dropping and creating
  databases. No step needs `DROP DATABASE`, and each build keeps the exact names
  `granivan_<binding>`, so the name assertion stays simple. It also exercises OD-54 (a): "a second
  cluster needs only a different connection string".
- **TD3. Base migrations run from a hard-linked copy of the head workspace whose
  `prisma/migrations` is replaced by the base tree's.** So the head's runner code (`migrate.ts`
  and its libraries) applies the base's migration files. That adds no `--migrations-dir` option
  to a production command that can migrate live, and leaves the head checkout untouched. The
  base-build assertion (§2.5 step 3.2) proves the copy's files were the ones applied. Rejected: a
  base worktree, which would mix the base code with the head's `node_modules` and workspace links.
  Consequence: a change to the runner itself is judged by the head's runner on both builds.
- **TD4. No residue file.** Any `migrate diff` statement fails. A residue file is an exemption list
  in another form, and the prompt starts every list empty.
- **TD5. One check role for every database check** (§2.2 step 3): created from a SCRAM verifier
  by the superuser, `pg_read_all_data`, `VALID UNTIL` server time plus ten minutes, connection
  limit 2, dropped in `finally` (`MIGRATION_CHECK_ROLE_LEFT` if the drop fails). It runs only
  after the throwaway gate. There is no host or loopback rule (OD-32): the gate is about what the
  cluster is, not where it is. No OD-91 password enters a URL, and the checks never take the
  migrator's file, which the 0c prompt reserves for the migrate command. Subject to OQ-5.
- **TD6. Exit 2 is never a pass.**
- **TD7. Enums at three layers.** Static (T-G1); fresh order against the schema on real Postgres;
  base as a prefix of head.
- **TD8. FK coverage is a column prefix, optionally after `account_id`.** This is the prompt's
  rule ("leading, or second after `account_id`") and the account-scoped lookup the schema uses.
  It is not a planner limit: Postgres 18 can use a multicolumn B-tree index whose leading column
  has no condition, through skip scan (F38). The rule is kept because a skip scan over a column
  with many distinct values is slow, and the prefix rule is simple to check statically.
- **TD9. `findMany` by TypeScript AST** over every non-test source file. Central exemptions and no
  inline pragma, so stale detection is possible.
- **TD10. One TS orchestrator.** The YAML stays small, the plan is unit-testable, and the binding
  list comes from `TRADING_DATABASES`.
- **TD11. Client freshness by bytes, with no CI skip** (§2.3f). Generate twice into temporary
  directories (`PRISMA_CLIENT_NONDETERMINISTIC` if they differ), then compare with the committed
  tree byte for byte (`PRISMA_CLIENT_STALE <file>`). P10 (F37) shows the generator is
  byte-deterministic and that a nullability change alters the output.
- **TD12. Codes live in the runbook and `packages/db/CLAUDE.md`, not §6.3.1**
  (`02-architecture.md:822-825`).
- **TD13. No `merge_group` trigger** until a merge queue exists (row 24).
- **TD14. The evidence run** of §3.4 is the hardening proof that the job itself goes red for both
  bindings.
- **TD15. Prisma CLI environment.** 0c's engine path and `CHECKPOINT_DISABLE=1` on every spawn, and
  an explicit environment with nothing inherited. Jest's G49 network guard does not cover child
  processes, so the environment is the control.
- **TD16. Fallback if 0c as merged uses `prisma migrate deploy` and `_prisma_migrations`.**
  `check-migration-history` then reads `_prisma_migrations` with inflect's query
  (`finished_at IS NULL AND rolled_back_at IS NULL` gives `MIGRATION_FAILED_IN_HISTORY`), and
  checksums are Prisma's SHA-256 of raw bytes (probe A3, F14). Everything else stands. Stop and
  report first, because that would contradict 0c spec T1 and OD-91.

- **TD17. 0c2 holds the one-transaction guard (§2.7b)** (formerly OQ-1). The prompt does not name
  it, but it is the only way "a failed migration in the history" means something with 0c's
  runner. That runner leaves no failed row, and P6 shows the one way a file still half-applies.
  It adds no table, grant or migration, so it stays inside the prompt's scope limits.
- **TD18. No seeded upgrade build in 0c2** (formerly OQ-4). Phase 0 tables hold no production rows
  yet, and a seed set is a design of its own. Add a seeded upgrade build when the first migration
  that changes existing rows appears (Phase 1). R7 records the gap.
- **TD19. The planted database tests stay in the `test-ts` job.** `scripts/ci/check-test-population.ts`
  (run at `ci.yml:74`) requires that job to run every git-listed test file, so moving them to the
  `migration-safety` job would fail that check.
- **TD20. Step 7d note.** CI's live builds pass 0c's flag `--i-am-applying-a-promoted-manifest`
  to `migrate.ts`. The 0c spec says Step 7d replaces that flag with the promoted-manifest check
  (G31, G41; `0c-spec.md:376-377`). A CI run has no promoted manifest, so after 7d the
  `migration-safety` job needs a live path that does not need one, for example one admitted only
  by the throwaway gate of §2.2 step 2. Record this in the 7d prompt; 0c2 changes nothing for it.

### 8.4 How 0d's ledger migration is judged if 0c2 merges first

Plan §2: "0c2 alongside 0d … Merge 0c2 first if you can."

- **New directory.** `check-migrations-unedited` and 0c's runner accept it only if its name sorts
  after every migration on `main`. If anything lands on `main` first, 0d renames its unmerged
  directory. That is allowed, because it is not yet merged.
- **One transaction.** The ledger migration (functions, triggers, grants) must contain no
  transaction control and nothing non-transactional (T-G2). A `CREATE FUNCTION` body with
  `$$ … $$` is fine.
- **Upgrade, base to head.** The base is `main` with 0c; the head adds the ledger migration. It runs
  through the real `migrate.ts`, live under the flag, on both bindings. After that the history
  check must be clean: no `MIGRATION_PENDING`, checksums equal to the files, `applied_by` equal to
  `migrator_<binding>`.
- **Fresh drift.**
  - **Tables are Prisma models.** The 0d prep spec plans `ledger_record` (PK `(chain_id, seq)`,
    no FK), `ledger_status` (PK `(chain_id, process_name)`), `vendor_blob` and `vendor_blob_ibkr`.
    Each must have a model. A table with no model shows as `DROP TABLE` (probe A7, F14).
  - **Defaults.** Every SQL `DEFAULT` must be declared as `@default(dbgenerated(…))`, or the diff
    shows `DROP DEFAULT` (row 13, P1). 0d should learn from row 13 before it writes its models.
  - **Text columns.** `payload` and `payload_refs` stay `text`, so the models use `String`, never
    `Json`.
- **Catalogue equality** is where 0d's real content is judged. It covers `ledger_append`, the hash
  function and `ledger_status`'s writer (`SECURITY DEFINER`, `SET search_path`, owner normalised
  to `migrator_<BINDING>`); EXECUTE revoked from PUBLIC and granted to the group roles; the
  append-only triggers; and the licence CHECK, which `migrate diff` cannot see (probes A4 and
  A10). Upgraded and fresh must match, and paper and live must match after normalisation. A grant
  that names a `_paper` or `_live` role fails (`MIGRATION_CROSS_BINDING_ROLE`).
- **Enum guard.** The licence classes are a Zod enum with a SQL CHECK in the 0d prep spec, not a
  Postgres enum. If 0d makes `licence` a Postgres enum, it is append-only from its first run.
- **Index guards.**
  - **No `account_id` column.** `ledger_record` keys on `chain_id` and takes 0d's new
    `/// @scope chain` tag, which is not in the account guard's population. 0d decides whether
    `chain_id` needs its own leading-index rule; 0c2 does not invent one.
  - **No FK** is expected (`system` cannot reference `account`). Any FK 0d adds needs its index.
  - **`findMany`.** The 0d prep spec uses raw keyset SQL and no `findMany`, so this guard sees
    nothing of 0d. Raw SQL is outside its scope (R12).
- **`ledger_status`** is updated in place (OD-86). That is data, which no check reads.
- **If 0d merges first,** 0c2's own PR judges the ledger schema through fresh drift and catalogue
  equality only, because its base already holds the ledger migration. A defect then turns 0c2's PR
  red, and 0c2 stops and reports it rather than fixing it.

## Appendix: facts

All read on 2026-12-09.

| # | Fact | Source | Confidence |
|---|---|---|---|
| F1 | The required-check header lists `lint, typecheck, test-ts, test-py, roadmap, audit, schema-drift, required-checks`. | `ci.yml:3-4` at 306a098 | high |
| F2 | Checkout fetches only `GITHUB_SHA` at depth 1. | `ci.yml:32-43` | high |
| F3 | Concurrency is `ci-${{ PR number \|\| ref }}`, with `cancel-in-progress` only on pull requests. | `ci.yml:22-24` | high |
| F4 | `schema-drift` runs `npm run schemas:check`; the name is taken. | `ci.yml:119-129` | high |
| F5 | The aggregate `required-checks` has `if: always()`, `needs` at line 134 and timeout 5. | `ci.yml:131-149` | high |
| F6 | `REQUIRED_CHECKS` and `AGGREGATE_CHECK`; the import is from `./lib/repo-files.ts`. | `tests/guards/required-checks.test.ts:4-7` | high |
| F7 | `requiredCheckProblems` checks job existence, `needs`, `if: always()` and the header. Nothing checks `timeout-minutes` or `services`. | `tests/guards/lib/workflows.ts`; `tests/guards/` listing | high |
| F8 | The setup action has no `prisma generate`. Its inputs are `npm-install` (default true) and `python`. | `.github/actions/setup/action.yml:6-39` | high |
| F9 | `typescript` 6.0.3 is pinned. Scripts run `.ts` with `node`. `erasableSyntaxOnly` and `allowImportingTsExtensions` are set. | `package.json:22-23,37`; `tsconfig.json:13-14` | high |
| F10 | No `prisma/`, `scripts/db/`, `packages/db` or `tests/helpers/` exists. There are no `services:` in any workflow. | `git ls-files` at 306a098; `grep -c services:` | high |
| F11 | The plan for 0c2. | `docs/plans/phase-0-plan.md:335-361` | high |
| F12 | The plan's group roles, `prisma generate` in setup, declared database list, and `pgboss` scoping. | plan lines 278-284, 520 | high |
| F13 | OA-30 as read by the plan: 8 names, PR required, force pushes and deletion blocked. "Up to date" is not stated. | plan line 12 | medium (not re-read through the API) |
| F14 | **Probe A** on PG 16.15 and Prisma 7.10.1: cases A3-A15 below. No Docker daemon (`/var/run/docker.sock` absent), so 18.7 was not run. | `prep2/scripts-0c2/probe-a.sh`, output `prep2/probe-0c2/probe-a.out` | high for 16.15; not measured on 18.7 |
| F15 | **Probe C**: with Prisma's `migrate deploy`, a failing migration without `BEGIN/COMMIT` leaves earlier statements applied. | `prep2/scripts-0c2/probe-c.sh`, `prep2/probe-0c2/probe-c.out` | high for 16.15 (relevant only to TD16) |
| F16 | **Probe B**: the fingerprint query gives equal output for two identical builds. It shows a dropped CHECK, a disabled trigger, a `GRANT … TO PUBLIC`, and the same members in another order. | `prep2/scripts-0c2/probe-b.sh`, `prep2/probe-0c2/probe-b.out` | high for 16.15 |
| F17 | The TypeScript 6.0.3 compiler API classifies the seven `findMany` shapes as §2.9 expects. | `prep2/scripts-0c2/ts-api-probe.cjs` | high |
| F18 | `pull_request`: `GITHUB_SHA` is "the last merge commit of the pull request merge branch". `push`: payload `before` is "the SHA of the most recent commit on ref before the push". `merge_group` is a separate event. | `https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows` (`prep2/dl/gh-docs/events.txt:219-223,261,269,481`); `https://docs.github.com/en/webhooks/webhook-events-and-payloads` (`webhook.txt:451`) | high |
| F19 | PG 18 docs: `pg_dump` refuses newer servers; enum values cannot be removed or reordered "short of dropping and re-creating"; `ADD VALUE` in a transaction block cannot be used until commit; `aclexplode` and `pg_get_functiondef` exist. | `https://www.postgresql.org/docs/18/app-pgdump.html`, `…/datatype-enum.html`, `…/sql-altertype.html`, `…/functions-info.html` (saved under `prep2/dl/0c2-pgdocs/`, `prep2/dl/0c-pgdocs/`) | high |
| F20 | inflect claims the Prisma checksum is the SHA-256 of raw `migration.sql` bytes; probe A3 agrees. | `inflect-compliance/tests/integration/applied-migration-checksum-drift.test.ts` header; F14 | high |
| F21 | Concurrency: "any existing pending job or workflow in the same concurrency group will be canceled"; `queue: single` is the default; `queue: max` allows up to 100 pending. | `https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax` (`prep2/dl/gh-docs/syntax.txt:836-841`) | high |
| F22 | The inflect runbook says "Prisma wraps a migration in one [transaction]", which F15 contradicts on 7.10.1. | `inflect-compliance/docs/runbooks/failed-migration-recovery.md:92-93` | high for the conflict |
| F23 | The earlier 0c draft had `owner_command.account_id` without an index. The 0c spec of 21:04 adds `owner_command_account_received`. | `prep2/scripts-0c/p2-migrate.sql`; `prep2/0c-spec.md:660,699` | high |
| F24 | The pins proposed for 0c: Prisma 7.10.1 (`latest` = 8.0.0-rc.42), the Postgres 18.7 digest, PostgreSQL 19.0 GA. | `prep/0c-registry-facts.md:33,43,82-84,191`; `prep2/0c-spec.md` §5 | high (as read by those files) |
| F25 | **P1.** On a template built from the 0c draft migrations (`prep2/scripts-0c-final/*.sql`, by `prep2/scripts-0c2b/build.sh`, as `migrator_paper`), `migrate diff --from-config-datasource --to-schema prisma/schema --exit-code` exits 2, with `DROP DEFAULT` on `account.created_at`, `database_binding.set_at`, `granivan_migration.applied_at` and `applied_by`. | `prep2/probe-0c2b/diff1.out` | high for 16.15 |
| F26 | **P2.** With the four `dbgenerated` defaults (`prep2/probe-0c2b/prisma/schema-fixed/`), the same command exits 0: "This is an empty migration". | `prep2/probe-0c2b/diff2.out` | high for 16.15 |
| F27 | **P3.** A URL without a password plus `PGPASSWORD` fails authentication: Prisma does not read `PGPASSWORD`. | local run in `prep2/probe-0c2b/` | high |
| F28 | **P4.** During a diff, `pgrep -a schema-engine` shows `schema-engine --datasource {"url":"postgresql://migrator_paper:<password>@127.0.0.1:55473/…"}`: the password is on the engine's argv. | `prep2/probe-0c2b/argv.out` (the probe password was a throwaway) | high |
| F29 | **P5.** A role with CONNECT only gets a false diff (missing unique indexes, an index, the FK). With `GRANT pg_read_all_data` the output equals the migrator's: exit 2 on the draft schema, exit 0 on the fixed one. | `prep2/probe-0c2b/e2.out` holds only the `pg_read_all_data` case; the CONNECT-only half rests on a run whose output was not saved | medium (high for the `pg_read_all_data` half on 16.15) |
| F30 | **P6.** The runner's sequence (`BEGIN`; file; history `INSERT`; `COMMIT`) on a file `CREATE TABLE p_a …; COMMIT; CREATE TABLE p_b …; SELECT 1/0;` fails with 22012 and leaves `p_a` committed with no history row. A file with `CREATE INDEX CONCURRENTLY` fails with 25001 and leaves nothing. | `prep2/scripts-0c2b/runner-commit-probe.mjs`, `prep2/probe-0c2b/runner-commit.out` | high for 16.15 |
| F31 | **P7.** With a config holding no datasource (0c's form), `migrate diff --from-empty --to-schema prisma/schema-fixed --script` prints nothing and exits 0, also with `-o <file>` (empty file). With a datasource URL `postgresql://unused@127.0.0.1:1/unused`, which is never contacted, it prints the full DDL and exits 0. | `prep2/probe-0c2c/from-empty.sql` (empty), `prep2/probe-0c2c/expected-schema-fixed.sql` | high for 7.10.1 |
| F32 | **P8.** Applying that DDL to a scratch database and comparing tables, columns, PK/unique/FK constraints, indexes and enums with the migrated template differs on `timestamptz` against `timestamptz(6)` and on `UNIQUE` constraints against unique indexes. Prisma's diff (P2) treats both as equal. | `prep2/probe-0c2c/subset.sql`, `sub-exp_schema_fixed.txt`, `sub-granivan_test_t_0123456789ab_paper.txt` | high for 16.15 |
| F33 | OD-91: "Process configuration reads a database password from a secret-file path, never from a connection URL." OA-30: "Each later step that adds a required job (for example Step 0c2's migration safety) says so in its pull request, and the owner adds it." | `docs/decisions/OD-91.md`; `docs/roadmap/00-decisions.md:696-702` | high |
| F34 | **P9.** Prisma resolves the paths in a config file against the config file's directory, not the cwd. A config at `scripts/db/` with `schema: 'prisma/schema'` gives exit 1, "Could not load schema from `<root>/scripts/db/prisma/schema`". With `'../../prisma/schema'` the schema loads, and the run stops at the unreachable datasource (P1001 at `127.0.0.1:1`). The checker's C3 found the same, and exit 0 with an absolute `GRANIVAN_DIFF_SCHEMA_DIR`. | `prep2/probe-0c2r/` (`out-spec-form.txt`, `err-spec-form.txt`, `err-prisma-diff.txt`, README.md); `prep2/check-0c2/probes.md` C3; `@prisma/config` 7.10.1 `dist/index.js`, `transformPathsInConfigToAbsolute` (about line 695) | high for 7.10.1 |
| F35 | **C2.** A failed `CREATE ROLE … PASSWORD '<plaintext>'` (duplicate name), with the default `log_statement = none` and `log_min_error_statement = error`, writes the statement and the plaintext password to the server log. | `prep2/check-0c2/probes.md` C2 (log under `prep2/check-0c2/pg/`) | high for 16.15 |
| F36 | **C1.** On a cluster where PUBLIC still holds CONNECT on `postgres` and `template1`, a role granted CONNECT on one database also connects to those two. 0c's bootstrap revokes that PUBLIC CONNECT (`0c-spec.md:403-415`, `:1485`), so the claim holds only after the bootstrap. | `prep2/check-0c2/probes.md` C1; `prep2/0c-spec.md` | high for 16.15; the bootstrapped case not probed |
| F37 | **P10.** `prisma generate` with the `prisma-client` generator, run in two different absolute directories, gives identical trees (`diff -r` empty), and a rerun gives the same bytes. Changing `alias String` to `String?` changes `internal/class.ts` and `models/Account.ts`. | `prep2/probe-0c2r/genA`, `genA-copy1`, `genB`, README.md | high for 7.10.1 |
| F38 | PG 18 B-tree indexes support skip scan: a multicolumn index can be used when the leading column has no condition, efficient when that column has few distinct values. | `https://www.postgresql.org/docs/18/indexes-multicolumn.html` (saved as `prep2/dl/check-0c2/indexes-multicolumn.html`) | high |
| F39 | "The combination of `queue: max` and `cancel-in-progress: true` is not allowed and will result in a workflow validation error." | `https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax` (`prep2/dl/gh-docs/syntax.txt:836-841`) | high |
| F40 | The setup action installs the pinned Node from `.nvmrc` (`action.yml:15-29`, added to `GITHUB_PATH` at line 29) and then runs `npm ci` (lines 30-33); in `ci.yml` checkout runs before setup (`ci.yml:31-46`). A `node` step that runs a repository `.ts` script must come after setup: before it, the runner's own Node runs, without the pinned version or the dependencies. | `.github/actions/setup/action.yml`, `.github/workflows/ci.yml` at 306a098 | high |
| F41 | `pg_event_trigger` is not one of the catalogs "physically shared across all databases"; an event trigger's name "must be unique within the database". | `https://www.postgresql.org/docs/18/catalogs-overview.html`, `…/sql-createeventtrigger.html` (saved under `prep2/dl/0c2r/`) | high |

The F14 sub-cases:

| Case | Result |
|---|---|
| A3 | `_prisma_migrations.checksum` equals `sha256sum migration.sql` |
| A4 | a CHECK, a trigger, a function and a REVOKE in the migration: `migrate diff --exit-code` exits 0 (invisible) |
| A5 | a `pgboss` schema with a table and an enum: exit 0 with no `schemas` list |
| A6 | the same, with `schemas = ["public"]`: exit 0 |
| A7 | a stray public table: exit 2, `DROP TABLE` |
| A8 | an enum reordered in the schema: exit 0 (invisible) |
| A9 | an enum member removed: exit 2 |
| A10 | a CHECK dropped in the database: exit 0 (invisible) |
| A11 | an index dropped in the database: exit 2 |
| A12 | `--from-migrations` with a shadow database works |
| A13-A15 | Prisma `migrate deploy` failure and edit behaviour; relevant only to TD16 |

**Not run:** anything on Postgres 18.7 (no Docker daemon, re-checked at 22:40 UTC); the real 0c
code, which does not exist yet; the GitHub ruleset API read (OQ-2 needs it). P9 and P10 ran with no
database: Postgres could not be started as a non-root user here, because the scratchpad's parent
directories are mode 0700 root, and changing them is outside `prep2/`.

## Checker findings rejected

All 22 findings were checked against the sources on 2026-12-09. Twenty were accepted in full and
fixed above. One was accepted in part, and one was accepted with a different fix. Three fixes the
checker offered as options were not taken; they are listed so the choice is visible.

- **Finding 7(c), "the role connects to more than one database": rejected as stated for the
  clusters 0c2 runs on.** The checker's probe C1 ran on a cluster that 0c's bootstrap had not
  touched, where PUBLIC still holds CONNECT on `postgres` and `template1`. 0c's bootstrap step 5
  revokes CONNECT and TEMPORARY on both from PUBLIC (`prep2/0c-spec.md:403-415`, `:1485`, and decision
  T32 at `:1900`). Every cluster the `migration-safety` job and the `test-ts` scratches use
  is bootstrapped by 0c first. So after the bootstrap the role reaches only its one database. The
  spec now says this with the condition and a **[0c]** mark (§2.2 step 3), and records C1 as F36
  for the unbootstrapped case. The rest of finding 7 (the loopback rule not in the contract,
  `pg_read_all_data` reaching `broker_account_number`, the missing §3.4 row) was accepted.
- **Finding 4, the fix "name the role with the `granivan_test_role_` prefix that role-grants
  ignores": rejected; the problem itself was accepted.** The 22:31 0c spec ignores no role prefix
  anywhere in its role-grants test (`prep2/0c-spec.md:1545-1554`, `:1983`, `:1989`), and its
  scratch roles hold no CONNECT. A prefix exception would also admit any role so named, whatever
  it holds. The spec uses an exact shape exception instead (§2.2 step 3, row 29, OQ-3).
- **Finding 1, the fix "resolve the paths with `import.meta.dirname`": replaced, not rejected.**
  P9 (F34) shows Prisma already resolves config paths against the config file's directory, so
  the config uses `'../../prisma/schema'` and `'../../prisma/migrations'`, and the caller passes
  absolute paths and sets `GRANIVAN_DIFF_SCHEMA_DIR` in the child env (§2.3c). The finding itself
  was accepted.
- **Finding 2, the option "move 0c's authority fixtures out of the `public` schema": left to 0c.**
  0c2 cannot edit 0c's fixtures. It no longer depends on them: the planted drift tests run on a
  migrations-only scratch (`withMigratedScratch`, §2.0, §3.3). Where 0c puts the fixtures is a
  coordination item (row 28, OQ-3), because they also affect 0c's own
  prisma-schema-matches-migrations test. Moving the planted tests out of `test-ts` was rejected:
  `scripts/ci/check-test-population.ts` (`ci.yml:74`) requires that job to run every git-listed
  test file (TD19).
- **Finding 3, the option "clone paper into a database named `…_live`": not taken.** T-D4 now
  reaches `MIGRATION_CHECK_WRONG_BINDING` by rewriting the binding row under the superuser with
  the append-only triggers disabled for the one statement (`ALTER TABLE database_binding DISABLE
  TRIGGER USER`, `prep2/0c-spec.md:910-916`), which tests the row check directly and needs no
  extra name rule. `MIGRATION_CHECK_WRONG_DATABASE` was removed, as the finding said: with
  `--database` validated against `TRADING_DATABASES` or the test-name rule before connecting, no
  path could reach it.

