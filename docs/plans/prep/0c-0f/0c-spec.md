# Step 0c design spec: database, the account seam and the test harness

Prepared 2026-12-09 against granivan `main` at `306a098` (read-only copy in
`/home/user/granivan-main-ro`), the Step 0c prompt (`docs/roadmap/phases/phase-00-foundation.md:929-1103`),
the accepted plan (`docs/plans/phase-0-plan.md` §5.3, `:265-333`), the owner rulings of
2026-12-09 (OD-54, OD-86 to OD-93, OD-32, OD-64(a)), the 0b2 draft spec
(`/tmp/claude-0/s/375971675767/scratchpad/prep/0b2-spec.md`) and the 0c registry facts draft
(`/tmp/claude-0/s/375971675767/scratchpad/prep/0c-registry-facts.md`).

Revised 21:10 UTC after a second round of probes and registry re-reads (header list below).

Revised again 22:40 UTC after the checker's 21 findings of 2026-12-09. I checked each against its
source and fixed in place every finding, or part of one, that held. Section 9 lists what I rejected,
with the evidence. The probes of this round are the last item of the list below, and their results
are the rows of 1.3 marked **rev**.

0a2 and 0b2 are not merged. Every place that leans on them says **depends on 0a2 as merged**
or **depends on 0b2 as merged**. The 0a2 design is read from plan §5.1 (repo-files helper in
`tests/helpers/`, `.secret-patterns`, the local ESLint plugin `eslint-rules/`, CLAUDE.md files).

Confidence key, as in the registry facts draft: **high** = read from the registry, a recomputed
hash, a source file or the vendor's own documentation, or observed in a probe I ran;
**medium** = one probe or an inference from code; **low** = not checked.

Probes I ran today (all under `/tmp/claude-0/s/375971675767/scratchpad/prep2/`, nothing written
anywhere else):

- `scripts-0c/probe1.sh`, `probe2.sh`, `probe3.sh` with `p2-bootstrap.sql` and `p2-migrate.sql`,
  against a throwaway **PostgreSQL 16.15** cluster (`/usr/lib/postgresql/16/bin`, data in
  `pgprobe-0c/`, port 55432, initdb `--auth-local=scram-sha-256 --auth-host=scram-sha-256`).
  PostgreSQL 18 is not installed and Docker has no daemon (`docker info`: "failed to connect to
  the docker API"), so **no probe ran on 18.7**. Where 18 differs (MAINTAIN privilege,
  `transaction_timeout`), the spec cites the 18 docs and marks the point unprobed.
- `scripts-0c/swc-import-meta.cjs` with the `@swc/core` 1.16.30 already installed in
  `/home/user/granivan/node_modules` (read, not modified).
- `scripts-0c-final/` and `pgprobe-0c-final/` (20:55-21:05 UTC): a fresh **PostgreSQL 16.15**
  cluster on port 55441 (initdb `--auth-local=scram-sha-256 --auth-host=scram-sha-256`; started
  inside a user namespace, `unshare -U --map-user=65534`, because the `nobody` account cannot
  reach the scratch directory and PostgreSQL refuses to run as root). It ran the five migrations of
  section 2 **verbatim** (`m1_hygiene.sql` … `m5_owner_command.sql`, one transaction per file) as
  `migrator_paper` and `migrator_live`, then the checks of 1.3 as `worker_paper`, `desk_paper`,
  `executor_paper` and `validator_paper`. The server log holds none of the passwords. Stopped
  after the run.
- `probe-0c-final/`: a copy of the registry draft's npm tree (`npm ci --ignore-scripts` of
  `prisma`, `@prisma/client`, `@prisma/adapter-pg` 7.10.1 and `pg` 8.23.1 with the `effect`
  override). `prisma validate` and `prisma generate --no-hints` over the five schema files of
  2.4b with a `prisma.config.ts` that holds **no datasource URL** and `PRISMA_SCHEMA_ENGINE_BINARY`
  naming the engine whose two hashes I recomputed (they equal the pins of section 5); `tsc` 6.0.3
  under the repository's `compilerOptions` over the generated client, a `client.ts` in the shape of
  2.1 and a repository; then `probe-runtime.ts`, the same client run under Node 26.14.0 against the
  16.15 cluster.
- Registry re-reads at 20:53 UTC (npm, PyPI, Docker Hub), section 5.
- Registry and documentation reads listed in section 5 and in place.
- `pgprobe-rev/` and `scripts-rev/` (22:05-22:40 UTC): a fresh **PostgreSQL 16.15** cluster on port
  55491 (same initdb flags, same user-namespace start), the five migrations of `scripts-0c-final/`
  re-run as `migrator_paper`; the login, SASL, database-ACL and reaper-listing probes of 1.3 (rows
  marked **rev**); `prisma migrate diff` from the `probe-0c-final/` tree (prisma 7.10.1 with the
  hashed engine) against that database, with the schema files as written and with the defaults of
  2.4b; and Jest 30.5.2 from `/home/user/granivan/node_modules` (run, not modified) over a scratch
  two-fixture project with `--rootDir`, `--config` and `--cacheDirectory` under
  `scripts-rev/jestpar/`. Still no PostgreSQL 18 and no Docker daemon.

---

## 1. Read-as-built checks

### 1.1 What the prompt tells the implementer to check (`phase-00:943-947`)

| Check | As built at `306a098` | Evidence | Reading |
|---|---|---|---|
| Money in `packages/core` and `py/core` (0b2) | **Absent.** `packages/core/src` holds `canonical-json`, `content-id`, `decimal-string`, `dev-model-budget`, `ed25519`, `json-parse`. `py/core/src/granivan_core` holds `canonical_json`, `content_id`, `decimal_string`, `generated`, `schema_base`. No `money` module in either. | `ls packages/core/src py/core/src/granivan_core` | **Stop gate** (plan §5.3 row 1). Depends on 0b2 as merged. The 0b2 draft defines `Money.ofMinor(currency, minor: bigint)`, `.minor`, and `MONEY_MAX_MINOR = 2n ** 63n - 1n` "PostgreSQL bigint" (`0b2-spec.md:480-489, read 20:47 version`). 0c's money rule (item 7) matches that bound. |
| Decimal-string grammar (0b) | Present: `packages/core/src/decimal-string.ts`, `py/core/src/granivan_core/decimal_string.py`. | `ls` above | Nothing in 0c reads it directly; the DB stores minor units, not decimal strings. |
| Repo-files helper (0a2) | At `tests/guards/lib/repo-files.ts` (20 lines: `REPO_ROOT`, `repoFiles()`, `readRepoFile()`). No `tests/helpers/` directory. | `ls tests/helpers` fails | Depends on 0a2 as merged (0a2 moves it to `tests/helpers/repo-files.ts`). Every 0c guard takes its population from that helper. |
| Strict-mock helper (0a2) | **Absent.** | no such file | Depends on 0a2 as merged. 0c needs it only for client-factory unit tests that must not reach a socket; those can be written without mocks (pure validation functions). |
| The "Read first" sources exist as cited | §3.1 `02-architecture.md:93`, §3.4 `:179`, §4.14 `:539`, §11 `:1241` (G1 `:1248`, G12 `:1288`, G35 `:1378`, G36 `:1380`, G37 `:1382`, G41 `:1410`), §13.6 `:1529`; `00-decisions.md` D1 `:34`, OD-54 `:206`, OD-88 `:240`, OD-89 `:241`, OD-91 `:243`; decision files `docs/decisions/OD-{54,88,91}.md` (no OD-89 file: open) | `grep -n` | Present. OD-89's Phase 0 part is ruled in its row: keep the column, write no LIVE row. |
| Outbound-socket guard allows loopback (0a) | Yes, host-only, any port. Node: `LOOPBACK = ['localhost', '127.0.0.1', '::1']` (`tests/setup/network-guard.ts:21`), extra hosts from `GRANIVAN_TEST_DB_HOST` (`:24-28`). Python: same set (`tests/py/netguard.py:17`), extra hosts (`:31-32`). | `grep -n` | Use a loopback-bound service port and **add nothing** to the allowance. The prompt's "and port" half cannot be met without tightening loopback, which would break later loopback fakes. This is a deviation from the prompt, not an owner-accepted default: plan §5.3 row 3 offered both readings and the owner ruled on neither. The PR records it as an adapt with this reason (T16). |

### 1.2 Other facts as built that shape the design

| Fact | Evidence | Effect on 0c |
|---|---|---|
| No `CLAUDE.md` at the repository root (only `docs/facts/07-system-2-claude.md` matches the name) | `git ls-files` | 0a2 creates the CLAUDE.md files; 0c adds `packages/db/CLAUDE.md` and a section in the root file. Depends on 0a2 as merged. |
| `test-py` runs setup with `npm-install: 'false'` | `.github/workflows/ci.yml:84` | 0c sets it to `'true'`: the bootstrap and template builder are Node scripts that need `pg` (section 6). |
| No `services:` block in any job; every job except the aggregate has `timeout-minutes: 10` | `ci.yml:30,54,66,79,93,106,122` (`required-checks` has 5 at `:136`) | 0c adds a Postgres service to `test-ts` and `test-py` only. |
| `test-ts` runs `npx jest --ci --json --outputFile=...` then the population check | `ci.yml:72` | Jest gains `globalSetup` / `globalTeardown`. |
| Setup action: Node from `.nvmrc` (26.14.0) sha256-checked, then `npm ci --no-audit`; "Every download is checked against a hash recorded in .github/toolchain/" | `.github/actions/setup/action.yml:1-37`; `.github/toolchain/{node.sha256,uv-requirements.txt}` | The Prisma schema engine joins as a third hashed download (section 6). |
| tsconfig `include: ["apps", "services", "packages", "tests", "scripts/ci"]`, `skipLibCheck: true`, `types: ["node", "jest"]` | `tsconfig.json:18-22` | Add `scripts/db` and `prisma.config.ts` to `include`. |
| Jest: `testMatch: ['**/*.test.ts']`, swc to CommonJS, `setupFiles` network guard, `setupFilesAfterEnv` quarantine, no `globalSetup` | `jest.config.mjs` (whole file) | Add `globalSetup`/`globalTeardown`. |
| `quarantine-runners.test.ts` spawns a child Jest with `--testMatch '**/tests/fixtures/quarantine/*.fixture.ts'` and the parent's environment | `tests/guards/quarantine-runners.test.ts:18-23` | The child would run the new `globalSetup`. It gets `GRANIVAN_DB_HARNESS=off` (section 2.9). A child that needs the harness gets the privileged environment from the tamper context only (2.9). |
| Test population: Jest = `*.test.ts` anywhere; pytest = `test_*.py` under `py/` or `tests/py/` only | `scripts/ci/lib/population.ts:6-7` | TS tamper tests live in `tests/tamper/`; Python tamper tests must live in `tests/py/tamper/` (plan Q5). |
| Workflow guards check action pins, vendor secrets, security gates, required checks; nothing checks `services.*.image` | `tests/guards/lib/workflows.ts:28-112` | 0c adds a service-image check (section 2.13). |
| Dockerfile guard: every `FROM` needs `@sha256:` and `--platform=linux/arm64` | `tests/guards/lib/docker-pins.ts:2,17-18` | The Postgres pin file carries both. |
| Dependabot docker entry watches `/py/{quant,broker_ibkr,broker_alpaca,collector,library}` and ignores python minor and major; the guard requires every docker entry to carry that python ignore | `.github/dependabot.yml:27-45`; `tests/guards/lib/dependabot.ts:43-51` | Add `/deploy/postgres` to the **existing** docker entry and a `postgres` major ignore there (section 2.13). A separate entry would fail `pythonMinorIgnoreProblems`. |
| Exact npm pins enforced over dependencies, devDependencies, optionalDependencies and overrides | `tests/guards/lib/npm-pins.ts` | Every new npm version is exact; workspace deps use `"0.0.0"`. |
| Root overrides `glob 15.0.3`, `minimatch 11.0.12` | `package.json:41-44` | Add `"effect": "3.22.6"` (section 5). |
| Python dev group: datamodel-code-generator, hypothesis, pip-audit, pytest, ruff | `pyproject.toml:7-14` | Add `asyncpg-stubs==0.32.0` here; `asyncpg==0.32.0` goes into `py/core`. |
| pytest `testpaths = ["py", "tests/py"]`, `pythonpath = ["tests/py"]`, importlib mode | `pyproject.toml:47-49` | `tests/py/helpers/` is importable as `helpers`. |
| Only `packages/core` has `"type": "module"`; `packages/ledger` has none | `packages/*/package.json` | `packages/db` gets `"type": "module"` like core. |
| `MONEY_NAME_WORDS` includes `rate` and `iv` | `tests/guards/lib/schema-mappability.ts:26` | The database money guard gets its own word set (section 2.11). |
| G51 money path: `services/executor`, `services/validator`, `packages/ledger`, `py/broker_*` | `tests/guards/lib/quarantine.ts:4` | `packages/db` is not on the list; see 8.2 (review at 0H with G42, plan Q10). |
| §10 layout has no row for `packages/db` or `prisma/`; `scripts/` is "CI and database helper scripts" | `docs/roadmap/02-architecture.md:1201-1239` | Add two rows (section 2.15). |
| §3.4 has fifteen rows (desk … licence_purge, migrator, library) | `02-architecture.md:179-196` | Per plan Q12: every trading-database role per binding; `library` out (OD-71). |
| §6.3.1: "A step that adds a code adds its row here"; tools off the order path keep codes in their own document | `02-architecture.md:820-827` | Section 2.14 splits the codes. |
| G42 soak-frozen list includes "the schema version" | `02-architecture.md:1414-1417` | Section 2.4 defines it. |
| Deferral marker `(deferral marker) YYYY-MM-DD`, a past date fails | `tests/guards/lib/deferrals.ts:3-15` | Used for the migrator-mount hardening item. |
| `scripts/ci/ci-wall-time.ts` exists (G50 timing record) | `ls scripts/ci` | Section 6 records durations with it. |

### 1.3 Facts read today that the prompt and plan did not have

| Fact | Source, date, confidence |
|---|---|
| A SCRAM verifier computed in Node (`pbkdf2Sync` sha256, 4096 iterations, 16-byte salt) and passed as `PASSWORD '<verifier>'` is stored byte-identical in `pg_authid.rolpassword`; the plaintext then authenticates; a wrong password gets `FATAL: password authentication failed`; no password gets `fe_sendauth: no password supplied`; re-setting the same verifier leaves `rolpassword` identical; the plaintext never appears in the server log. | `probe1.sh` on PG 16.15, 2026-12-09, high for 16. PG 18 docs, `sql-createrole`: "If the presented password string is already in MD5-encrypted or SCRAM-encrypted format, then it is stored as-is regardless of password_encryption" (https://www.postgresql.org/docs/18/sql-createrole.html, read 2026-12-09, high). |
| `CREATE DATABASE … TEMPLATE` copies table, column and function grants, but not the database-level ACL: the clone's `datacl` is NULL (PUBLIC has CONNECT and TEMPORARY), so `worker_live` could connect to a clone of the paper template. | `probe2.sh` (16.15), high. PG 18 docs `sql-createdatabase`: "database-level permissions (set via GRANT) are not copied from the template database"; `manage-ag-templatedbs` same (read 2026-12-09, high). |
| PUBLIC gets CONNECT and TEMPORARY on every new database by default. | PG 18 docs `ddl-priv` (read 2026-12-09, high). |
| A database owner (non-superuser) can `REVOKE ALL ON SCHEMA public FROM PUBLIC` and create tables there; after that, an app role gets 42501 on `CREATE FUNCTION public.f()`; after `REVOKE TEMPORARY`, 42501 on `CREATE TEMP TABLE` and on `CREATE FUNCTION pg_temp.f()`; `CREATE SCHEMA` gets 42501 on the database. | `probe2.sh` (16.15), high. |
| Column grants: `SELECT *` on `account` by a role with column SELECT on three columns fails 42501 "permission denied for table account"; naming the three columns works. | `probe2.sh` (16.15), high. |
| `INSERT … RETURNING` by a role with INSERT and no SELECT fails 42501. | `probe2.sh` (16.15), high. |
| A foreign key from `owner_command.account_id` to `account` needs no REFERENCES or table SELECT for the inserting role (the check runs with the owner's rights). | `probe2.sh`: `desk_paper` inserted with an account id while holding only column SELECT, high (16.15). |
| Row triggers `BEFORE UPDATE OR DELETE` and a statement trigger `BEFORE TRUNCATE` fire for the table owner; `TRUNCATE account CASCADE` fires the `BEFORE TRUNCATE` trigger of `owner_command`. An app role without the privilege gets 42501 before any trigger runs. | `probe2.sh` (16.15), high. PG 18 docs `sql-createtrigger`: TRUNCATE triggers are FOR EACH STATEMENT only (high). |
| **The table owner can `ALTER TABLE … DISABLE TRIGGER` and then delete.** | `probe2.sh` (16.15), inside a rolled-back transaction, high. PG 18 docs `sql-altertable`: "You must own the table to use ALTER TABLE" (high). |
| A trigger function with EXECUTE revoked from PUBLIC still fires for an inserting role without EXECUTE. | `probe3.sh` (16.15), high. |
| `has_table_privilege` accepts `MAINTAIN` on 18 (list: SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN); PG 16 rejects it (`22023`). | PG 18 docs `functions-info` (read 2026-12-09, high); `probe3.sh` (16.15, high). |
| `transaction_timeout` (PG 17+) "Terminate any session that spans longer than the specified amount of time in a transaction … applies both to explicit transactions … and to an implicitly started transaction corresponding to a single statement". | PG 18 docs `runtime-config-client` (read 2026-12-09, high). Not probed (16 lacks it). |
| `gen_random_uuid()` and `uuidv4()` generate version 4 UUIDs on 18. | PG 18 docs `functions-uuid` (read 2026-12-09, high). |
| COMMENT on a database is a shared object: visible from every database in the cluster. Not copied by TEMPLATE. | PG 18 docs `sql-comment` (high); plan §5.3 row "TEMPLATE copies neither … its COMMENT" (not probed). |
| `@swc/core` 1.16.30 under the repo's Jest options (`module.type: 'commonjs'`) rewrites `import.meta.url` to `require("url").pathToFileURL(__filename).toString()`. The generated Prisma client starts with `globalThis['__dirname'] = path.dirname(fileURLToPath(import.meta.url))`. So Jest can load the generated ESM client. | `swc-import-meta.cjs` (transform only, not executed under Jest), high for the transform; the generated-client line read from `prep/probe-0c-src/prisma/generated/client/client.ts:16` (high). |
| `@prisma/engines@7.10.1` has `postinstall`, which calls `@prisma/fetch-engine` `download()` with `failSilent: true`; `prisma@7.10.1` has `preinstall` (a Node version check). Download is skipped when `PRISMA_SCHEMA_ENGINE_BINARY` names an existing file (`shouldDownload = isSupported && !job.envVarPath && …`); a set-but-missing path throws inside the silent download. | `npm view … scripts` and the unpacked tarballs `dl/0c-pack/{engines,prisma,fetch}` (`fetch/package/dist/chunk-XNR2KDTK.js:101-121`, `chunk-LIEVRGSH.js:2315-2330`), 2026-12-09, high (code read, not run). |
| The `prisma-client` generator reads `generatedFileExtension`, `importFileExtension` and `moduleFormat`. | `dl/0c-pack/prisma/package/build/cli.js` (grep), high for the names. |
| GitHub Actions: the `github` context is available in `jobs.<job_id>.services.<service_id>.env.<env_id>`; `--network` is not supported in service `options`. | https://docs.github.com/en/actions/reference/workflows-and-actions/contexts and …/workflow-syntax, read 2026-12-09, high. Whether `ports: ['127.0.0.1:5432:5432']` binds to loopback only is not stated there: **low**, check on the first CI run. |
| `prisma validate` and `prisma generate` need no datasource URL. Both passed with `prisma.config.ts` = `export default { schema: 'prisma/schema', migrations: { path: 'prisma/migrations' } }`, `DATABASE_URL` unset, and `PRISMA_SCHEMA_ENGINE_BINARY` naming the hash-checked engine ("Generated Prisma Client (7.10.1) … in 28ms"). | `probe-0c-final/`, 2026-12-09, high |
| The generated client for the schema of 2.4b (four models, one relation, `@db.Uuid`, `@db.Timestamptz(6)`), a `client.ts` in the shape of 2.1 (`PrismaPg` with `password` as a function, `lock_timeout`, `options`, `application_name`; `transactionOptions` with `isolationLevel`) and a repository using `tx.$executeRaw` type-check with 0 errors under the repository's `compilerOptions` (`types: ["node"]`). Every generated file starts with `// @ts-nocheck`, imports with `.ts` extensions and declares no `enum` and no `namespace`. | `probe-0c-final/`, tsc 6.0.3, high for this schema |
| A query the database refuses surfaces through Prisma as `PrismaClientKnownRequestError`, `code` `P2039` for a model query and `P2010` for a raw query. The SQLSTATE is at `meta.driverAdapterError.cause.originalCode` (`'42501'`) and the PostgreSQL message at `meta.driverAdapterError.cause.originalMessage`. | `probe-runtime.ts` on 16.15, high |
| As `worker_paper` (column SELECT only): `account.findMany({ select: { alias, binding } })` returns the seeded row; `account.findMany()` with no select fails `42501`. As `desk_paper`: a `$executeRaw` INSERT inside `$transaction` returns 1; `ownerCommand.create` and `ownerCommand.createMany` fail `42501` (the model makes `receivedAt` and `bodyHash` required, so both must name the database-set columns); a `$executeRaw` UPDATE fails `42501`. As `executor_paper`: the rows read back (this probe ran the 21:10 draft's grants; this revision grants `executor` no SELECT on `owner_command` until 1g, 2.5). | same, high |
| The five migrations of 2.4 to 2.6 run unchanged on 16.15. `body_hash` for the body `{"a":1}` is `7272ff74fd5d16703119cee47b64476902603d87c76e7dabed26d6547688a2a8`, which equals `sha256("granivan.owner-command/1" ‖ 0x00 ‖ "{\"a\":1}")`, the `contentId` of `packages/core/src/content-id.ts:47-51`; the domain matches `CONTENT_ID_DOMAIN_RE` (`:23`). The owner's `TRUNCATE account CASCADE` fails `APPEND_ONLY_VIOLATION` on `owner_command`. A LIVE insert into the paper database fails `ACCOUNT_BINDING_MISMATCH` with DETAIL `row binding LIVE, database binding PAPER`. | `scripts-0c-final/m*.sql`; `python3 -I` hashlib; high |
| Docker Hub, 20:53 UTC: `HEAD …/library/postgres/manifests/18.7-trixie` returned `docker-content-digest: sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328`, content type OCI index. The next three requests were refused `TOOMANYREQUESTS` (anonymous pull limit), so no 18.7 image was pulled and the platform digests rest on the registry draft (read 19:04-19:20 UTC). | `curl -I` with an anonymous token, high for the index digest |
| **rev.** A NOLOGIN group role with no password (`desk`), offered a password, is refused `28P01` "password authentication failed for user \"desk\""; the server log adds `User "desk" has no password assigned`. PostgreSQL checks the password before `rolcanlogin`, so `28000` is never reached for a role without a password. | `scripts-rev/auth.cjs` with `pg` 8.23.1 and `psql`, on 16.15; `pgprobe-rev/log`; high for 16.15, not probed on 18.7 |
| **rev.** A raw StartupMessage for `desk_paper` gets `AuthenticationSASL` (`R`, code 10) naming only `SCRAM-SHA-256`. A `pg.Client` with no password, or with `''`, fails with `SASL: SCRAM-SERVER-FIRST-MESSAGE: client password must be a string` (no `code`), raised after the server's SASL request; `psql -w` with no password: `fe_sendauth: no password supplied`. `pg_hba_file_rules` of this cluster: six lines, all `scram-sha-256`. | `scripts-rev/sasl.cjs`, `scripts-rev/auth.cjs`, `psql`, on 16.15, high |
| **rev.** Default database ACLs: `postgres` has `datacl` NULL (PUBLIC holds CONNECT and TEMPORARY); `template1` has `{=c/postgres,postgres=CTc/postgres}` (PUBLIC CONNECT only). As `desk_paper`: in `postgres`, `CREATE TEMP TABLE` and `CREATE FUNCTION pg_temp.f()` succeed, `CREATE TABLE public.t2` fails `permission denied for schema public`, `CREATE SCHEMA` fails; in `template1`, CONNECT works and TEMP is refused. After `REVOKE CONNECT, TEMPORARY ON DATABASE postgres FROM PUBLIC` and the same on `template1`, `desk_paper` is refused "User does not have CONNECT privilege" on both; the superuser still connects, and `CREATE DATABASE` (default template `template1`) still works. | `psql` on 16.15, high |
| **rev.** A listing query that casts each database COMMENT to `jsonb` fails as a whole (`invalid input syntax for type json`) when one `granivan_test_*` database carries a comment that is not JSON. Selecting the raw comment with `clock_timestamp()` and the connection count casts nothing and lists every row. `pg_input_is_valid` exists on 16. `SHOW max_connections`, `superuser_reserved_connections`, `reserved_connections` work for an application role: 100, 3, 0. | `psql` on 16.15, high |
| **rev.** Jest 30.5.2 `shouldRunInBand` (`@jest/core/build/index.js:3624-3659`): `SLOW_TEST_TIME = 1000`; in band when `workerIdleMemoryLimit === undefined` and (one worker, one test, or at most 20 tests with cached timings that are all under 1000 ms). Two fixtures that wait for each other: run 1 with an empty cache used two workers and passed; run 2 with the same cache ran both on worker 1 and the first timed out; with `--workerIdleMemoryLimit=1GB`, three runs with one cache all used two workers and passed. `--workerIdleMemoryLimit` is not a declared jest-cli option, but `setFromArgv` passes unknown argv keys into the config (`jest-config/build/index.js:2648-2690`), and the runs show it takes effect. | code read and `scripts-rev/jestpar/` runs, high for 30.5.2 |
| **rev.** `prisma migrate diff --from-config-datasource --to-schema prisma/schema --script` against a database built by the five migrations: with the schema files of the 21:10 draft it printed `ALTER TABLE "account" ALTER COLUMN "created_at" DROP DEFAULT`, the same for `database_binding.set_at`, and `DROP DEFAULT` on `granivan_migration.applied_at` and `applied_by`; with `@default(dbgenerated("clock_timestamp()"))` on the three timestamps and `@default(dbgenerated("CURRENT_USER"))` on `appliedBy` it printed `-- This is an empty migration.`, and `--exit-code` returned 0. `prisma validate` passed. `migrate diff --help` (7.10.1) lists `--config` and `--exit-code` ("Empty: 0, Error: 1, Not empty: 2"). A copy of the fixed schema with the default removed from `Account.createdAt` printed one `DROP DEFAULT` and `--exit-code` returned 2. | `scripts-rev/drift/`, `scripts-rev/drift-planted/`, prisma 7.10.1, high |

---

## 2. Design

### 2.0 Layout (per §10, with the two new rows of 2.15)

```
prisma.config.ts                          Prisma CLI config (schema folder, migrations path; no URL)
prisma/schema/base.prisma                 generator and datasource only
prisma/schema/database-binding.prisma     DatabaseBinding
prisma/schema/account.prisma              Account
prisma/schema/owner-command.prisma        OwnerCommand
prisma/schema/migration-history.prisma    GranivanMigration (the runner's table)
prisma/migrations/migration_lock.toml
prisma/migrations/<ts>_schema_hygiene/migration.sql
prisma/migrations/<ts>_append_only_helper/migration.sql
prisma/migrations/<ts>_database_binding/migration.sql
prisma/migrations/<ts>_account/migration.sql
prisma/migrations/<ts>_owner_command/migration.sql
packages/db/package.json                  @granivan/db, "type": "module"
packages/db/CLAUDE.md
packages/db/src/index.ts
packages/db/src/roles.ts                  role bases, bindings, names, database list
packages/db/src/errors.ts                 codes and error classes
packages/db/src/password-file.ts
packages/db/src/client.ts                 createDbClient, DbClient, Tx
packages/db/src/account-id.ts             AccountId brand
packages/db/src/grants.ts                 the grant manifest
packages/db/src/migrate/files.ts          list and hash migration files
packages/db/src/migrate/runner.ts         applyMigrations
packages/db/src/migrate/schema-version.ts
packages/db/src/repositories/account.ts
packages/db/src/repositories/owner-command.ts
packages/db/src/generated/                gitignored Prisma client output
scripts/db/package.json                   {"private": true, "type": "module"}
scripts/db/bootstrap-roles.ts             CLI
scripts/db/migrate.ts                     CLI
scripts/db/reap-test-databases.ts         CLI
scripts/db/test-databases.ts              CLI used by the pytest fixture
scripts/db/fetch-schema-engine.ts         developer helper: hashed engine download for the Mac
scripts/db/lib/{args,scram,superuser,bootstrap,database-acl,test-databases,reaper}.ts
deploy/postgres/Dockerfile                the one pinned image reference
.github/toolchain/prisma-engines.commit
.github/toolchain/prisma-schema-engine.sha256
tests/setup/db-global-setup.ts, tests/setup/db-global-teardown.ts
tests/helpers/db/{index,harness,run-marker,tamper-path}.ts      non-privileged
tests/helpers/db/{privileged,tamper}.ts                         privileged (confined by guard; tamper.ts
                                                                exports withSuperuserForTamperTest only)
tests/helpers/prisma-schema-models.ts     parser, ported (needs tests/helpers from 0a2)
tests/fixtures/db/authority-fixtures.sql, tests/fixtures/db/seed-paper.sql
tests/fixtures/db-parallel/{a,b}.fixture.ts
tests/fixtures/privileged-db/*            planted files for the harness guard
tests/fixtures/prisma-schema/*            planted schemas for the schema guards
tests/fixtures/migrations-planted/*       planted migrations for the authority-grant guard
tests/fixtures/repositories-planted/*     planted repository files for the repository guard
tests/db/*.test.ts                        real-Postgres tests as application roles
tests/tamper/*.test.ts                    superuser and migrator tests (TS)
tests/guards/*.test.ts, tests/guards/lib/*.ts
py/core/src/granivan_core/testing/{__init__,postgres}.py
tests/py/helpers/tamper.py                superuser helper (the privileged values come from a root conftest.py fixture, 2.10)
tests/py/db/test_*.py, tests/py/tamper/test_*.py, tests/py/test_privileged_db_confined.py
docs/implementation-notes/<date>-database-account-seam-harness.md
```

The `tests/db/` directory is a technical default: it groups tests that need the database and
names them for their invariant (G35).

### 2.1 Item 1: pinned Postgres, service, client factory, Prisma, forward-only migrations

**Image pin.** `deploy/postgres/Dockerfile`:

```dockerfile
# The one pinned Postgres image. ci.yml's service images must equal this reference
# (tests/guards/postgres-image-pinned-once.test.ts). Dependabot watches this directory.
FROM --platform=linux/arm64 postgres:18.7-trixie@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328
```

The digest is the multi-arch index (amd64 runners pull `sha256:32f5fdbf…bce3`, the arm64 host
`sha256:a86f3436…3b5a`). `--platform=linux/arm64` satisfies `docker-pins.ts:18`; the CI service
uses the index reference without a platform.

**Service in CI.** Section 6. Superuser password: `ci-${{ github.run_id }}-${{ github.run_attempt }}`
(per run, never a committed literal; the database is reachable only from the runner's loopback for
the job's life). `POSTGRES_INITDB_ARGS: --auth-local=scram-sha-256 --auth-host=scram-sha-256`
closes the image's default `trust` on socket and loopback (registry facts §1).

**Network guard.** Unchanged. The service is reached at `127.0.0.1`, which both guards already
allow. `GRANIVAN_TEST_DB_HOST` stays unset.

**Client factory** (`packages/db/src/client.ts`). No module-level client (D1: no singletons). All
options required (G12: a missing limit refuses; nothing falls back to a value in code).

```ts
export type Binding = 'paper' | 'live';

export interface DbClientOptions {
  readonly host: string;
  readonly port: number;                 // 1..65535
  readonly database: string;             // granivan_<binding>, or a test name ending _<binding>[_w<n>]
  readonly role: string;                 // a LOGIN role <base>_<binding>; never migrator_* or a superuser
  readonly passwordFile: string;         // absolute path; read at each connect, never cached in a URL
  readonly binding: Binding;
  readonly applicationName: string;      // ^[a-z][a-z0-9-]{0,62}$
  readonly poolSize: number;             // integer 1..32 -> pg Pool `max`
  readonly connectTimeoutMs: number;     // integer 100..60000 -> pg `connectionTimeoutMillis` AND Prisma `maxWait`
  readonly lockWaitTimeoutMs: number;    // integer 1..60000, < transactionTimeoutMs -> server `lock_timeout`
  readonly transactionTimeoutMs: number; // integer 100..300000 -> Prisma `timeout`; server `transaction_timeout` = this + 1000
}

declare const txBrand: unique symbol;
export type Tx = Prisma.TransactionClient & { readonly [txBrand]: true };

export interface DbClient {
  readonly binding: Binding;
  readonly role: string;
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;  // ReadCommitted, stated explicitly
  close(): Promise<void>;
}

export function parseDbClientOptions(input: unknown): DbClientOptions;   // strict Zod; DB_CLIENT_CONFIG_INVALID
export function createDbClient(options: DbClientOptions): DbClient;     // validates again; no I/O
```

Wiring: `new PrismaPg({ host, port, database, user: role, password: () => readPasswordFile(passwordFile),
max: poolSize, connectionTimeoutMillis: connectTimeoutMs, lock_timeout: lockWaitTimeoutMs,
options: '-c transaction_timeout=' + (transactionTimeoutMs + 1000), application_name })` and
`new PrismaClient({ adapter, transactionOptions: { maxWait: connectTimeoutMs, timeout: transactionTimeoutMs, isolationLevel: 'ReadCommitted' } })`.
`PrismaPg` takes `pg.Pool | pg.PoolConfig | string` (`@prisma/adapter-pg@7.10.1` `dist/index.d.ts:42`);
`password?: string | (() => string | Promise<string>)`, `lock_timeout?: number`, `options?: string`,
`connectionTimeoutMillis`, `max` are in `@types/pg@8.23.1` `pg/index.d.ts:12-62` (read today, high).

Rules the factory enforces (all `DB_CLIENT_CONFIG_INVALID` **(new)**, message names the field):
`role` must match `^[a-z_]+_(paper|live)$` with the suffix equal to `binding`, and must not start
with `migrator_`; `database` must equal `granivan_<binding>` or match
`^granivan_test_[tc]_[0-9a-f]{12}_<binding>(_w[0-9]{1,2})?$`; `lockWaitTimeoutMs < transactionTimeoutMs`;
`connectionTimeoutMillis = maxWait = connectTimeoutMs` (inflect's invariant
`connectionTimeoutMillis >= maxWait`, `concurrency-limits.ts`, held as equality so neither preempts
the other). The connection check that `database_binding` agrees is 0e's (plan §5.7), made
possible here by the SELECT grant of 2.4.

`readPasswordFile(path): string` (`password-file.ts`): `DB_PASSWORD_FILE_INVALID` **(new)** when the
path is not absolute, the file is missing, not a regular file, group- or world-readable
(`mode & 0o077`), empty, longer than 256 bytes, or contains a newline or NUL. Read synchronously at
each connection. The password never enters a URL, an argv or a log line (OD-91).

**Side writes.** Every repository write method takes `Tx`, which only `DbClient.transaction` makes,
so a side write is on the caller's transaction by type. `packages/db` exposes no API that opens a
second connection while a `Tx` is live: the root `PrismaClient` is private to `client.ts`.

**Prisma.** `prisma/schema/base.prisma`:

```prisma
generator client {
  provider               = "prisma-client"
  output                 = "../../packages/db/src/generated/prisma"
  moduleFormat           = "esm"
  importFileExtension    = "ts"
  generatedFileExtension = "ts"
}

datasource db {
  provider = "postgresql"
}
```

`prisma.config.ts` (root), the probed form: `export default { schema: 'prisma/schema', migrations: { path: 'prisma/migrations' } };`.
No datasource URL and no import: `validate` and `generate` pass without one (1.3, high). Do not
add `prisma7.config.ts` or any other config candidate, which would take precedence (registry facts
§2 and §5 "Config guard", high); the guard of 2.11 holds it.

**Forward-only migrations, explicit command, no migrate on start.** `prisma/migrations/<YYYYMMDDHHMMSS>_<name>/migration.sql`,
written once. The **runner is Inflect-free and Prisma-free**: `packages/db/src/migrate/runner.ts`
applies the SQL files itself over `pg` (8.2 T1; **settled by OD-94 on 2026-12-10**, formerly 8.1 item 1: it is not among
the owner-accepted defaults and it changes 0c2's prompt, so it needs a roadmap ruling before 0c ships). Prisma's CLI is used only to
generate the client and, on a developer machine, to draft DDL (`prisma migrate diff` against a
throwaway local shadow database). A guard refuses `prisma migrate deploy|dev|reset|resolve` and
`prisma db push|execute` in every `package.json` script and workflow (2.13). No package has a start
script that migrates; the guard also refuses `applyMigrations` imports outside `scripts/db/` and
`tests/setup/` and `tests/tamper/`.

```ts
export interface MigrationFile { readonly name: string; readonly sha256: string; readonly sql: string }
export function listMigrations(dir: string): MigrationFile[];   // sorted; MIGRATION_NAME_INVALID
export interface AppliedMigration { readonly name: string; readonly sha256: string }
export interface MigrateResult { readonly applied: readonly string[]; readonly alreadyApplied: number; readonly schemaVersion: string }
export async function applyMigrations(conn: pg.Client, files: readonly MigrationFile[]): Promise<MigrateResult>;
```

`applyMigrations`, on a connection authenticated as `migrator_<binding>`:
1. `SELECT pg_advisory_lock(hashtext('granivan_migration'))` (session lock; released in `finally`).
2. `CREATE TABLE IF NOT EXISTS granivan_migration (name text PRIMARY KEY, sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'), applied_at timestamptz NOT NULL DEFAULT clock_timestamp(), applied_by text NOT NULL DEFAULT current_user)`.
3. Compare with disk. Refuse **(all new)**: `MIGRATION_MISSING` (an applied name has no file),
   `MIGRATION_EDITED` (sha256 differs), `MIGRATION_OUT_OF_ORDER` (an unapplied file sorts before
   the newest applied one). Nothing is applied when any refusal fires.
4. For each unapplied file in order: `BEGIN`; the file's SQL as one simple-protocol query;
   `INSERT INTO granivan_migration (name, sha256)`; `COMMIT`. A failure rolls back that file and
   stops with `MIGRATION_FAILED` **(new)**, naming the file and the SQLSTATE.
5. Return the result with the schema version (2.4).

File names must match `^\d{14}_[a-z0-9_]+$` (`MIGRATION_NAME_INVALID`, **new**). The SHA-256 is over
the file bytes. 0c2 ports inflect's failed-migration and applied-drift checks against
`granivan_migration` instead of `_prisma_migrations` (8.2 T1). If 8.1 item 1 is ruled the other way,
`scripts/db/migrate.ts` runs `prisma migrate deploy` after the same argument checks and
`granivan_migration` is not built; the migration files, the schema files and every other part of this
spec stay as they are.

### 2.2 Item 2: two databases, the live flag, OD-54(a)

`scripts/db/migrate.ts`:

```
node scripts/db/migrate.ts --binding paper|live [--i-am-applying-a-promoted-manifest]
    --host <h> --port <p> --secrets-dir <dir> [--database <name>]
```

Order of checks, each before the next step:
1. Parse arguments (`MIGRATE_ARGS_INVALID`, **new**: unknown flag, missing value, a password or
   URL given as an argument).
2. `--binding live` without `--i-am-applying-a-promoted-manifest` → `LIVE_MIGRATION_NOT_ALLOWED`,
   exit 2, **before** the secrets directory is read or a socket opened.
3. `--database` defaults to `granivan_<binding>`; any other value must be a test name ending in
   `_<binding>` (`MIGRATE_DATABASE_NAME_REFUSED`, **new**). The flag on a paper run is refused
   (`MIGRATE_ARGS_INVALID`) so it never becomes a habit.
4. Read `<secrets-dir>/db-migrator-<binding>` (the name comes from `secretFileName('migrator', b)`;
   `DB_PASSWORD_FILE_INVALID`), connect as `migrator_<binding>`, run `applyMigrations`, print the
   result as one JSON line (names and counts, no secret).

The command takes the secrets directory, not a file path, so the CI steps that migrate the real
databases (section 6) and the updater's later call name a directory and never the migrator's file:
the guard of 2.11 refuses `db-migrator-` in any file outside the database tools, `ci.yml` included.

Step 7d replaces the flag with the promoted-manifest check (G31, G41). OD-54(a) needs only a
different `--host`/`--port` per binding: no code reads "same cluster".

### 2.3 Item 3: roles and the bootstrap

**Names** (`packages/db/src/roles.ts`, the one source for TS; Python receives the list from the
template builder's JSON, 2.10):

```ts
export const BINDINGS = ['paper', 'live'] as const;
export const ROLE_BASES = ['desk', 'worker', 'validator', 'validator_review', 'executor', 'model_read',
  'notifier', 'registrar', 'updater', 'collector', 'heartbeat', 'backtest', 'licence_purge'] as const;
export type RoleBase = (typeof ROLE_BASES)[number];
export const loginRole = (base: RoleBase, b: Binding): string => `${base}_${b}`;
export const migratorRole = (b: Binding): string => `migrator_${b}`;
export const secretFileName = (base: RoleBase | 'migrator', b: Binding): string => `db-${base}-${b}`;
export const TRADING_DATABASES = [{ name: 'granivan_paper', binding: 'paper' }, { name: 'granivan_live', binding: 'live' }] as const;
```

Per plan Q12: the nine base names of the prompt plus `collector`, `heartbeat`, `backtest`,
`licence_purge`; `library` is out (OD-71). Per plan §5.3 "Migrator naming": `migrator_paper` and
`migrator_live`, not one `granivan_migrator` (adapt, said in the PR).

**Shape in the cluster.**
- 13 group roles, `NOLOGIN`, named by the bare base (`desk`, …). Migrations grant to them, so one
  migration set serves both databases (plan §5.3 row "Migrations grant to `<base>_<binding>`").
- 26 LOGIN roles `<base>_<binding>`, each `IN ROLE <base>`, `INHERIT`, password `SCRAM-SHA-256`.
- 2 LOGIN roles `migrator_paper`, `migrator_live`, member of nothing, owner of its database.
- Every role: `NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`.
- Per database: `REVOKE CONNECT, TEMPORARY ON DATABASE <db> FROM PUBLIC`; `GRANT CONNECT ON DATABASE <db>`
  to the 13 LOGIN roles of its binding only. A group role gets no CONNECT (it cannot log in, and a
  grant to `desk` would let `desk_live` into the paper database). The migrator connects as owner.

**`scripts/db/lib/database-acl.ts`** (the one ACL definition, used by the bootstrap and the harness):

```ts
export function databaseAclStatements(database: string, binding: Binding): string[];
// [ REVOKE CONNECT, TEMPORARY ON DATABASE "<db>" FROM PUBLIC,
//   GRANT CONNECT ON DATABASE "<db>" TO "desk_<b>", … 13 roles ]
export function maintenanceDatabaseAclStatements(): string[];
// [ REVOKE CONNECT, TEMPORARY ON DATABASE "postgres" FROM PUBLIC,
//   REVOKE CONNECT, TEMPORARY ON DATABASE "template1" FROM PUBLIC ]
```

Identifiers are quoted with a local `quoteIdent` that refuses anything outside `^[a-z][a-z0-9_]{0,62}$`.

**Bootstrap** `scripts/db/bootstrap-roles.ts`:

```
node scripts/db/bootstrap-roles.ts --binding paper|live|both --host <h> --port <p>
    --superuser <name> --superuser-password-file <path> --secrets-dir <dir>
```

Run once per cluster as the cluster superuser. OD-54 (one cluster): `--binding both`. OD-54(a):
once per cluster with its binding. It iterates `TRADING_DATABASES` filtered by binding (plan §5.3:
"a declared list of databases"; `granivan_authority` and the library database add entries later).

Two phases. **Plan** reads everything and decides; **apply** acts only when the plan is clean.

Plan (no writes):
- Connect as the superuser; `SELECT rolsuper FROM pg_roles WHERE rolname = current_user` must be
  true, else `BOOTSTRAP_REQUIRES_SUPERUSER` **(new)**.
- `--secrets-dir` must exist, be a directory owned by the current user with mode `0700`, else
  `BOOTSTRAP_SECRETS_DIR_UNSAFE` **(new)**.
- For each expected role: read `pg_authid` (attributes, `rolpassword`) and `pg_auth_members`.
  - Role exists with unexpected attributes or membership → `BOOTSTRAP_ROLE_UNEXPECTED` **(new)**.
    Membership is compared in both directions and with no exception: the roles it is a member of,
    and the roles that are members of it, must equal the expected sets (a group's members are
    exactly its two LOGIN roles; a LOGIN role is a member of its group only; a migrator is a member
    of nothing and has no members). No name prefix is ignored, so a role planted into a group by
    hand is found. Tests that plant roles therefore never add an edge that touches an expected role
    (3.2, 3.3).
  - LOGIN role exists, its file is missing → `BOOTSTRAP_SECRET_FILE_MISSING` **(new)**.
  - LOGIN role exists, file present, `scramVerifies(filePassword, rolpassword)` is false (or
    `rolpassword` is not a SCRAM verifier) → `BOOTSTRAP_PASSWORD_MISMATCH` **(new)**.
  - LOGIN role missing, file present → plan "create role with the verifier of the file's password".
  - Both missing → plan "generate a password, write the file, create the role".
- For each database on the list: exists with another owner → `BOOTSTRAP_DATABASE_UNEXPECTED` **(new)**;
  missing → plan `CREATE DATABASE`.
- Any refusal stops here with every problem printed (role and file names only) and exit 1.

Apply:
1. Write new secret files first: `open(path, O_CREAT | O_EXCL | O_WRONLY, 0o400)`, write the
   password, no newline, `fsync`, then `fsync` the directory. A crash after this leaves a file
   without a role, which the next run completes from the file.
2. One transaction: `CREATE ROLE` for groups, migrators and LOGIN roles, each
   `PASSWORD '<SCRAM verifier>'` computed client-side, so the plaintext never reaches the server or
   its log. `GRANT <group> TO <login>` where missing.
3. Per missing database (outside a transaction, as PostgreSQL requires): `CREATE DATABASE "<db>" OWNER "migrator_<b>"`.
4. Per database: the `databaseAclStatements` (idempotent).
5. The maintenance databases: `maintenanceDatabaseAclStatements()` (idempotent). Without it every
   application role can connect to `postgres` and create temporary tables and `pg_temp` functions
   there, objects in a schema of the cluster (probed, 1.3 rev); `template1` admits CONNECT only.
   The superuser keeps both, and `CREATE DATABASE` from `template1` still works (probed). `template0`
   has `datallowconn = false`. A later database on the list gets `databaseAclStatements`; any other
   database in the cluster is not the bootstrap's (the harness applies the same ACL to its own).
6. Print a JSON summary (role names created, files written, databases created; no values).

A second run with the same directory plans nothing and changes nothing: no `ALTER ROLE` is ever
issued for an existing role, no file is opened for writing.

**Passwords** (`scripts/db/lib/scram.ts`):

```ts
export function generatePassword(): string;   // randomBytes(32).toString('base64url'): 43 chars, SASLprep-neutral
export function scramVerifier(password: string, salt?: Uint8Array, iterations?: number): string;
// 'SCRAM-SHA-256$' + iterations + ':' + b64(salt) + '$' + b64(StoredKey) + ':' + b64(ServerKey); default 16-byte random salt, 4096 iterations
export function parseScramVerifier(v: string): { iterations: number; salt: Uint8Array; storedKey: Uint8Array; serverKey: Uint8Array } | null;
export function scramVerifies(password: string, verifier: string): boolean;   // recompute StoredKey and ServerKey; timingSafeEqual
```

The format and stored-as-is behaviour were probed (1.3). Base64url output contains only
`[A-Za-z0-9_-]`, so SASLprep is the identity and the verifier matches what libpq and `pg` compute.

**CI** generates the files per run into `$RUNNER_TEMP/db-secrets` (mode 0700) through the same
bootstrap; nothing is committed (OD-91).

**Secret file names.** `db-<base>-<binding>` with `<base>` exactly as in the role name, underscores
kept (`db-validator_review-paper`, `db-model_read-live`, `db-licence_purge-paper`), and
`db-migrator-paper`, `db-migrator-live`. So a file maps one to one to its role (`<base>_<binding>`),
there is no second spelling, and the binding is the last `-`-separated token, which is how 0e's
whole-token rule reads a secret name (`phase-00:1578-1585`). 28 files per cluster under OD-54 (one
cluster): 26 application files and 2 migrator files. The cluster superuser's password is not an
OD-91 file: the bootstrap, the reaper and the harness take it from a path flag or variable, and its
production name and mount (the `postgres` container only, §3.2) are 7c's.

**Who reads which file (OD-91, §3.2, §3.3).** 0c writes the files and mounts nothing: no process
exists before 0e and no Compose file before 7b. This table is the plan of record that 0e's
per-process secret declarations (item 5) and 7c's `deploy/secrets.yaml` (build item 1) must
match; `packages/db/CLAUDE.md` carries it.

| File | Read by (production) | Rule |
|---|---|---|
| `db-desk-paper`, `db-desk-live` | `desk`: one process, both bindings (prompt item 3) | The live connection stays closed while `LIVE_BINDING_ENABLED` is false (0e item 3); after 7d it is gated by the desk role's grants only (OD-92). |
| `db-worker-<b>` | `worker-<b>` | Per binding (§3.1). |
| `db-model_read-<b>` | `model-read-<b>` (Step 10a0) | |
| `db-validator-<b>` | `validator-<b>` | |
| `db-validator_review-<b>` | `validator-review-<b>` | |
| `db-executor-<b>` | `executor-<b>` | |
| `db-registrar-<b>` | `executor-<b>` (only after verifying an enrolment or revocation signature, G39) and the host-console CLI | §3.4 `registrar` row. Its table, `device_registry`, lives in `granivan_authority` (§4.14), which a later step (4c or 4h, plan §5.3) adds to the bootstrap's database list. |
| `db-notifier-paper`, `db-notifier-live` | `notifier` (one process, §3.2) | |
| `db-heartbeat-paper`, `db-heartbeat-live` | `heartbeat` (one process) | |
| `db-collector-<b>` | `collector` | Which bindings it writes is its step's decision. |
| `db-backtest-<b>` | the backtest runner (Step 3d), never a binding's stack | Which binding's history it reads is Step 3d's decision. |
| `db-updater-<b>` | `updater`, a native launchd job: it reads the host secrets directory, no mount | |
| `db-licence_purge-<b>` | the host-console CLI only, by hand (Step 6h) | |
| `db-migrator-paper` | the migrate command only: in CI the migrate step of section 6, the template builder and the tamper helper; in production the paper deploy job (§3.4 `migrator` row) | Mounted into no service. |
| `db-migrator-live` | the migrate command only, run by the `updater` launchd job while it applies a promoted manifest (7c build item 1, 7d2) | Mounted into no service. |

In the test harness: the Jest workers and the pytest test bodies get a copy of the 26
application-role files only (2.8, 2.10); the global setup, the reaper and the tamper helpers read
the superuser file and the migrator files.

### 2.4 Item 4: the account seam, `database_binding`, schema hygiene

All SQL below runs as `migrator_<binding>` through the runner. Every function pins
`SET search_path = pg_catalog, public`. Timestamps of the migration names are the authoring time.

**Migration `<ts>_schema_hygiene`.**

```sql
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO desk, worker, validator, validator_review, executor, model_read,
  notifier, registrar, updater;
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
DO $$ BEGIN
  EXECUTE format('REVOKE CONNECT, TEMPORARY ON DATABASE %I FROM PUBLIC', current_database());
END $$;
```

No role is granted CREATE on any schema. The database-level REVOKE repeats the bootstrap's on
purpose (a database made without the bootstrap still loses PUBLIC's TEMPORARY).

`collector`, `heartbeat`, `backtest` and `licence_purge` get nothing inside the database in 0c, not
even schema USAGE. Plan Q12, which the owner accepted, gives them "CONNECT on their own binding and
no table grants until a step needs them". The step that first grants one of them a table adds its
USAGE in the same migration and its name to `SCHEMA_USAGE` (2.12).

**Migration `<ts>_append_only_helper`** (2.6).

**Migration `<ts>_database_binding`.** The binding comes from the migrating role's name, which the
migrator cannot change (renaming a role needs CREATEROLE). The plan's example was a role setting
(`ALTER ROLE migrator_<b> SET granivan.binding`); a role can change its own settings, so the name is
the stronger marker (technical default 8.2 T3).

```sql
CREATE TABLE database_binding (
  singleton boolean PRIMARY KEY DEFAULT true CONSTRAINT database_binding_one_row CHECK (singleton),
  binding   text NOT NULL CONSTRAINT database_binding_value CHECK (binding IN ('PAPER', 'LIVE')),
  set_at    timestamptz NOT NULL DEFAULT clock_timestamp()
);
DO $$
DECLARE
  b text := CASE current_user WHEN 'migrator_paper' THEN 'PAPER' WHEN 'migrator_live' THEN 'LIVE' END;
  db text := current_database();
BEGIN
  IF b IS NULL THEN
    RAISE EXCEPTION 'DATABASE_BINDING_UNKNOWN' USING ERRCODE = 'P0001',
      DETAIL = format('role %s is not migrator_paper or migrator_live', current_user);
  END IF;
  IF NOT (db = 'granivan_' || lower(b)
          OR db ~ ('^granivan_test_[tc]_[0-9a-f]{12}_' || lower(b) || '(_w[0-9]{1,2})?$')) THEN
    RAISE EXCEPTION 'DATABASE_BINDING_UNKNOWN' USING ERRCODE = 'P0001',
      DETAIL = format('database %s does not match binding %s', db, b);
  END IF;
  INSERT INTO database_binding (binding) VALUES (b);
END $$;
SELECT granivan_make_append_only('database_binding');
```

`DATABASE_BINDING_UNKNOWN` is **new**. The name check is an allowlist: a migration into any
database that is neither `granivan_<b>` nor a harness name of the same binding is refused, so a
mistyped `--database` cannot create a binding row in a stray database (probed on 16.15 for the two
template names). The table is append-only, so the binding can never change, even for its owner.

No role gets SELECT on `database_binding` in 0c. Plan §5.7 puts that grant in Step 0e, as "a forward
migration granting SELECT only" to the roles 0e connects with (`phase-0-plan.md:465`), and Q12 rules
out a table grant before a step needs it. Tests read the row as its owner, through the tamper
context (3.2).

**Migration `<ts>_account`.**

```sql
CREATE TABLE account (
  account_id text PRIMARY KEY
    CONSTRAINT account_id_is_uuid_v4
      CHECK (account_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  alias text NOT NULL UNIQUE
    CONSTRAINT account_alias_shape CHECK (alias ~ '^[a-z][a-z0-9-]{0,31}$'),
  broker_account_number text NULL UNIQUE,
  binding text NOT NULL CONSTRAINT account_binding_value CHECK (binding IN ('PAPER', 'LIVE')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT account_alias_hides_number
    CHECK (broker_account_number IS NULL OR strpos(lower(alias), lower(broker_account_number)) = 0)
);

CREATE FUNCTION account_guard() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.account_id IS NOT NULL THEN
      RAISE EXCEPTION 'ACCOUNT_ID_NOT_GENERATED' USING ERRCODE = 'check_violation';
    END IF;
    NEW.account_id := gen_random_uuid()::text;
  ELSIF NEW.account_id IS DISTINCT FROM OLD.account_id THEN
    RAISE EXCEPTION 'ACCOUNT_ID_IMMUTABLE' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.binding IS DISTINCT FROM (SELECT binding FROM database_binding) THEN
    RAISE EXCEPTION 'ACCOUNT_BINDING_MISMATCH' USING ERRCODE = 'check_violation',
      DETAIL = format('row binding %s, database binding %s', NEW.binding, (SELECT binding FROM database_binding));
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER account_guard BEFORE INSERT OR UPDATE ON account
  FOR EACH ROW EXECUTE FUNCTION account_guard();

GRANT SELECT (account_id, alias, binding) ON account TO desk, worker, validator_review, model_read,
  notifier, registrar, updater;
GRANT SELECT (account_id, alias, binding, broker_account_number) ON account TO validator, executor;
```

- `account_id` is opaque and random: the trigger refuses any supplied value and draws a version 4
  UUID (the database's one generator). It is `text` to match 0d's `chain_id` (plan note).
  `ACCOUNT_ID_NOT_GENERATED` and `ACCOUNT_ID_IMMUTABLE` are **new**.
- No application role has INSERT, UPDATE or DELETE on `account` in 0c. The production writer comes
  at 5f (§3.3), and no LIVE row is written in Phase 0 (OD-89 Phase 0 part).
- No table-level SELECT for any application role. No view and no SECURITY DEFINER function exists
  in 0c. The catalog test (3.1) checks every SECURITY DEFINER function against an allowlist,
  `SECURITY_DEFINER_FUNCTIONS` in `grants.ts` (2.12), which is empty in 0c and gains 0d's
  `ledger_status` writer (OD-86) as its first entry.
- The prompt's "every other role gets column-level SELECT on account_id, alias and binding" is read
  over its own list of nine base names: seven of them get the three columns, `validator` and
  `executor` the four. The four Q12 extras get no column (Q12: no table grant until a step needs
  one).
- `broker_account_number` carries no format CHECK. Its shape depends on OD-89, open until Step 5f:
  option (b) would store a keyed hash (64 hex characters under SHA-256), not a number. 5f adds the
  CHECK that fits the owner's answer, in a migration, whichever answer it is. Keeping the column,
  nullable and UNIQUE, is the Phase 0 part of OD-89 and decides nothing about storage. The
  `account_alias_hides_number` CHECK stays: it holds for a number and is harmless for a hash.
- `broker_account_number` is nullable and unique. Unique, because two account rows with one
  broker number are a data error; the "same number, different id" test therefore runs insert,
  delete, insert in one rolled-back transaction (3.2).
- `pg_restore` of this table needs `--disable-triggers` (the trigger refuses supplied ids). Note
  it in `packages/db/CLAUDE.md`; restores are a later runbook.

`AccountId` brand (`packages/db/src/account-id.ts`):

```ts
declare const accountIdBrand: unique symbol;
export type AccountId = string & { readonly [accountIdBrand]: true };
export function parseAccountId(value: unknown): AccountId;   // UUID v4 lowercase; ACCOUNT_ID_INVALID (new)
```

**Account-scope helper and guard.** Every Prisma model carries exactly one scope tag in a `///`
doc comment:

| Tag | Meaning | Rule the guard enforces |
|---|---|---|
| `@scope account` | belongs to one account | a required `accountId String @map("account_id")` field with a relation to `Account` |
| `@scope account-or-binding` | belongs to one account, or to the whole binding when null | an optional `accountId` mapped to `account_id`, relation to `Account` |
| `@scope account-root` | the `Account` model itself | field `accountId` mapped to `account_id` and `@id` |
| `@scope binding` | belongs to the binding, not an account | no `account_id` column |
| `@scope infrastructure` | the runner's table | no relation to `Account` |

`OwnerCommand` is `account-or-binding` (a HALT is binding-wide, `phase-01:1646-1647`). The guard reads
the schema through the ported parser (2.11) and fails on a missing tag, two tags, or a rule broken.

### 2.4b The Prisma schema files (probed: `validate`, `generate`, `tsc`)

`base.prisma` holds the generator and datasource only (2.1). One model per file, each with its
scope tag (2.4) and, where it applies, `/// @append-only` (2.6). The migrations, not these files,
are the source of the CHECKs, triggers, functions and grants (Prisma cannot express them); 0c2's
drift check compares the two.

```prisma
// prisma/schema/database-binding.prisma
/// @scope binding
/// @append-only
model DatabaseBinding {
  singleton Boolean  @id @default(true)
  binding   String
  setAt     DateTime @default(dbgenerated("clock_timestamp()")) @map("set_at") @db.Timestamptz(6)
  @@map("database_binding")
}

// prisma/schema/account.prisma
/// @scope account-root
model Account {
  accountId           String         @id @map("account_id")
  alias               String         @unique
  brokerAccountNumber String?        @unique @map("broker_account_number")
  binding             String
  createdAt           DateTime       @default(dbgenerated("clock_timestamp()")) @map("created_at") @db.Timestamptz(6)
  ownerCommands       OwnerCommand[]
  @@map("account")
}

// prisma/schema/owner-command.prisma
/// @scope account-or-binding
/// @append-only
model OwnerCommand {
  commandId  String   @id @map("command_id") @db.Uuid
  accountId  String?  @map("account_id")
  account    Account? @relation(fields: [accountId], references: [accountId], onDelete: Restrict, onUpdate: Restrict)
  receivedAt DateTime @map("received_at") @db.Timestamptz(6)
  body       String
  bodyHash   String   @map("body_hash")
  assertion  String?
  @@index([accountId, receivedAt], map: "owner_command_account_received")
  @@map("owner_command")
}

// prisma/schema/migration-history.prisma
/// @scope infrastructure
model GranivanMigration {
  name      String   @id
  sha256    String
  appliedAt DateTime @default(dbgenerated("clock_timestamp()")) @map("applied_at") @db.Timestamptz(6)
  appliedBy String   @default(dbgenerated("CURRENT_USER")) @map("applied_by")
  @@map("granivan_migration")
}
```

`Account.accountId` has no Prisma default: the database trigger draws it, and no repository
creates an account in 0c. `OwnerCommand.receivedAt` and `bodyHash` are required and have no Prisma
default, so `create` and `createMany` cannot leave them out and fail `42501` for desk (probed, 1.3);
the repository inserts with `$executeRaw` (T6).

The rule for defaults: a column to which a migration gives a DEFAULT carries the same default in its
model, as `@default(dbgenerated("…"))` (`created_at`, `set_at`, `applied_at`: `clock_timestamp()`;
`applied_by`: `CURRENT_USER`). A column that a trigger sets (`received_at`, `body_hash`,
`account_id`) has no DEFAULT in the database and none in the model. The 21:10 draft left the four
defaults out, and `prisma migrate diff` against a database built by the five migrations then printed
four `DROP DEFAULT` statements; with them it prints "This is an empty migration." and `--exit-code`
returns 0 (probed, 1.3 rev). `tests/tamper/prisma-schema-matches-migrations.test.ts` (3.2) holds this
from 0c on; 0c2's job runs the same comparison for both bindings.

### 2.5 Item 5: `owner_command` and the authority fixtures

**Migration `<ts>_owner_command`.**

```sql
CREATE TABLE owner_command (
  command_id  uuid PRIMARY KEY,
  account_id  text NULL REFERENCES account (account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  received_at timestamptz NOT NULL,
  body        text NOT NULL
    CONSTRAINT owner_command_body_is_object CHECK (body IS JSON OBJECT)
    CONSTRAINT owner_command_body_size CHECK (octet_length(body) <= 65536),
  body_hash   text NOT NULL CONSTRAINT owner_command_body_hash_shape CHECK (body_hash ~ '^[0-9a-f]{64}$'),
  assertion   text NULL
    CONSTRAINT owner_command_assertion_is_object CHECK (assertion IS NULL OR assertion IS JSON OBJECT)
    CONSTRAINT owner_command_assertion_size CHECK (assertion IS NULL OR octet_length(assertion) <= 16384)
);
CREATE INDEX owner_command_account_received ON owner_command (account_id, received_at);

CREATE FUNCTION owner_command_stamp() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public AS $$
BEGIN
  NEW.received_at := clock_timestamp();
  NEW.body_hash := encode(sha256(convert_to('granivan.owner-command/1', 'UTF8') || '\x00'::bytea
                                 || convert_to(NEW.body, 'UTF8')), 'hex');
  RETURN NEW;
END $$;
CREATE TRIGGER owner_command_stamp BEFORE INSERT ON owner_command
  FOR EACH ROW EXECUTE FUNCTION owner_command_stamp();
SELECT granivan_make_append_only('owner_command');

GRANT INSERT (command_id, account_id, body, assertion) ON owner_command TO desk;
```

- `received_at` from the database clock (`clock_timestamp()`, plan note); `body_hash` is the
  content id of §4.1 with domain `granivan.owner-command/1` (`packages/core/src/content-id.ts`:
  SHA-256 of tag, one zero byte, canonical bytes), so the executor can recompute it with
  `contentId`. Both are set by the trigger, and desk's INSERT grant is column-level, so desk cannot
  even name them (42501).
- `account_id` null means binding-wide (HALT, Phase 1). The CHECK on command kind arrives with the
  kinds in Phase 1.
- `assertion` is the owner's assertion for widening (§4.16), stored as text; the acting process
  verifies it.
- Desk has INSERT only, no SELECT, so the insert uses no RETURNING (plan note).
- No role reads `owner_command` in 0c. Step 1g builds the executor's poll (`phase-01:1646-1647`) and
  grants `executor` SELECT in its own migration. Tests read the database-set columns back as the
  table owner, through the tamper context (`tests/tamper/owner-command-stamp.test.ts`, 3.2).
- The database checks that `body` is a JSON object, not that it is canonical. The repository writes
  the canonical text itself and refuses an assertion that is not canonical (below), so the stored
  `body_hash` is the content id of the stored body; the reader re-canonicalises in Phase 1.

**Repository** (`packages/db/src/repositories/owner-command.ts`):

```ts
import { canonicalJsonText, parseJson } from '@granivan/core';
export type JsonObject = { readonly [key: string]: unknown };
export interface OwnerCommandInput {
  readonly commandId: string;                  // randomUUID() by the caller
  readonly accountId: AccountId | null;
  readonly body: JsonObject;                   // a value: the repository writes canonicalJsonText(body)
  readonly assertion: string | null;           // the text as signed (§4.16); must already be canonical
}
export const OwnerCommandRepository = {
  async append(tx: Tx, input: OwnerCommandInput): Promise<void> {
    // const body = canonicalJsonText(input.body);          // core's CanonicalJsonError for a value JSON cannot hold
    // if (input.assertion !== null && canonicalJsonText(parseJson(input.assertion)) !== input.assertion)
    //   throw OWNER_COMMAND_TEXT_NOT_CANONICAL (new);      // the assertion's bytes are never rewritten
    // tx.$executeRaw`INSERT INTO owner_command (command_id, account_id, body, assertion)
    //   VALUES (${input.commandId}::uuid, ${input.accountId}, ${body}, ${input.assertion})`
    // Parameterised; no RETURNING; checks the affected count is 1.
  },
};
```

The body is taken as a value, so no caller can pass text that is not canonical: the 21:10 draft took
a `CanonicalJsonText` brand that nothing produced or checked, and a non-canonical body would have been
stored with a `body_hash` that is not its content id. The assertion is taken as text, because it is
signed and its bytes must not change; it is checked, not rewritten. `canonicalJsonText` and
`parseJson` are exported by `packages/core` today (`canonical-json.ts:159`, `json-parse.ts:214`).

`$executeRaw` (tagged, parameterised) because Prisma's `create` returns the row and would need
SELECT; `createMany` was not checked (8.2 T6). `AccountRepository.listVisible(tx)` uses
`tx.account.findMany({ select: { accountId: true, alias: true, binding: true }, take: 1000 })`:
an explicit select is required, because Prisma's default select names every column and fails 42501
for the alias-only roles. No repository has a delete path, and a guard holds that and the
`account_id` filter (2.11, `repositories-filter-by-account-and-never-delete.test.ts`).

**Authority fixtures** (`tests/fixtures/db/authority-fixtures.sql`), applied by the harness as the
migrator to each template **before** the migrations, so a migration that grants on one of these
names finds the table:

```sql
CREATE TABLE device_registry (id bigint PRIMARY KEY);
CREATE TABLE mandate         (id bigint PRIMARY KEY);
CREATE TABLE ladder_state    (id bigint PRIMARY KEY);
CREATE TABLE slot_authority  (id bigint PRIMARY KEY);
CREATE TABLE trading_state   (id bigint PRIMARY KEY);
CREATE TABLE trading_trigger (id bigint PRIMARY KEY);
CREATE TABLE promotion       (id bigint PRIMARY KEY);
```

They exist only in test databases. A later step that builds one of these tables in a trading
database removes its name from the fixture file in the same pull request (noted in
`packages/db/CLAUDE.md`).

**The authority-grant guard** (`tests/guards/lib/authority-grants.ts`, run against databases):

```ts
export const AUTHORITY_TABLES = ['device_registry', 'mandate', 'ladder_state', 'slot_authority',
  'trading_state', 'trading_trigger', 'promotion'] as const;
export const AUTHORITY_PRIVILEGES = ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] as const;
export const AUTHORITY_GRANT_EXCEPTIONS = [{ role: 'worker', table: 'trading_trigger', privilege: 'INSERT' }] as const; // OD-88
export type AuthorityGrantViolation =
  | { readonly role: string; readonly table: string; readonly privilege: (typeof AUTHORITY_PRIVILEGES)[number] }
  | { readonly role: string; readonly table: string; readonly privilege: 'EXECUTE'; readonly fn: string };
export function defaultGuardedRoles(b: Binding): readonly string[];   // ['desk', 'worker', `desk_${b}`, `worker_${b}`]
export async function authorityGrantViolations(conn: Queryable, binding: Binding,
  roles: readonly string[] = defaultGuardedRoles(binding)): Promise<AuthorityGrantViolation[]>;
// The roles parameter exists for the planted role-chain case (3.2), so that case never changes the
// membership of a cluster role that other tests read; a unit test pins defaultGuardedRoles.
```

The query checks `has_any_column_privilege(role, 'public.' || table, priv)` (true for a
table-level grant and for any column-level grant; `has_table_privilege` misses column grants) for
roles `desk`, `worker`, `desk_<b>`, `worker_<b>`, privileges INSERT and UPDATE, and
`has_table_privilege` for DELETE and TRUNCATE (table-level only), every table in `AUTHORITY_TABLES`,
and drops exactly one combination: `worker`/`worker_<b>`, `trading_trigger`, `INSERT` (OD-88).
Membership chains count, because `has_*_privilege` follows inheritance. DELETE and TRUNCATE are
beyond the prompt's "INSERT or UPDATE" on purpose (T22): deleting a hold row clears it as surely as
an UPDATE, and OD-88 says the worker "can place a hold but never clear one".

**SECURITY DEFINER functions.** A grant check alone misses a write made through a SECURITY DEFINER
function that the migrator owns and a guarded role may execute. The guard therefore also reads every
function with `prosecdef` in a non-system schema. It reports a violation when a guarded role holds
EXECUTE on one that is not on `SECURITY_DEFINER_FUNCTIONS` (2.12), or on one whose `prosrc` names an
authority table (whole word, case-insensitive) that its entry does not declare in
`writesAuthorityTables`. `pg_depend` records no dependency for a PL/pgSQL body (only SQL-standard
`BEGIN ATOMIC` bodies record one), so the source text is what is read. The check is a tripwire, not
a proof: a function that builds the table name at run time escapes it. A planted case covers it (3.2).

**Scope.** The guard reads the trading databases only: `granivan_paper`, `granivan_live` and their
harness copies. `device_registry` and, from Phase 4, `mandate` live in `granivan_authority` (§4.14,
`phase-04:436`), which is not on the bootstrap's database list in 0c. Plan §5.3 asks that the guard
"read the migrations of every database on the list"; it does, for the list as it stands. The step
that adds `granivan_authority` to the list (4c or 4h, plan §5.3) extends the guard to that
database's migrations and grants in the same pull request; `packages/db/CLAUDE.md` says so.

### 2.6 Item 6: the append-only helper

**Migration `<ts>_append_only_helper`** (ported trigger shape from inflect, plus TRUNCATE):

```sql
CREATE FUNCTION granivan_append_only_refuse() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public AS $$
BEGIN
  RAISE EXCEPTION 'APPEND_ONLY_VIOLATION' USING ERRCODE = 'restrict_violation',
    DETAIL = format('%s on %I.%I is refused for every role', TG_OP, TG_TABLE_SCHEMA, TG_TABLE_NAME);
END $$;

CREATE FUNCTION granivan_make_append_only(target regclass) RETURNS void LANGUAGE plpgsql
  SET search_path = pg_catalog, public AS $$
DECLARE t text := (SELECT relname FROM pg_class WHERE oid = target);
BEGIN
  EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION granivan_append_only_refuse()',
                 t || '_append_only_row', target);
  EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION granivan_append_only_refuse()',
                 t || '_append_only_truncate', target);
END $$;
REVOKE ALL ON FUNCTION granivan_append_only_refuse() FROM PUBLIC;
REVOKE ALL ON FUNCTION granivan_make_append_only(regclass) FROM PUBLIC;
```

The triggers fire for every role including the owner and the superuser (1.3); a role without the
privilege is stopped earlier with 42501. The superuser escapes only by `session_replication_role`
or by disabling the trigger, which is what 0d's tamper tests do on purpose.

**Prisma-side helper.** A model tagged `/// @append-only` must have both triggers, enabled
(`tgenabled = 'O'`), calling `granivan_append_only_refuse`; a table with those triggers must be
tagged. The check is a database test (3.1) over the template, so it sees what the migrations
actually did. A migration author attaches them with `SELECT granivan_make_append_only('<table>');`;
`packages/db/src/migrate/append-only.ts` exports `appendOnlySql(table: string): string` that
returns exactly that line, for authoring and for the planted tests.

### 2.7 Item 7: money in the database

- Money, price and quantity columns are `bigint` minor units (G1; 0b2's `MONEY_MAX_MINOR` is the
  bigint maximum). `numeric` only for rates and IV. No float type anywhere.
- No such column exists in 0c's tables; the guard runs over the schema and over planted schemas.
- Guard `tests/guards/lib/db-money-columns.ts`:

```ts
export const DB_MONEY_NAME_WORDS: readonly string[] =
  ['amount', 'price', 'qty', 'quantity', 'notional', 'premium', 'cost', 'fee', 'pnl', 'balance', 'value', 'cash',
   'strike', 'margin', 'commission', 'size'];
export function dbMoneyColumnProblems(models: readonly SchemaModel[]): string[];
```

  Fails on (a) any field of Prisma type `Float`, or with a native type `@db.Real`,
  `@db.DoublePrecision`, `@db.Money`, and (b) any `Decimal` field (or `@db.Decimal`/`@db.Numeric`)
  whose column name (`dbColumn`, split on `_` and camel case) contains a word in
  `DB_MONEY_NAME_WORDS`, and (c) any integer field narrower than `BigInt` (`Int`, `@db.Integer`,
  `@db.SmallInt`) whose column name contains such a word: money, price and quantity columns are
  `bigint` minor units (G1), and an `integer` overflows at 2^31 − 1 minor units. `rate` and `iv` are
  deliberately absent (plan §5.3 row "Reuse the 0b money-name rule"). `size` also matches names such
  as `page_size`; such a column is made `BigInt` or renamed, which is the cheaper error. A database
  test also checks the catalog (`information_schema.columns`) for `real`, `double precision` and
  `money` in every non-system schema of the template, and for an `integer` or `smallint` column whose
  name matches the word list, so raw SQL in a migration cannot slip one past the Prisma-schema
  reading.

### 2.8 Item 8: the test harness (TypeScript)

**Names and marker.** Run id: 12 lowercase hex characters from `randomBytes(6)`.
Template `granivan_test_t_<run>_<binding>`, clone `granivan_test_c_<run>_<binding>_w<n>` (≤ 40
bytes, under the 63-byte limit). Run marker, a database COMMENT written by the harness:

```json
{"format":"granivan.test-db/1","runId":"<run>","kind":"template|clone","createdAt":"<clock_timestamp() of the server, ISO 8601>"}
```

**`tests/setup/db-global-setup.ts`** (Jest `globalSetup`, runs once in the parent):
1. `GRANIVAN_DB_HARNESS=off` → return (child Jest runs that do not need a database).
2. Read `GRANIVAN_TEST_PG_HOST`, `GRANIVAN_TEST_PG_PORT`, `GRANIVAN_TEST_PG_SUPERUSER`,
   `GRANIVAN_TEST_PG_SUPERUSER_FILE`, `GRANIVAN_TEST_PG_SECRETS_DIR`; any missing →
   `HARNESS_NOT_CONFIGURED` **(new)** naming the variables. No fallback to a shared database.
3. Per binding: `CREATE DATABASE <template> OWNER migrator_<b>`; apply `databaseAclStatements`;
   connect as `migrator_<b>`; apply the authority fixtures; `applyMigrations`; for paper only,
   seed `tests/fixtures/db/seed-paper.sql` (eight PAPER accounts with aliases `fixture-1` … and fake
   numbers `TESTPAPER01` …); disconnect; COMMENT marker; `ALTER DATABASE … ALLOW_CONNECTIONS false`.
   No LIVE account row is seeded anywhere (OD-89).
4. Per binding and per worker `n` in `1..maxWorkers`: `CREATE DATABASE <clone> TEMPLATE <template> OWNER migrator_<b>`,
   re-apply `databaseAclStatements` (the clone's ACL is reset, 1.3), COMMENT marker.
5. Copy the 26 application-role secret files into `<runDir>/role-secrets/` (mode 0700, files
   0400), where `<runDir>` is `$RUNNER_TEMP` or `os.tmpdir()` plus `granivan-test-<run>`. The
   migrator files are not copied.
6. Write `<runDir>/run.json` (run id, host, port, database names per binding and worker,
   `roleSecretsDir`) and `<runDir>/privileged.json` (mode 0600: superuser name, superuser file,
   full secrets dir). Set only `process.env.GRANIVAN_TEST_RUN_FILE = <runDir>/run.json`, and
   **delete** `GRANIVAN_TEST_PG_SUPERUSER_FILE` and `GRANIVAN_TEST_PG_SECRETS_DIR` from `process.env`
   before Jest spawns its workers (plan: keep superuser and migrator credentials out of the worker
   environment). No variable names `privileged.json` (the 21:10 draft exported
   `GRANIVAN_TEST_PRIVILEGED_FILE`; it is gone): `tests/helpers/db/privileged.ts` derives the path as
   `join(dirname(GRANIVAN_TEST_RUN_FILE), 'privileged.json')` inside its one reader, and `tamper.ts`
   calls that reader only after `assertTamperCaller` has passed.
7. Check the connection budget. Read `max_connections`, `superuser_reserved_connections` and
   `reserved_connections` with `SHOW` (100, 3 and 0 on an untuned server, probed on 16.15, 1.3 rev;
   the 18.7 image's values are read on the first CI run) and refuse with
   `HARNESS_CONNECTION_BUDGET_EXCEEDED` **(new)** when
   `(maxWorkers + 2) × 6 + 4 > max_connections − superuser_reserved_connections − reserved_connections`.
   6 is the per-worker cap below, `+ 2` the two workers of the parallel-workers child (3.2), `4` two
   global setups (this one and the child's) with two connections each. The message names the numbers
   and says to lower `--maxWorkers`. With the defaults, up to 12 workers fit.

`tests/setup/db-global-teardown.ts` drops this run's clones and templates (`WITH (FORCE)`, safe
because the names carry the run id) and removes `<runDir>`.

**Worker side** (`tests/helpers/db/harness.ts`, non-privileged):

```ts
export interface TestDatabase { readonly name: string; readonly binding: Binding }
export function testDatabase(binding: Binding): TestDatabase;   // this worker's clone (JEST_WORKER_ID); HARNESS_NOT_INITIALISED (new)
export function realDatabase(binding: Binding): TestDatabase;   // granivan_<b>, for cross-binding refusal tests only
export interface RoleConnection {
  query<R extends Record<string, unknown> = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<R[]>;
  close(): Promise<void>;
}
export async function connectAs(base: RoleBase, binding: Binding, db?: TestDatabase): Promise<RoleConnection>;
export async function dbClientAs(base: RoleBase, binding: Binding, db?: TestDatabase): Promise<DbClient>; // createDbClient with harness limits
```

`connectAs` and `dbClientAs` count this worker's open connections (a `dbClientAs` client counts as
its pool size) and refuse the seventh with `HARNESS_CONNECTION_BUDGET_EXCEEDED`; `close()` releases
the count, so a test that leaks connections fails in its own worker rather than starving the
server for every worker. The tamper context's connections count the same way.

`connectAs` reads the role's file from `roleSecretsDir` and connects with `pg.Client`. A `base`
that is not in `ROLE_BASES` (for example `'migrator'` or `'postgres'`, passed through a cast) is
refused with `HARNESS_PRIVILEGED_ROLE_REFUSED` **(new)**. Errors surface with `code` (SQLSTATE) and
`message` as PostgreSQL sent them.

Harness limits for `dbClientAs`, with reasons for the note: `poolSize: 2` (one test at a time per
worker; two so a test can hold a transaction and probe with a second connection), `connectTimeoutMs: 5000`
(a loopback service answers in milliseconds, so five seconds means it is down), `lockWaitTimeoutMs: 2000`
(tests never wait on each other's locks; a wait means a test bug), `transactionTimeoutMs: 10000`
(longer than any single test transaction; database tests set `jest.setTimeout(30000)` in the file).

**Privileged side** (confined by the guard of 2.11):
- `tests/helpers/db/privileged.ts`: one reader of `privileged.json`, which derives its path from
  `GRANIVAN_TEST_RUN_FILE` (step 6); exports `superuserConnection()`, `migratorConnection(binding)`
  and `privilegedCliEnv()`. Imported only by `tests/setup/db-global-setup.ts`,
  `tests/setup/db-global-teardown.ts` and `tests/helpers/db/tamper.ts`.
- `tests/helpers/db/tamper.ts` has one export, as the prompt says ("only through one harness helper,
  withSuperuserForTamperTest"). Everything else a tamper test needs, the migrator included, is reached
  through the context it passes:

```ts
export interface TamperContext {
  readonly superuser: RoleConnection;                                       // current_user = the cluster superuser
  migrator(binding: Binding, db?: TestDatabase): Promise<RoleConnection>;   // migrator_<b>; closed with the context
  scratchDatabase<T>(binding: Binding, fn: (db: TestDatabase) => Promise<T>, opts?: { readonly empty?: boolean }): Promise<T>;
  // a fresh clone of this run's template, or with empty: true an empty database owned by migrator_<b>,
  // named granivan_test_c_<new run id>_<b> (the only names the database_binding check admits),
  // with the ACL and a run marker; dropped WITH (FORCE) in finally
  dbCli(): { readonly args: readonly string[]; readonly env: Readonly<Record<string, string>> };
  // args: --host --port --superuser --superuser-password-file for the bootstrap and reaper CLIs,
  // --secrets-dir for the migrate CLI; env: the four GRANIVAN_TEST_PG_* values for a child Jest or
  // the test-databases CLI
}
export async function withSuperuserForTamperTest<T>(fn: (t: TamperContext) => Promise<T>, db?: TestDatabase): Promise<T>;
```

  The 21:10 draft exported `withMigratorForTamperTest` and `withScratchDatabase` beside it, and the
  bootstrap and reaper tests passed the superuser file to CLIs directly; all of that now goes
  through the context, so the prompt's "one harness helper" holds literally and the guard can check
  that `tamper.ts` exports one name. `withSuperuserForTamperTest` calls
  `assertTamperCaller(expect.getState().testPath)` before it reads anything.
  `tests/helpers/db/tamper-path.ts` (non-privileged, pure): `assertTamperCaller(testPath: string | undefined): void`
  throws `HARNESS_TAMPER_OUTSIDE_TAMPER_DIR` **(new)** unless the repo-relative path matches
  `^(tests|packages/[^/]+/tests)/tamper/` (0d uses `packages/ledger/tests/tamper/`, plan Q5). That is
  the TypeScript rule only; pytest's helper checks `tests/py/tamper/` itself (2.10). Both rules sit
  in one table in `packages/db/CLAUDE.md`.

**What confines the superuser, and what does not.** Confinement is by the guard of 2.11 and by
keeping the values out of the worker environment, not by the operating system. The Jest workers run
as the same user as the global setup, so code in a worker that builds the path to
`privileged.json` at run time, or spawns `psql` with a password it found, can still read and use
it. The guard catches the ways this happens by mistake (an import, a name, a string, a computed
`process.env` read, a spawned client); it is a review aid, not a sandbox against a hostile test
file. A real boundary would need the privileged work done by another process under another user,
which 0c does not build (8.3).

**Run-marker reader** (`tests/helpers/db/run-marker.ts`, pure): `parseRunMarker(comment: string | null): RunMarker | null`.

**Reaper** (`scripts/db/reap-test-databases.ts`, lib `scripts/db/lib/reaper.ts`):

```ts
export const TEST_DB_PREFIX = 'granivan_test_';
export const REAP_AFTER_SECONDS = 7200;
export interface DbRow { readonly name: string; readonly comment: string | null; readonly serverNow: string; readonly connections: number }
// serverNow: the listing's one clock_timestamp() reading, ISO 8601, the same value on every row
export interface ReapPlan { readonly drop: readonly string[]; readonly keep: readonly { name: string; reason: string }[] }
export function planReap(rows: readonly DbRow[]): ReapPlan;
```

The listing query casts nothing. It returns, per `granivan_test_*` database and for the two real
names, the raw COMMENT (`shobj_description(oid, 'pg_database')`), the connection count from
`pg_stat_activity`, and one `clock_timestamp()` reading taken once in a CTE. A cast of the comment
to `jsonb` in SQL fails the whole query on the first comment that is not JSON (probed, 1.3 rev), so
one stray comment would stop the reaper for every database. `planReap` parses each comment with
`parseRunMarker` and computes the age as `serverNow − createdAt`: both values come from the
server's clock, never the runner's. A comment that does not parse, or whose `createdAt` is not an
ISO 8601 timestamp, is `NO_MARKER`. `planReap` keeps: any name not starting with
the prefix; `granivan_paper` and `granivan_live` with reason `REAPER_NAME_REFUSED` **(new)**
whatever their comment says; a database without a parsable marker (`NO_MARKER`); age ≤ 7200 s
(`FRESH`); a database with connections (`IN_USE`). It drops the rest with `DROP DATABASE "<name>"`
(no FORCE). CLI flags: `--host --port --superuser --superuser-password-file [--dry-run]`; output is
one JSON line with the plan. CI runs it before tests (section 6).

**Parallel workers.** Each worker has its own clone per binding. Tests never TRUNCATE (the tables
refuse it) and use fresh ids (`randomUUID()` command ids; seeded accounts are read-only to tests).

### 2.9 Child Jest runs

`tests/guards/quarantine-runners.test.ts` passes `GRANIVAN_DB_HARNESS: 'off'` in the child's
environment (one-line change).

The parallel-workers test is a tamper test (`tests/tamper/parallel-workers.test.ts`, 3.2). Its child
runs the full harness, and the harness needs `GRANIVAN_TEST_PG_SUPERUSER_FILE` and
`GRANIVAN_TEST_PG_SECRETS_DIR`, which the parent's global setup removed from every worker (2.8
step 6); a child spawned from a worker with `{ ...process.env }`, as `quarantine-runners.test.ts:22`
does, would fail `HARNESS_NOT_CONFIGURED`. The 21:10 draft had it in `tests/db/` and missed this.
The child now gets the four values from `TamperContext.dbCli().env`, and nowhere else. (The other
option, a parent-built set of clones the child only reads, was not taken: it would leave the
child's own setup and teardown untested, and they are what the test is about.)

The child runs with `--maxWorkers=2 --workerIdleMemoryLimit=1GB --cacheDirectory <runDir>/jest-child-cache-<hex12>`.
Jest 30.5.2 runs at most 20 test files in band when every cached timing is under 1000 ms
(`@jest/core/build/index.js:3624-3659`). The two fixtures finish in well under a second, so on a
second run with a warm cache both would run on one worker and the first would time out waiting for
the second; CI passes only because it starts with no cache. Both were probed (1.3 rev). A defined
`workerIdleMemoryLimit` makes `shouldRunInBand` return false whatever the timings; the cache
directory keeps the parent's cache out of the child. The test runs the child twice with the same
cache directory and asserts two workers both times.

### 2.10 Item 8: the pytest fixture

`scripts/db/test-databases.ts` (CLI over `scripts/db/lib/test-databases.ts`, the same code
`db-global-setup.ts` uses):

```
node scripts/db/test-databases.ts create --run-id <hex12> --clones <n> --json
node scripts/db/test-databases.ts drop --run-id <hex12>
```

`create` prints `{"runId", "host", "port", "databases": {"paper": [...], "live": [...]}, "roleBases": [...], "roleSecretsDir"}`,
where `roleSecretsDir` is a fresh copy of the 26 application-role files only (as for Jest, 2.8).
It reads the superuser and migrator credentials from the same `GRANIVAN_TEST_PG_*` variables.

`py/core/src/granivan_core/testing/postgres.py` (registered from the root `conftest.py` with
`pytest_plugins = ["granivan_core.testing.postgres"]`):

```python
Binding = Literal["paper", "live"]

class HarnessError(Exception):
    code: str          # HARNESS_NOT_CONFIGURED, HARNESS_PRIVILEGED_ROLE_REFUSED, ...

class DbError(Exception):
    sqlstate: str      # from asyncpg.PostgresError.sqlstate
    message: str       # PostgreSQL's message, e.g. "APPEND_ONLY_VIOLATION"

@dataclass(frozen=True, slots=True)
class TestDatabase:
    name: str
    binding: Binding
    host: str
    port: int

class RoleConnection:
    """Synchronous facade over one asyncpg connection and its own asyncio.Runner."""
    def execute(self, sql: str, *args: object) -> str: ...
    def fetch(self, sql: str, *args: object) -> list[dict[str, object]]: ...
    def fetchval(self, sql: str, *args: object) -> object: ...
    def close(self) -> None: ...

def connect_as(db: TestDatabase, base: str, *, secrets_dir: Path, role_bases: frozenset[str]) -> RoleConnection: ...

@pytest.fixture(scope="session")
def granivan_databases(granivan_privileged_env: Mapping[str, str]) -> Iterator[dict[Binding, TestDatabase]]: ...
    # runs the node CLI once with env=granivan_privileged_env; drops at session end. The fixture it
    # requests is defined by the root conftest.py, not by this package.

@pytest.fixture
def db_as(granivan_databases: dict[Binding, TestDatabase]) -> Iterator[Callable[[Binding, str], RoleConnection]]: ...  # closes what it opened
```

- `asyncio.Runner` per connection; no pytest-asyncio.
- `connect_as` refuses a base not in the builder's `roleBases` (`HARNESS_PRIVILEGED_ROLE_REFUSED`).
- The node CLI is found with `shutil.which("node")` and run with `subprocess.run([node, "--import",
  <repo>/tests/setup/network-guard.setup.ts, <repo>/scripts/db/test-databases.ts, ...], check=True,
  capture_output=True, timeout=180)`, so the child runs under the same G49 guard as Jest (0d2's rule
  that every spawned child installs the guard first; the child only dials loopback). Its stderr is
  not echoed (it carries no secret, but the rule is the same as for logs).
- The privileged variables (`GRANIVAN_TEST_PG_SUPERUSER_FILE`, `GRANIVAN_TEST_PG_SECRETS_DIR`) are
  removed from `os.environ` by the root `conftest.py`'s `pytest_configure`, which keeps them in a
  closure and exposes them only through a session fixture defined in that same `conftest.py`,
  `granivan_privileged_env` (a mapping of the four `GRANIVAN_TEST_PG_*` values). The shipped
  `granivan_databases` fixture requests it by name, so `granivan_core.testing` imports no test module
  and reads no privileged value from the environment: pytest injects it. Outside this repository's
  test tree nothing provides that fixture, and `granivan_databases` fails `HARNESS_NOT_CONFIGURED`.
  The node child gets the values in an explicit `env=` mapping; `superuser_for_tamper_test` requests
  the same fixture. The AST guard (2.11) confines the fixture name, as a parameter or a
  `request.getfixturevalue` argument, to `granivan_core/testing/postgres.py`,
  `tests/py/helpers/tamper.py` and `tests/py/tamper/`.
  The 21:10 draft kept the values in `tests/py/helpers/privileged.py`, which the shipped fixture
  would have had to import.
- The fixture stays in `py/core` because the prompt puts it there (item 8: "a fixture in py/core").
  `py/core` is soak-frozen (G42, `02-architecture.md:1414-1417`), so a change to the fixture starts a
  soak segment. Whether `granivan_core.testing` is left out of the soak digest is added to the 0H
  review's list (8.1).
- `asyncpg` is a runtime dependency of `granivan-core` (0d2 reuses it, plan §5.6); the superuser
  helper is **not** in the shipped package: `tests/py/helpers/tamper.py` holds
  `superuser_for_tamper_test(request: pytest.FixtureRequest, db: TestDatabase) -> RoleConnection`,
  which refuses (`HARNESS_TAMPER_OUTSIDE_TAMPER_DIR`) unless `request.path` is under `tests/py/tamper/`.

### 2.11 Guards and the parser

**Parser.** Port `tests/helpers/prisma-schema-models.ts` from inflect to
`tests/helpers/prisma-schema-models.ts` (depends on 0a2 as merged for `tests/helpers/`). Changes:
read `prisma/schema/*.prisma` through `repoFiles()`; accept a text argument (`parseSchemaModels(text)`)
so planted schemas can be parsed; add `docTags: string[]` per model from `///` lines directly above
`model X {`; keep `dbColumn`, `tableName`, `relations`; add `nativeType` (`@db.*`).

**Guards** (each with a planted failure, G36):

| File | Invariant | Planted input |
|---|---|---|
| `tests/guards/account-scoped-tables-carry-account-id.test.ts` | 2.4 scope tags and their rules | `tests/fixtures/prisma-schema/account-scope-missing.prisma` (a `@scope account` model without `accountId`), `…-untagged.prisma`, `…-two-tags.prisma` |
| `tests/guards/money-columns-are-integer-minor-units.test.ts` | 2.7 | `…/float-column.prisma` (`Float`), `…/numeric-price.prisma` (`Decimal` named `limit_price`), and a passing `…/numeric-rate.prisma` (`Decimal` named `iv_rate`) |
| `tests/guards/privileged-db-connections-confined.test.ts` | Superuser and migrator connections only through the tamper helpers under a tamper directory | `tests/fixtures/privileged-db/imports-tamper.txt`, `imports-privileged.txt`, `reads-superuser-env.txt`, `names-migrator-secret.txt` (`.txt` so Jest never collects them; the lib reads them as if at a test path) |
| `tests/guards/postgres-image-pinned-once.test.ts` | Every workflow service that is a Postgres service (key `postgres`, or an `image` whose repository part is `postgres` or ends in `/postgres`) has an `image` equal to the `FROM` reference of `deploy/postgres/Dockerfile`, which carries a digest. Other services are not read: a later Redis or fake service is not blocked | a parsed workflow document with `postgres:18.7` (no digest), one with another digest, and a passing one with an extra `redis:7@sha256:…` service |
| `tests/guards/prisma-engine-is-hash-checked.test.ts` | `.github/toolchain/prisma-engines.commit` equals the commit in `package-lock.json`'s `@prisma/engines-version`; the sha256 file has the CI target; the setup action exports `PRISMA_SCHEMA_ENGINE_BINARY` before `npm ci`, checks both hashes, and fails when `PRISMA_BINARIES_MIRROR`, `PRISMA_ENGINES_MIRROR`, `PRISMA_MIGRATION_ENGINE_BINARY`, `BINARY_DOWNLOAD_VERSION` or `PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING` is set (each can redirect, re-version or un-check the fetch, registry facts §5) | a lockfile object with another engines version; a planted action document that runs `npm ci` before the export |
| `tests/guards/prisma-cli-sends-no-telemetry.test.ts` | Every `prisma generate` in a `package.json` script, a workflow or the setup action carries `--no-hints`; the setup action sets `CHECKPOINT_DISABLE` and `PRISMA_HIDE_UPDATE_MESSAGE` before any Prisma command | planted script strings `prisma generate` (no flag) and a planted action document without the variable |
| `tests/guards/prisma-config-has-one-candidate.test.ts` | Among git-listed files, `prisma.config.ts` is the only Prisma config candidate: no `prisma7.*`, no `.config/prisma*`, no `prisma.config/` or `.config/prisma/` directory (registry facts §2) | a planted file list holding `prisma7.config.ts`, and one holding `.config/prisma/index.ts` |
| `tests/guards/prisma-client-loads-with-type-stripping.test.ts` | The generated client loads under plain Node 26 type stripping (what a process started with `node file.ts` does): a child `node --import ./tests/setup/network-guard.setup.ts --input-type=module -e "await import('<abs>/packages/db/src/generated/prisma/client.ts')"` exits 0 | a planted `.mts` file under `os.tmpdir()` holding `enum E { A }` makes the same command exit non-zero (the error code is to read on Node 26.14.0; the test asserts the exit status and that stderr names the file) |
| `tests/guards/migrator-secret-named-only-by-db-tools.test.ts` | No git-listed file outside `scripts/db/`, `packages/db/`, `prisma/migrations/`, `tests/`, `docs/` and `CLAUDE.md` files contains `db-migrator-`, `migrator_paper` or `migrator_live`: a Compose file, a process configuration or a workflow that mounts or names the migrator's credential fails (the part of "mounted in no service" that can be checked before 0e) | a planted document at path `deploy/compose.yaml` with `secrets: [db-migrator-live]`, and one at `deploy/config/worker-paper.yaml` naming `migrator_paper`. Step 7c adds `deploy/secrets.yaml`, whose rows name a secret and the services it is mounted into (OD-91: the list "gains a line"; `phase-07:760`). 7c changes this guard in the same pull request: a `db-migrator-<b>` row with an empty service list passes, one naming any service fails. Written in `packages/db/CLAUDE.md` |
| `tests/guards/migrations-run-only-through-the-runner.test.ts` | No package script or workflow runs `prisma migrate deploy|dev|reset|resolve` or `prisma db push|execute`; `applyMigrations` imported only from `scripts/db/`, `tests/setup/`, tamper directories | planted script strings |
| `tests/guards/prisma-called-only-from-repositories.test.ts` (or 0b2's `local/single-import-seam` lint rule configured for `@prisma/client`, the generated path, `@prisma/adapter-pg`; depends on 0b2 as merged) | Prisma is imported only by `packages/db/src/client.ts` and `packages/db/src/repositories/**`; `pg` only by `packages/db/src/{client,migrate}/**`, `scripts/db/**`, `tests/helpers/db/**`, `tests/setup/db-*`, `tests/guards/lib/authority-grants.ts` | a planted import in a fixture file |
| `tests/guards/repositories-filter-by-account-and-never-delete.test.ts` | Over the TypeScript AST of `packages/db/src/repositories/**`: (1) no call of `.delete(`, `.deleteMany(`, and no `$executeRaw`/`$queryRaw` template whose text holds `DELETE` or `TRUNCATE` (whole word, any case): trading records have no delete path (prompt, "Layer and repository conventions"); (2) every Prisma model call (`findMany`, `findFirst`, `findUnique`, `count`, `aggregate`, `update`, `updateMany`) on a delegate whose model carries `@scope account` or `@scope account-or-binding` (read with `parseSchemaModels`, 2.11) has an object literal `where` with an `accountId` key, and every raw template that names such a table names `account_id`. `AccountRepository.listVisible` is the one listed exception, with its reason (it lists the accounts a role may see; `account` is the table that defines the scope) | `tests/fixtures/repositories-planted/deletes.ts.txt` (`tx.ownerCommand.deleteMany({})`), `no-account-filter.ts.txt` (`tx.ownerCommand.findMany({ where: { commandId } })`), `raw-delete.ts.txt` (`$executeRaw\`DELETE FROM owner_command …\``) |
| `tests/guards/db-harness-never-switched-off-in-ci.test.ts` | No workflow file and no `package.json` script sets `GRANIVAN_DB_HARNESS`; only `tests/guards/quarantine-runners.test.ts` names the value `off` among test files. The switch exists for child Jest runs that need no database, and for a developer's local unit-only run (2.15) | a planted workflow document with `env: { GRANIVAN_DB_HARNESS: off }` |

The privileged-connection lib (`tests/guards/lib/privileged-db.ts`) works on the TypeScript AST
(`typescript` is a devDependency): over every git-listed `*.test.ts` and every file under
`tests/helpers/` and `tests/setup/`, it flags (a) an import of `tests/helpers/db/tamper` from a file
outside a tamper directory, (b) an import of `tests/helpers/db/privileged` outside the three
allowed files, (c) a string literal or identifier naming `GRANIVAN_TEST_PG_SUPERUSER_FILE`,
`GRANIVAN_TEST_PG_SECRETS_DIR`, `GRANIVAN_TEST_PRIVILEGED_FILE`, `migrator_paper`, `migrator_live`
or a `db-migrator-` file outside the allowed files, (d) `new Client(`/`new Pool(` from `pg` in a
test file outside `tests/helpers/db/`, (e) the string literal `privileged.json` outside
`tests/helpers/db/privileged.ts`, (f) a `process.env[...]` or `process.env.` access whose key is not
a string literal, in a test file (a computed key could spell any name), (g) an export from
`tests/helpers/db/tamper.ts` other than `withSuperuserForTamperTest` (and its types), (h) a
`child_process` call (`spawn`, `spawnSync`, `exec*`, `fork`) whose command or first argument is
`psql`, `pg_dump`, `pg_restore`, `createdb`, `dropdb` or `pg_ctl`, outside `tests/helpers/db/`. The
CLIs a tamper test runs take their arguments and environment from `t.dbCli()` (2.8), which lives in
`tests/helpers/db/`. Python twin: `tests/py/test_privileged_db_confined.py` with `ast` over
git-listed Python test files: the same names, a non-literal `os.environ[...]`/`os.environ.get(...)`
/`os.getenv(...)` key, `subprocess` calls of the same CLIs outside `tests/py/helpers/`, and the
fixture name `granivan_privileged_env` used as a parameter or a `request.getfixturevalue` argument
outside the three places of 2.10. Planted strings in the test.

What these guards do not do: they read source text. A test that writes a helper module at run time,
or loads code with `eval`, escapes them. Confinement of the superuser is by guard and by keeping the
values out of the worker environment, not by the operating system: every worker runs as the same OS
user as the global setup and could read `privileged.json` if it named the path (2.8, "What confines
the superuser").

### 2.12 The grant manifest

`packages/db/src/grants.ts`:

```ts
export type GroupRole = RoleBase;
export type TablePrivilege = 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE' | 'TRUNCATE' | 'REFERENCES' | 'TRIGGER' | 'MAINTAIN';
export type ColumnPrivilege = 'SELECT' | 'INSERT' | 'UPDATE' | 'REFERENCES';
export interface TableGrants {
  readonly table: string;
  readonly testOnly: boolean;                                                        // the authority fixtures
  readonly tablePrivileges: Partial<Record<GroupRole, readonly TablePrivilege[]>>;
  readonly columnPrivileges: Partial<Record<GroupRole, Partial<Record<ColumnPrivilege, readonly string[]>>>>;
}
export const GRANTS: readonly TableGrants[];
export const SCHEMA_USAGE: readonly GroupRole[];    // the nine bases of the prompt's list (2.4); not the four Q12 extras
export interface SecurityDefinerFunction {
  readonly schema: string;
  readonly name: string;
  readonly identityArgs: string;                    // pg_get_function_identity_arguments, e.g. 'text, text'
  readonly reason: string;                          // why it must run as its owner
  readonly executableBy: readonly GroupRole[];      // EXECUTE is granted to these and nobody else
  readonly writesAuthorityTables: readonly string[];// authority tables its body names (2.5 guard)
  readonly readsBrokerAccountNumber: false;         // a literal type: an entry cannot say true
}
export const SECURITY_DEFINER_FUNCTIONS: readonly SecurityDefinerFunction[];   // [] in 0c; 0d adds the ledger_status writer (OD-86)
```

`readsBrokerAccountNumber: false` is a type, so an entry that reads the number does not compile; the
catalog test (3.1) also refuses an entry whose `prosrc` names `broker_account_number` (whole word,
any case). That text check is a tripwire, for the same `pg_depend` reason as in 2.5.

Content after 0c:

| Table | Table-level | Column-level |
|---|---|---|
| `database_binding` | none (0e grants SELECT to the roles it connects with, plan §5.7) | — |
| `account` | none | SELECT (`account_id`, `alias`, `binding`): `desk`, `worker`, `validator_review`, `model_read`, `notifier`, `registrar`, `updater`; SELECT (+ `broker_account_number`): `validator`, `executor`; nothing for `collector`, `heartbeat`, `backtest`, `licence_purge` (Q12) |
| `owner_command` | none (Step 1g grants `executor` SELECT for its poll, `phase-01:1646-1647`) | INSERT (`command_id`, `account_id`, `body`, `assertion`): `desk` |
| `granivan_migration` | none | none |
| the seven authority fixtures (`testOnly`) | none | none |

The manifest states expectations; it generates no SQL (migrations stay forward-only and
reviewable). The effective-privilege test (3.1) compares the database with it, both ways.

### 2.12a The §3.4 matrix as SQL, per role and binding

**Cluster level, the bootstrap** (as the cluster superuser; `<b>` in `paper`, `live`; `<base>` in
the 13 bases of 2.3; the verifier computed client-side, 2.3):

```sql
-- once per cluster, per base
CREATE ROLE <base> NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
-- per base and binding
CREATE ROLE <base>_<b> LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
  IN ROLE <base> PASSWORD 'SCRAM-SHA-256$4096:<salt>$<StoredKey>:<ServerKey>';
-- per binding
CREATE ROLE migrator_<b> LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
  PASSWORD 'SCRAM-SHA-256$4096:<salt>$<StoredKey>:<ServerKey>';
CREATE DATABASE granivan_<b> OWNER migrator_<b>;
REVOKE CONNECT, TEMPORARY ON DATABASE granivan_<b> FROM PUBLIC;
GRANT CONNECT ON DATABASE granivan_<b> TO desk_<b>, worker_<b>, validator_<b>, validator_review_<b>,
  executor_<b>, model_read_<b>, notifier_<b>, registrar_<b>, updater_<b>, collector_<b>,
  heartbeat_<b>, backtest_<b>, licence_purge_<b>;
-- never to a group role, never to the other binding's LOGIN roles, never to PUBLIC
```

**Database level, the migrations** (as `migrator_<b>`; the same SQL in both databases, granted to
the group, so `<base>_paper` holds it in `granivan_paper` and `<base>_live` in `granivan_live`, and
CONNECT keeps each LOGIN role in its own database). The nine bases of the prompt's list get, from
2.4, `GRANT USAGE ON SCHEMA public TO <base>;`. No base gets SELECT on `database_binding` in 0c: the
roles that need it are the ones 0e connects with, and 0e grants it (plan §5.7, `phase-0-plan.md:465`).
The four Q12 extras get CONNECT only (Q12: "no table grants until a step needs them").

| Base | 0c grants, beyond schema USAGE | §3.4 writes, granted later by the step that builds the table | §3.4 refusals proved in 0c (42501) |
|---|---|---|---|
| `desk` | `GRANT SELECT (account_id, alias, binding) ON account TO desk;` `GRANT INSERT (command_id, account_id, body, assertion) ON owner_command TO desk;` | its session table; read projections | INSERT, UPDATE, DELETE, TRUNCATE on the seven authority fixtures (guard and test); UPDATE, DELETE, TRUNCATE on `owner_command`; every write on `account`, `database_binding`; SELECT of `broker_account_number` |
| `worker` | `GRANT SELECT (account_id, alias, binding) ON account TO worker;` | cycles, snapshots, proposals, candidate sets, exit intents, model-call records, queue tables (0f); `GRANT INSERT (…) ON trading_trigger TO worker;` (OD-88, the one authority grant the guard admits) | UPDATE, DELETE, TRUNCATE on `trading_trigger` and every write on the other six fixtures (guard and test); INSERT on `trading_trigger` is also refused today (no grant yet); `broker_account_number` |
| `validator` | `GRANT SELECT (account_id, alias, binding, broker_account_number) ON account TO validator;` | verdicts, tickets, approval requests, nonces, `mandate` and `slot_authority` (after verifying), trigger holds | every write on the 0c tables |
| `validator_review` | `GRANT SELECT (account_id, alias, binding) ON account TO validator_review;` | `review_verdict`; its model-call records and spend reservations; a slot-outage hold | every write on the 0c tables; `broker_account_number` |
| `executor` | `GRANT SELECT (account_id, alias, binding, broker_account_number) ON account TO executor;` | SELECT on `owner_command` (1g, the poll); journal, sender lease, reconciliation, `trading_state`, trigger clears and `ladder_state` (after verifying) | every write on the 0c tables; SELECT on `owner_command` |
| `model_read` | `GRANT SELECT (account_id, alias, binding) ON account TO model_read;` | none ever (read-only on cleared views, 10a0) | every write; `broker_account_number` |
| `notifier` | `GRANT SELECT (account_id, alias, binding) ON account TO notifier;` | delivery status of `alert_outbox` | every write on the 0c tables |
| `registrar` | `GRANT SELECT (account_id, alias, binding) ON account TO registrar;` | `device_registry`, in `granivan_authority` (4h) | every write on the 0c tables |
| `updater` | `GRANT SELECT (account_id, alias, binding) ON account TO updater;` | `promotion` (after verifying) | every write on the 0c tables |
| `collector` | none: CONNECT only (Q12); no schema USAGE, no column | feed records, the tape, `vendor_blob` | every privilege on every 0c table, SELECT included |
| `heartbeat` | none: CONNECT only (Q12); no schema USAGE, no column | a `DISK` hold; `alert_outbox` rows and PAGE delivery status | every privilege on every 0c table, SELECT included |
| `backtest` | none: CONNECT only (Q12); no schema USAGE, no column | backtest runs and results; ledger records of kind backtest | every privilege on every 0c table, SELECT included |
| `licence_purge` | none: CONNECT only (Q12); no schema USAGE, no column | DELETE on `vendor_blob` and licence-derived tables (6h) | every privilege on every 0c table, SELECT included |
| `migrator_<b>` | none: it owns every object of its database | schema changes only | the append-only triggers refuse it UPDATE, DELETE, TRUNCATE (tamper test) |
| `PUBLIC` | none: no CONNECT, no TEMPORARY, no schema USAGE or CREATE, no EXECUTE on any function | none | — |

The "every other role gets the three account columns" rule is the prompt's (item 4: "every other
role gets column-level SELECT on account_id, alias and binding"), read over the prompt's own list of
nine bases, which is the list it was written against; Q12, accepted by the owner, holds the four
extras to CONNECT. The SELECT refusals of `database_binding` and `owner_command` for every role but
`desk`'s INSERT are proved in 0c (3.1). The hardening item for `worker`,
`model_read` and `validator_review` ("and nothing more") is proved by the exact column matrix of
`role-grants.test.ts`. `library` gets no role here (OD-71: its own database). A later step that adds
a table adds its grants in its migration and its rows to `GRANTS` in the same pull request; the
effective-privilege test fails until both agree.

### 2.13 CI pieces outside `ci.yml`

- `.github/actions/setup/action.yml`, when `npm-install` is true, **before** `npm ci`: fetch
  `https://binaries.prisma.sh/all_commits/<commit>/debian-openssl-3.0.x/schema-engine.gz`, check
  the `.gz` sha256 and the unzipped sha256 against `.github/toolchain/prisma-schema-engine.sha256`,
  `chmod 0555`, and append to `$GITHUB_ENV`: `PRISMA_SCHEMA_ENGINE_BINARY=<path>`,
  `CHECKPOINT_DISABLE=1`, `PRISMA_HIDE_UPDATE_MESSAGE=1`. Never set
  `PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING`, and fail the step when it or any of
  `PRISMA_BINARIES_MIRROR`, `PRISMA_ENGINES_MIRROR`, `PRISMA_MIGRATION_ENGINE_BINARY`,
  `BINARY_DOWNLOAD_VERSION` is set. **After** `npm ci`: `npm exec --no -- prisma generate --no-hints`.
- `.github/toolchain/prisma-engines.commit`: `d1b3f377ca835d73fd50954a5e22128b9ebdd6b8`.
- `.github/toolchain/prisma-schema-engine.sha256` (format of `node.sha256`, `<sha256>  <name>`):
  `5827f56149193f0249b2f4b8a64e60c300c3129ed6514bad0a11c340e1cffad6  debian-openssl-3.0.x/schema-engine.gz`,
  `7116e00278a793ee13db6f0a732c1aaec10f795a37bc02e3a7df3b06b2f1311f  debian-openssl-3.0.x/schema-engine`,
  and the `linux-arm64-openssl-3.0.x` and `darwin-arm64` pairs for `scripts/db/fetch-schema-engine.ts`.
- `.github/dependabot.yml`: add `"/deploy/postgres"` to the existing docker entry's `directories`
  and an ignore `{ dependency-name: postgres, update-types: [version-update:semver-major] }` there;
  in the npm entry, ignore `prisma`, `@prisma/client`, `@prisma/adapter-pg` updates
  (`version-update:semver-major` and `version-update:semver-minor`): they move by hand with the
  engine hash, as TypeScript does. A Dependabot pull request that moves `deploy/postgres/Dockerfile`
  fails `postgres-image-pinned-once` until somebody edits the `image:` lines of `ci.yml` to the same
  reference. That is the intended behaviour (one reference, checked); `packages/db/CLAUDE.md` says how
  to finish such a pull request.
- `.gitignore`: `packages/db/src/generated/`.
- `tsconfig.json` `include` gains `"scripts/db"` and `"prisma.config.ts"`.
- `jest.config.mjs` gains `globalSetup: '<rootDir>/tests/setup/db-global-setup.ts'` and
  `globalTeardown: '<rootDir>/tests/setup/db-global-teardown.ts'`.
- Root `package.json` scripts: `db:generate` (`CHECKPOINT_DISABLE=1 PRISMA_HIDE_UPDATE_MESSAGE=1 prisma generate --no-hints`),
  `db:bootstrap`, `db:migrate`, `db:test:reap` (each `node scripts/db/<file>.ts`).

### 2.14 Codes

Raised by the database to any writer (a validator or executor write can meet them) and by the
migrate command, which the updater runs on the live path (G41). Add §6.3.1 rows in the same PR:

| Code | Raised by | Meaning |
|---|---|---|
| `APPEND_ONLY_VIOLATION` | database, to every role | UPDATE, DELETE or TRUNCATE on an append-only table (SQLSTATE 23001) |
| `ACCOUNT_BINDING_MISMATCH` | database, to every role | An account row whose binding differs from `database_binding` (SQLSTATE 23514) |
| `ACCOUNT_ID_NOT_GENERATED` **(new)** | database, to every role | An account insert that supplies `account_id` (23514) |
| `ACCOUNT_ID_IMMUTABLE` **(new)** | database, to every role | An update that changes `account_id` (23514) |
| `DATABASE_BINDING_UNKNOWN` **(new)** | migration | The migrating role or database name names no binding (P0001) |
| `LIVE_MIGRATION_NOT_ALLOWED` | migrate command | `--binding live` without the promoted-manifest flag (7d replaces the flag) |

The PostgreSQL `MESSAGE` is the code exactly; context goes into `DETAIL`, so clients map
`error.message` to the code. `packages/db/src/errors.ts` holds them as constants and a union type,
and two readers that every caller and test uses instead of reaching into an error:

```ts
export function sqlstateOf(err: unknown): string | null;
// pg's DatabaseError: err.code; Prisma (P2039 model query, P2010 raw query):
// err.meta.driverAdapterError.cause.originalCode. Probed shapes, 1.3.
export function dbCodeOf(err: unknown): DbRaisedCode | null;
// the PostgreSQL message (pg: err.message; Prisma: ...cause.originalMessage) when it is one of
// the codes above; null otherwise.
```

0e moves the literals into core's error union (plan §5.7).

Codes of tools off the order path stay in `packages/db/CLAUDE.md` (table: code, raised by,
meaning): `DB_CLIENT_CONFIG_INVALID`, `DB_PASSWORD_FILE_INVALID`, `ACCOUNT_ID_INVALID`,
`MIGRATE_ARGS_INVALID`, `MIGRATE_DATABASE_NAME_REFUSED`, `MIGRATION_NAME_INVALID`,
`MIGRATION_MISSING`, `MIGRATION_EDITED`, `MIGRATION_OUT_OF_ORDER`, `MIGRATION_FAILED`,
`BOOTSTRAP_REQUIRES_SUPERUSER`, `BOOTSTRAP_SECRETS_DIR_UNSAFE`, `BOOTSTRAP_ROLE_UNEXPECTED`,
`BOOTSTRAP_SECRET_FILE_MISSING`, `BOOTSTRAP_PASSWORD_MISMATCH`, `BOOTSTRAP_DATABASE_UNEXPECTED`,
`REAPER_NAME_REFUSED`, `HARNESS_NOT_CONFIGURED`, `HARNESS_NOT_INITIALISED`,
`HARNESS_PRIVILEGED_ROLE_REFUSED`, `HARNESS_TAMPER_OUTSIDE_TAMPER_DIR`,
`HARNESS_CONNECTION_BUDGET_EXCEEDED`, `OWNER_COMMAND_TEXT_NOT_CANONICAL`. All are new. Error classes
follow the repo pattern (`readonly code`, message prefixed by the code, as `DecimalStringError`
and `ContentIdError`).

### 2.15 Documents

- §10: add `packages/db  database client factory, repositories, grant manifest, migration runner
  (Step 0c)` and `prisma/  multi-file schema and forward-only migrations (Step 0c)`.
- Significant path rule (0a2's change-class rule; depends on 0a2 as merged): `packages/db/**`,
  `prisma/**`, `scripts/db/**`, `deploy/postgres/**` are Significant.
- §6.3.1 rows (2.14).
- `packages/db/CLAUDE.md`: how to run Postgres locally with the pinned digest, bootstrap a dev
  cluster, author a migration (draft DDL with `prisma migrate diff`, then hand-written grants,
  `appendOnlySql`; a database default goes into the schema as `@default(dbgenerated(...))`, 2.4b),
  the fixture rule for authority tables, the restore note, the codes table. Also: every Jest and
  pytest run needs Postgres, unit-only files included, because the global setup fails closed
  (`HARNESS_NOT_CONFIGURED`); a developer who runs only unit files sets `GRANIVAN_DB_HARNESS=off` in
  their own shell, and the guard of 2.11 keeps it out of CI and scripts. How to finish a Dependabot
  Postgres bump (edit the `ci.yml` `image:` lines to the new reference). The tamper-path rule for both
  languages in one table (`^(tests|packages/[^/]+/tests)/tamper/` for TypeScript, `tests/py/tamper/`
  for Python). The step that adds `granivan_authority` to the bootstrap's list extends the
  authority-grant guard to it (2.5). Step 7c changes `migrator-secret-named-only-by-db-tools` for
  `deploy/secrets.yaml` (2.11). The connection budget and how to raise `max_connections` locally.
- Root CLAUDE.md section (depends on 0a2 as merged): the harness rules (connect as the role under
  test; tamper directories only; the one superuser helper).
- Implementation note with: the reasons for each client limit; the runner choice and that it is open
  (8.1 item 1); the role shape; the Q12 reading of item 4 (2.12a); T16 as an adapt of item 1;
  the adapts of plan §5.3; the deferral of the migrator-mount item; the rollback plan and risk
  note required by the prompt.
- Schema version, for G42 and §4.15: `schemaVersion = sha256(canonicalJsonText([[name, sha256], …]))`
  over the applied migrations in order, written as lowercase hex.
  `packages/db/src/migrate/schema-version.ts` exports `schemaVersionOf(applied: readonly AppliedMigration[]): string`;
  the runner returns it, and the release manifest (7d) names it with the migration ids.

---

## 3. Tests

"Planted" means the test feeds a known-bad input to the same function the real check uses and
expects a failure (G36). Every test below runs against real Postgres unless it says unit.

### 3.1 Database tests as application roles (`tests/db/`, TS), and unit tests beside their source

| File | Assertion |
|---|---|
| `role-grants.test.ts` | Effective privileges equal `GRANTS`, both ways, for every group role, every LOGIN role of both bindings and `PUBLIC`: `has_table_privilege` for the eight table privileges (MAINTAIN on 18), `has_column_privilege` for the four column privileges on every column, `has_schema_privilege(<schema>, CREATE)` false for every schema in `pg_namespace` (not only `public`; `pg_temp_*` and `pg_toast_temp_*` excluded, TEMPORARY is checked on the database), `USAGE` on `public` true exactly for `SCHEMA_USAGE` (the nine), `has_function_privilege(EXECUTE)` false on every function outside `pg_catalog` and `information_schema` for every application role and PUBLIC, except the grants `SECURITY_DEFINER_FUNCTIONS` declares (none in 0c). Every table in `public` has a manifest entry and the reverse. Runs on each worker clone of both bindings and, read-only, on `granivan_paper` and `granivan_live` (they are migrated in CI, section 6). |
| `role-grants.test.ts` | Role attributes from `pg_roles`: the 13 groups NOLOGIN, the 26 LOGIN roles and the two migrators LOGIN; none SUPERUSER, CREATEDB, CREATEROLE, REPLICATION, BYPASSRLS; the rows of `pg_auth_members` whose `member` or `roleid` is an expected role are exactly `<base>_<b> ∈ <base>` (no prefix is ignored: tamper tests build their chains from scratch roles that touch no expected role, 3.3). Every relation, function and type in `public` is owned by `migrator_<b>`; no application role owns any object in the database (`pg_class`, `pg_proc`, `pg_type`, `pg_namespace`). |
| `role-grants.test.ts` | The harness's role-secrets directory (2.8) holds exactly the 26 files `db-<base>-<b>` of `ROLE_BASES` × `BINDINGS`, each a regular file of mode `0400` without a trailing newline; no `db-migrator-*` file and no superuser file is in it. |
| `role-grants.test.ts` | Database ACLs: for `granivan_paper`, `granivan_live` and every `granivan_test_*` database of the matching binding, `has_database_privilege(role, db, 'CONNECT')` is true exactly for the LOGIN roles of that binding; for `postgres` and `template1`, CONNECT is false for every application role, every migrator and PUBLIC (the bootstrap's step 5, 2.3); `TEMPORARY` and `CREATE` false for every application role and PUBLIC on all of them. |
| `role-grants.test.ts` | One test per (role base, binding) for the permitted write that exists after 0c: `desk_<b>` INSERT into `owner_command` (via `OwnerCommandRepository.append`) succeeds. |
| `forbidden-writes.test.ts` | `test.each` over every LOGIN role of both bindings: INSERT, UPDATE, DELETE on `account`, `database_binding`, `owner_command` (except desk's INSERT) and TRUNCATE on each are refused with SQLSTATE `42501`; `SELECT` on `database_binding` and on `owner_command` is refused `42501` for every role (0e and 1g grant them); `collector_<b>`, `heartbeat_<b>`, `backtest_<b>`, `licence_purge_<b>` reading `account_id` from `account` are refused `42501` (no schema USAGE, Q12). |
| `authority-grants.test.ts` | Real repository: `authorityGrantViolations` returns `[]` on both templates' clones; and `test.each` over `desk_<b>`, `worker_<b>` × seven fixture tables × INSERT, UPDATE: the write is refused with `42501`. `worker_<b>` INSERT into `trading_trigger` is also refused today (no grant exists); the guard permits a later grant (OD-88). |
| `account-seam.test.ts` | `worker_<b>`, `desk_<b>`, `validator_review_<b>`, `model_read_<b>`: `SELECT * FROM account` and `SELECT broker_account_number FROM account` fail with `42501`; `SELECT account_id, alias, binding` succeeds and returns the seeded rows; `AccountRepository.listVisible` works; `tx.account.findMany()` without select fails `42501`. `validator_<b>` and `executor_<b>` read `broker_account_number`. Catalog: no view in any schema depends on `account.broker_account_number` (`pg_depend` on the column's `attnum`); the SECURITY DEFINER functions (`prosecdef`) outside `pg_catalog` and `information_schema` equal `SECURITY_DEFINER_FUNCTIONS` by schema, name and identity arguments, both ways (empty in 0c); each one's EXECUTE grantees equal its `executableBy`; no listed function's `prosrc` names `broker_account_number` (whole word, any case; a tripwire, since `pg_depend` records nothing for a PL/pgSQL body). The comparison function is unit-tested with planted catalog rows: an unlisted function, a listed one with an extra grantee, a listed one whose source names the column. Every application role's INSERT into `account` fails `42501` (plan: prove the mismatch through the tamper helper). |
| `owner-command.test.ts` | `desk_<b>` appends with a fresh `randomUUID()` through `OwnerCommandRepository.append` (no role can read the row back in 0c; the stamp is checked in tamper, 3.2 `owner-command-stamp.test.ts`); `desk_<b>` `SELECT` on `owner_command` fails `42501`; an assertion text that is not canonical (`'{"b":1,"a":2}'`) is refused by the repository with `OWNER_COMMAND_TEXT_NOT_CANONICAL` before any statement is sent (a spy on the transaction client's `$executeRaw` records no call); desk naming `received_at` or `body_hash` fails `42501`; `INSERT … RETURNING` by desk fails `42501`; a body `[1]` fails `23514` on `owner_command_body_is_object`; a null `account_id` is accepted (binding-wide); UPDATE, DELETE, TRUNCATE fail `42501` for every LOGIN role. |
| `append-only.test.ts` | For every model tagged `@append-only` (today `OwnerCommand`, `DatabaseBinding`): both triggers exist, `tgenabled = 'O'`, call `granivan_append_only_refuse`; every table with such triggers is tagged. The function's `prosrc` hash equals the hash recorded in the test (a changed body is a reviewed change). Also: `granivan_append_only_refuse` and `granivan_make_append_only` have no EXECUTE for PUBLIC. |
| `schema-hygiene.test.ts` | As `desk_<b>`, `worker_<b>` and `model_read_<b>`: `CREATE FUNCTION public.f()` → `42501`; `CREATE TEMP TABLE` → `42501`; `CREATE FUNCTION pg_temp.f()` → `42501`; `CREATE SCHEMA s` → `42501`; `CREATE TABLE public.t()` → `42501`. `desk_<b>` connecting to `postgres` and to `template1` fails `42501` (no CONNECT, bootstrap step 5; the probe on 16.15 showed both open before the revoke, 1.3 rev). Catalog: no column of type `real`, `double precision` or `money` in any non-system schema, and no `integer` or `smallint` column whose name matches `DB_MONEY_NAME_WORDS` (2.7). |
| `cross-binding.test.ts` | `worker_paper` connecting to `granivan_live` and to the live clone fails with `42501` ("User does not have CONNECT privilege"); `desk_live` to `granivan_paper` likewise; a group role name (`desk`) with any password is refused `28P01` (a NOLOGIN role has no password, so SCRAM fails before `rolcanlogin` is read: probed on 16.15, server log "User \"desk\" has no password assigned", 1.3 rev); `rolcanlogin = false` itself is asserted in `role-grants.test.ts`. |
| `login-auth.test.ts` | `createDbClient` for `desk_paper` with a password file holding a wrong password: the first transaction rejects with SQLSTATE `28P01`; with an empty file: `DB_PASSWORD_FILE_INVALID` before any socket; with a file of mode 0644: `DB_PASSWORD_FILE_INVALID`. With the right file: `SELECT current_user` is `desk_paper`. Server side: a raw `pg.Client` for `desk_paper` with no password fails with `SASL: SCRAM-SERVER-FIRST-MESSAGE: client password must be a string` (the server asked for SASL; probed, 1.3 rev); and `tests/helpers/db/startup-probe.ts` sends a bare StartupMessage over TCP to the harness host for every expected LOGIN role (26 plus the two migrators) and asserts the server answers `AuthenticationSASL` (`R`, code 10) offering only `SCRAM-SHA-256`, never `AuthenticationOk`, cleartext or MD5 (on 16.15: `{"type":"R","code":10,"mechs":["SCRAM-SHA-256"]}`). The probe sends no password and reads one message. |
| `database-binding.test.ts` | Every LOGIN role's SELECT, UPDATE, DELETE and TRUNCATE on `database_binding` fail `42501` (no role reads it until 0e). The value itself is read by the migrator in tamper (`real-databases.test.ts`, and `migration-runner.test.ts` on clones). |

| `migrate-command.test.ts` |
| `migrate-command.test.ts` | `node scripts/db/migrate.ts --binding live --host 127.0.0.1 --port <p> --secrets-dir /nonexistent` exits 2 with `LIVE_MIGRATION_NOT_ALLOWED` (not `DB_PASSWORD_FILE_INVALID`, which proves the order); `--password-file x` → `MIGRATE_ARGS_INVALID` (the flag does not exist); `--binding paper --i-am-applying-a-promoted-manifest` → `MIGRATE_ARGS_INVALID`; `--database granivan_live --binding paper` → `MIGRATE_DATABASE_NAME_REFUSED`; `--password x` → `MIGRATE_ARGS_INVALID`. No database is touched (the child runs under the network guard's preload; no superuser needed). The success path, paper and live with the flag, is `tests/tamper/migrate-command-applies.test.ts` (3.2) and CI's migrate steps (section 6). |
| `packages/db/src/client-options.test.ts` (unit) | `parseDbClientOptions` refuses each missing field by name, a role suffix that disagrees with the binding, a `migrator_*` role, a database name outside the two patterns, `lockWaitTimeoutMs >= transactionTimeoutMs`, out-of-range numbers; accepts a full valid object. Type test: `OwnerCommandRepository.append(rootClient, …)` is a `@ts-expect-error`. |
| `scripts/db/lib/scram.test.ts` (unit) | `scramVerifier` output matches the verifier grammar; `scramVerifies` true for its own password and false for another; `parseScramVerifier` refuses MD5 and garbage. Cross-check in tamper (3.2) against a verifier PostgreSQL computed. |
| `scripts/db/lib/reaper-plan.test.ts` (unit) | `planReap` with planted rows: a stale marked test database is dropped; a fresh one, one without marker, one with an unparsable comment, one whose marker's `createdAt` is not an ISO 8601 timestamp, one in use, `granivan_paper` and `granivan_live` with stale-looking markers are kept with their reasons. The age is `serverNow − createdAt`: a row whose `serverNow` is 7201 s after `createdAt` is dropped and 7200 s kept, whatever the runner's clock reads (the test fakes no runner clock and passes none). |
| `tests/guards/lib/authority-grants.test.ts` (unit) | `defaultGuardedRoles('paper')` is exactly `['desk', 'worker', 'desk_paper', 'worker_paper']`; the SECURITY DEFINER rule over planted catalog rows: an unlisted function a guarded role may execute is one violation; a listed one whose `prosrc` names `mandate` without declaring it is one; a listed one that declares it is none. |
| `tests/helpers/db/harness-budget.test.ts` (unit) | The budget check of 2.8 step 7: `maxWorkers` 4 on 100 / 3 / 0 passes (40 + 4 ≤ 97), 15 fails `HARNESS_CONNECTION_BUDGET_EXCEEDED` (106 > 97), and the reserved settings are subtracted. |
| `packages/db/src/migrate/schema-version.test.ts` (unit) | `schemaVersionOf` changes when a name or a file hash changes and when order changes; equal input gives equal output. |
| `packages/db/src/migrate/files.test.ts` (unit) | `listMigrations` refuses a bad name (`MIGRATION_NAME_INVALID`), sorts lexically, hashes file bytes. |
| `packages/db/src/errors.test.ts` (unit) | `sqlstateOf` and `dbCodeOf` read a planted `pg` `DatabaseError`-shaped object and a planted Prisma `P2039` and `P2010` object (the shapes recorded in 1.3); an unrelated error gives `null`; a message that is not one of the codes gives `null` from `dbCodeOf`. A live cross-check is in `account-seam.test.ts` (the `findMany()` refusal) and `owner-command.test.ts`. |

### 3.2 Tamper tests (`tests/tamper/`, TS, superuser or migrator through the tamper helpers)

| File | Assertion |
|---|---|
| `account-binding.test.ts` | Through `t.migrator(b, …)`, on the clones and again on `granivan_paper` and `granivan_live` themselves (each case in a transaction rolled back, so no row is left in a real database): as `migrator_paper` on paper: an insert with `binding = 'LIVE'` fails `23514` `ACCOUNT_BINDING_MISMATCH` (refused, so no LIVE row exists); as `migrator_live` on live: `binding = 'PAPER'` fails the same. The real names exercise the `db = 'granivan_' || lower(b)` branch of the binding migration, which no clone reaches. An UPDATE that sets `binding = 'LIVE'` on a paper row fails the same. A supplied `account_id` fails `ACCOUNT_ID_NOT_GENERATED`; changing it fails `ACCOUNT_ID_IMMUTABLE`. |
| `account-id-random.test.ts` | In one transaction, rolled back: insert a PAPER account with number `TESTSAME01`, read its id, delete it, insert again with the same number, read the second id. The ids differ, both match the UUID v4 pattern, and neither equals the SHA-256 (hex or base64) or MD5 hex of the number, in any letter case. Then 1000 inserts in a rolled-back transaction: all ids distinct. |
| `append-only-owner.test.ts` | As `migrator_<b>` (the owner) and as the superuser: UPDATE, DELETE and TRUNCATE on `owner_command` and `database_binding` fail `23001` `APPEND_ONLY_VIOLATION`; `TRUNCATE account CASCADE` fails the same (cascade reaches `owner_command`). |
| `authority-grant-planted.test.ts` | Through `t.scratchDatabase('paper', …)`, a scratch clone of the paper template; copy `prisma/migrations` plus one planted migration from `tests/fixtures/migrations-planted/` into a temp directory; run `applyMigrations` as `migrator_paper`; run `authorityGrantViolations`. Cases: `GRANT INSERT ON trading_trigger TO worker` → `[]` (passes, OD-88); `GRANT UPDATE ON trading_trigger TO worker` → one violation; `GRANT INSERT ON trading_trigger TO desk` → one; `GRANT UPDATE ON trading_trigger TO desk` → one; `GRANT INSERT ON mandate TO desk` → one; `… TO worker` → one; `GRANT INSERT (id) ON mandate TO desk` (column-level) → one; `GRANT INSERT ON mandate TO desk_paper` → one. Role chain, built from scratch roles so that no shared role's membership changes while other workers read it: the superuser creates `granivan_test_role_<hex12>_a NOLOGIN` and `granivan_test_role_<hex12>_b LOGIN IN ROLE …_a`, grants `INSERT ON mandate` to `_a`, and calls `authorityGrantViolations(conn, 'paper', ['…_b'])` → one violation; the same call with `defaultGuardedRoles('paper')` → `[]`. SECURITY DEFINER: a planted migration creating `public.f()` `SECURITY DEFINER` whose body inserts into `mandate`, with `GRANT EXECUTE ON FUNCTION public.f() TO worker` → one `EXECUTE` violation (not on the allowlist); the same with a planted allowlist entry that omits `mandate` from `writesAuthorityTables` → one; with an entry that declares it → none. Scratch roles and databases are dropped in `finally`. |
| `migration-runner.test.ts` | On a scratch clone (`t.scratchDatabase`): re-running the runner applies nothing; a renamed applied file → `MIGRATION_MISSING`; an edited applied file → `MIGRATION_EDITED`; a new file sorting before the newest applied → `MIGRATION_OUT_OF_ORDER`; a failing file → `MIGRATION_FAILED` and its row absent (rolled back); running as the superuser → `DATABASE_BINDING_UNKNOWN` on a fresh database (migrations must run as a migrator); `migrator_paper` on a database named `…_live` → `DATABASE_BINDING_UNKNOWN`. |
| `bootstrap-idempotent.test.ts` | Snapshot, limited to what the bootstrap owns so that another worker's scratch roles and databases cannot change it: `pg_authid` rows of every expected role (name, attributes, `rolpassword`), the `pg_auth_members` rows whose `member` or `roleid` is an expected role, the `pg_database` rows of `granivan_paper`, `granivan_live`, `postgres` and `template1` (`datname`, `datdba`, `datacl`), and every secret file (bytes, mode, size, mtime, inode). Catalog: every expected LOGIN role's `rolpassword` matches `^SCRAM-SHA-256\$4096:[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$` and every group role's is NULL; `pg_hba_file_rules` is read and its rows' `type`, `database`, `user_name`, `address` and `auth_method` are attached to the test output (shape only: no row carries a secret), because what the 18.7 image ships is read on the first CI run. Run the bootstrap CLI with `t.dbCli()` and the CI secrets directory: exit 0, plan empty; snapshot equal. Run with a copy of the directory missing one file: `BOOTSTRAP_SECRET_FILE_MISSING`, snapshot equal. With one file's content changed: `BOOTSTRAP_PASSWORD_MISMATCH`, snapshot equal. With a directory of mode 0755: `BOOTSTRAP_SECRETS_DIR_UNSAFE`. As a non-superuser (`desk_paper` credentials): `BOOTSTRAP_REQUIRES_SUPERUSER`. |
| `bootstrap-fresh.test.ts` | On a scratch cluster state: not possible without a second cluster, so instead the superuser creates two scratch roles through the bootstrap's lib functions with a temp secrets dir and role names under a test prefix (`granivan_test_role_<hex12>_*`, in no group and granted to no role, dropped after): files are `0400`, no trailing newline, 43 characters; `rolpassword` is SCRAM; a file-only role is created from its file; logging in with the file's password works. (The CLI's full run is covered by CI's bootstrap step and the idempotence test.) |
| `scram-crosscheck.test.ts` | The superuser creates a scratch role with `PASSWORD 'known'` (PostgreSQL computes the verifier); `scramVerifies('known', rolpassword)` is true and `scramVerifies('other', …)` false. |
| `reaper.test.ts` | The superuser creates `granivan_test_c_<rand>_paper_w1` with a marker 3 hours old (by the server clock: `clock_timestamp() - interval '3 hours'`), one with a fresh marker, one `granivan_test_nomarker_<rand>`, one whose COMMENT is `not json at all`, one whose marker's `createdAt` is `yesterday`, and sets a stale-looking marker COMMENT on `granivan_paper`; runs the reaper CLI with `t.dbCli()`; the run exits 0 (the bad comments do not abort the listing), the stale one is gone, the other five and `granivan_paper` remain; the COMMENT on `granivan_paper` is cleared in `finally`. |
| `superuser-helper.test.ts` | `withSuperuserForTamperTest` works here (returns `current_user` = the superuser), proving the helper itself; `t.migrator('paper')` returns `current_user = migrator_paper` and is closed when the context ends. |
| `owner-command-stamp.test.ts` | `desk_<b>` appends through the repository a body given with keys out of order; `t.migrator(b)` reads the row: `body` is the canonical text (`canonicalJsonText` of the value), `received_at` within the database's last minute (compared with `clock_timestamp()` in the same query), `body_hash` equals `contentId('granivan.owner-command/1', parseJson(body))` from `packages/core` (the Python test checks the same). |
| `real-databases.test.ts` | `t.migrator('paper')` on `granivan_paper` reads `database_binding` = `PAPER`, and `t.migrator('live')` on `granivan_live` reads `LIVE`; both databases' `granivan_migration` rows equal the repository's migration list in order with matching hashes. Fails if CI's migrate steps (section 6) did not run. |
| `migrate-command-applies.test.ts` | In `t.scratchDatabase(b, …, { empty: true })` for each binding: the migrate CLI with `t.dbCli()`'s `--secrets-dir` and `--database <scratch>` (and `--i-am-applying-a-promoted-manifest` for live) exits 0, prints one JSON line naming every migration as applied, and the database's `database_binding` reads the binding; a second run exits 0 and applies nothing. |
| `prisma-schema-matches-migrations.test.ts` | On a scratch clone of each template: writes a temporary `prisma.config.ts` under the run directory whose datasource is the scratch database as `migrator_<b>` (the password comes from `t.dbCli()`, so it reaches the schema engine's process; acceptable on a throwaway cluster, 8.1 item 1), runs `prisma migrate diff --from-config-datasource --to-schema prisma/schema --exit-code --config <temp>` and expects exit 0 with "-- This is an empty migration." (probed: 4 `DROP DEFAULT` lines before the 2.4b defaults, empty after, 1.3 rev). Planted: a copy of `prisma/schema` without `@default(dbgenerated("clock_timestamp()"))` on `Account.createdAt` exits 2. |
| `parallel-workers.test.ts` | Spawns a child Jest with `env` = the parent's environment plus `t.dbCli().env` (the child runs the full harness, which needs the privileged values the parent removed from workers, 2.9), `--maxWorkers=2 --workerIdleMemoryLimit=1GB --cacheDirectory <runDir>/jest-child-cache-<hex12> --testMatch '**/tests/fixtures/db-parallel/*.fixture.ts'`. `--workerIdleMemoryLimit` makes Jest 30.5.2 use workers even when cached timings say the tests are fast (`shouldRunInBand`, `@jest/core` build `index.js:3624-3659`; probed: without it the second run on the same cache ran in band and the fixtures timed out, with it three runs used two workers, 1.3 rev). Fixtures `a` and `b` each write `{ worker: JEST_WORKER_ID, database: current_database() }` into `$GRANIVAN_PARALLEL_OUT/<a\|b>.arrived`, then wait (up to 30 s) for the other's file. The child is run twice on the same cache directory. Each run: two different worker ids, two different database names, both clones of that child's own run, and the child's teardown removed them. |

### 3.3 Guards (`tests/guards/`)

Each guard in the table of 2.11 runs against the repository and against its planted inputs, and
`tests/guards/workflows.test.ts` gains the service-image check. Unit test for `assertTamperCaller`:
paths under `tests/tamper/` and `packages/ledger/tests/tamper/` pass; `tests/db/x.test.ts`,
`tests/tamperx/a.test.ts`, `tests/py/tamper/test_x.py` (the TypeScript rule does not admit Python
paths; pytest's helper has its own rule and its own test, 3.4) and `undefined` throw
`HARNESS_TAMPER_OUTSIDE_TAMPER_DIR`.

`tests/guards/deferrals.test.ts` (existing) covers the marker added in 4.

Authority writes widened per T22: `authority-grants.test.ts` runs DELETE and TRUNCATE as well as
INSERT and UPDATE for `desk_<b>` and `worker_<b>` on each fixture table (42501 each), and
`authority-grant-planted.test.ts` adds `GRANT DELETE ON trading_trigger TO worker` → one violation
and `GRANT TRUNCATE ON trading_trigger TO worker` → one violation. Each planted migration is named
`99991231235959_<case>` so it sorts after every real migration (the scratch clone already holds
them; an earlier name would be `MIGRATION_OUT_OF_ORDER`). Its scratch databases come from
`t.scratchDatabase`, and its planted roles are named `granivan_test_role_<hex12>_<x>` and dropped
in `finally`. No tamper test grants anything to, or makes a member of, an expected role: a scratch
role is granted only to another scratch role. So `role-grants.test.ts` and the bootstrap's
membership check read every edge that touches an expected role and ignore no prefix, and
`bootstrap-idempotent.test.ts`'s snapshot stays equal while another worker's tamper test holds
scratch roles (its snapshot reads expected roles and the four databases only). The bootstrap still
refuses `BOOTSTRAP_ROLE_UNEXPECTED` for an expected role with an unexpected membership, which is the
production check; weakening it for a test prefix was the checker's other option and is rejected
(section 9). The only cluster-wide reader of role names is `role-grants.test.ts`'s check that no
unexpected role holds CONNECT on a `granivan_*` database, and scratch roles hold none.

### 3.4 Python tests

| File | Assertion |
|---|---|
| `tests/py/db/test_role_connections.py` | Through `db_as`: `desk` paper inserts into `owner_command` (no RETURNING) and its `SELECT` on `owner_command` raises `DbError` with `sqlstate == "42501"`; `worker` `SELECT *` on `account` raises `42501`; `worker` paper connecting to the live database raises `42501`; every role's `SELECT` on `database_binding` raises `42501`. |
| `tests/py/db/test_harness_refusals.py` | `connect_as(db, "migrator", …)` and `"postgres"` raise `HarnessError` `HARNESS_PRIVILEGED_ROLE_REFUSED`. |
| `tests/py/tamper/test_superuser_helper.py` | `superuser_for_tamper_test` works here; and an UPDATE on `owner_command` as the superuser raises `23001` `APPEND_ONLY_VIOLATION`. |
| `tests/py/tamper/test_owner_command_stamp.py` | `desk` paper inserts a canonical body; the superuser reads the row: `body_hash` equals `granivan_core.content_id("granivan.owner-command/1", value)` of the parsed body (the cross-language check of the TypeScript `owner-command-stamp.test.ts`); the paper database's `database_binding` is `PAPER`, the live one `LIVE`. |
| `tests/py/test_tamper_path.py` | The Python helper's rule: `tests/py/tamper/test_x.py` passes; `tests/py/db/test_x.py`, `tests/tamper/x.test.ts` and `None` raise `HarnessError` `HARNESS_TAMPER_OUTSIDE_TAMPER_DIR`. |
| `tests/py/test_privileged_db_confined.py` | AST guard over git-listed Python test files: imports of `helpers.tamper` outside `tests/py/tamper/`, the privileged names of 2.11, a non-literal environment key, a spawned `psql`-family CLI outside `tests/py/helpers/`, and the fixture name `granivan_privileged_env` outside its three places are refused; planted source strings fail. |
| `py/core/tests/test_testing_postgres.py` | Unit: `DbError` mapping from an `asyncpg.PostgresError` subclass instance; `HarnessError` codes; `connect_as` argument validation without a socket. |

### 3.5 Behaviour proved by CI steps rather than a test

The bootstrap's first run (CI step) creating every role and both databases is covered by the
effective-privilege test, which fails if any role or database is missing. The migrate steps that
follow it (section 6) are covered by `tests/tamper/real-databases.test.ts`, which fails if either
real database carries no migrations. The reaper step proves
nothing by itself (plan note); `reaper.test.ts` does.

---

## 4. Hardening map

| Hardening item (`phase-00:1082-1096`) | Ticked by |
|---|---|
| Every §3.4 role exists once per binding, none owns a table or holds TRUNCATE, no cross-binding CONNECT | `tests/db/role-grants.test.ts` (attributes, ownership, TRUNCATE in the matrix, database ACLs), `tests/db/cross-binding.test.ts`. Reading: §3.4 lists `migrator` too, and `migrator_<b>` owns every object of its database, so it holds TRUNCATE by ownership. The item is read over the application roles; for the migrator, the append-only triggers refuse its TRUNCATE on every append-only table (`tests/tamper/append-only-owner.test.ts`), and `account`'s TRUNCATE reaches `owner_command` by cascade and is refused the same way. The PR states this reading. |
| Each forbidden write in §3.4 that exists after this step is refused with 42501 | `tests/db/forbidden-writes.test.ts`, `tests/db/authority-grants.test.ts`, `tests/db/owner-command.test.ts` |
| A migration granting INSERT on `mandate` to `desk` or `worker` fails the migration guard | `tests/tamper/authority-grant-planted.test.ts` (two cases) |
| Worker INSERT on `trading_trigger` passes; worker UPDATE, or desk INSERT or UPDATE, fails (OD-88) | `tests/tamper/authority-grant-planted.test.ts` (four cases) |
| A LOGIN role with a wrong or no password is refused; a second bootstrap run changes no password | `tests/db/login-auth.test.ts` (`28P01`; empty file refused by the client; server side: a client with no password meets the server's SASL request, and a raw StartupMessage for each of the 28 LOGIN roles is answered with SCRAM-SHA-256 only), `tests/db/cross-binding.test.ts` (group role name, `28P01`), `tests/tamper/bootstrap-idempotent.test.ts` (byte-identical `rolpassword` and files; every LOGIN role's `rolpassword` a SCRAM-SHA-256 verifier, every group role's NULL) |
| `broker_account_number` unreadable to worker, desk, validator_review, model_read, including `SELECT *`; no table-level SELECT on `account` | `tests/db/account-seam.test.ts`, `tests/db/role-grants.test.ts` |
| `account_id` is random, never derived from or a hash of the broker number | `tests/tamper/account-id-random.test.ts`; the trigger refusing supplied ids (`tests/tamper/account-binding.test.ts`); the repository has no id parameter (type) |
| worker, model_read, validator_review hold column SELECT on `account_id`, `alias`, `binding` and nothing more; desk and worker writing a fixture authority table are refused with 42501, except a worker INSERT into `trading_trigger` | `tests/db/role-grants.test.ts` (column matrix, exact), `tests/db/authority-grants.test.ts` |
| A LIVE account in `granivan_paper`, and a PAPER account in `granivan_live`, are refused with `ACCOUNT_BINDING_MISMATCH` | `tests/tamper/account-binding.test.ts` (on the clones and on `granivan_paper` and `granivan_live`, which CI migrates with the migrate CLI before the tests, section 6; the real names are the only databases that reach the `granivan_<b>` branch of the binding check), `tests/tamper/real-databases.test.ts` |
| No application role can create an object in any schema | `tests/db/schema-hygiene.test.ts` (public, pg_temp, new schema; no CONNECT to `postgres` or `template1`), `tests/db/role-grants.test.ts` (CREATE false on every schema in `pg_namespace`; TEMPORARY and CREATE on every trading and maintenance database). The bootstrap revokes CONNECT and TEMPORARY on `postgres` and `template1` from PUBLIC (2.3 step 5): before that, every application role could connect to both and create temp tables and `pg_temp` functions in `postgres` (probed on 16.15, 1.3 rev). Scope: the databases of this cluster that exist after the bootstrap; a database somebody adds later by hand is not covered. |
| … the migrator credential is mounted in no service | **Deferred (dated), with what can be proved now shipped.** No process, configuration or Compose file exists until 0e and 7b (plan §5.3, owner-accepted). Marker in the hardening list: `<!-- (deferral marker) 2027-01-31 0e adds the guard that no process schema or deploy/config file declares a db-migrator-* secret; 7b/7c extend it to compose -->`. The date is a review date; a PR that has not landed 0e by then moves it with a reason. Proved now: `tests/guards/migrator-secret-named-only-by-db-tools.test.ts` (no file outside the database tools names the migrator or its file, planted Compose and config documents fail); the migrator's file is not in the role-secrets copy the Jest workers and pytest bodies get (`role-grants.test.ts` lists that directory: exactly the 26 application files); the privileged-connection guards of 2.11. |
| UPDATE, DELETE and TRUNCATE on an append-only table fail for every role, the owner included | `tests/db/forbidden-writes.test.ts` (26 LOGIN roles, 42501), `tests/tamper/append-only-owner.test.ts` (owner and superuser, `APPEND_ONLY_VIOLATION`), `tests/db/append-only.test.ts` (triggers present and enabled) |
| Migrating `granivan_live` without the flag is refused with `LIVE_MIGRATION_NOT_ALLOWED` | `tests/db/migrate-command.test.ts` |
| A float column, or a numeric money column, fails the schema guard | `tests/guards/money-columns-are-integer-minor-units.test.ts` (planted), `tests/db/schema-hygiene.test.ts` (catalog) |
| Tests connect as the role under test; a superuser connection outside `withSuperuserForTamperTest` under `tests/tamper/` fails the harness guard | `tests/guards/privileged-db-connections-confined.test.ts` (planted; `tamper.ts` exports one name; no `privileged.json` literal, computed env key or spawned `psql` outside the helpers), `assertTamperCaller` unit test, `tests/py/test_privileged_db_confined.py`, `tests/py/test_tamper_path.py`. Confinement is by guard and by keeping the values out of the worker environment, not by the operating system (2.8, "What confines the superuser"). |
| The reaper drops a stale test database and never touches `granivan_paper` or `granivan_live` | `tests/tamper/reaper.test.ts`, `scripts/db/lib/reaper-plan.test.ts` (unit) |

Prompt test list items not in the hardening list are in section 3: two Jest workers in parallel
(`tests/tamper/parallel-workers.test.ts`: a tamper test, because its child runs the full harness and
needs the privileged values, which reach it only through the tamper context; run twice on one Jest
cache so the in-band fallback cannot hide), application role creating a function in public
(`schema-hygiene.test.ts`), `worker_paper` to `granivan_live` (`cross-binding.test.ts`), desk
INSERT on `owner_command` and UPDATE/DELETE/TRUNCATE for every role (`owner-command.test.ts`,
`forbidden-writes.test.ts`, `append-only-owner.test.ts`).

---

## 5. Dependencies and pins

All read 2026-12-09. "Draft" means `/tmp/claude-0/s/375971675767/scratchpad/prep/0c-registry-facts.md`
(read 19:04-19:20 UTC, with its commands); "today" means a read I made for this spec. I re-read at
20:53 UTC: `npm view <pkg> dist-tags` for `prisma` (`latest` `8.0.0-rc.42`, `prev` `7.10.1`),
`@prisma/client`, `@prisma/adapter-pg`, `@prisma/engines` (`latest` `7.10.1` each), `pg` and
`@types/pg` (`latest` `8.23.1`), `effect` (`prev` `3.22.6`, `latest` `4.2.1`); `npm view
@prisma/engines@7.10.1 dependencies` (`@prisma/engines-version 8.1.0-1.d1b3f377…`);
`npm view @prisma/config@7.10.1 dependencies` (`effect 3.20.0`); PyPI JSON for `asyncpg` and
`asyncpg-stubs` (versions, licences, `requires_dist` and the cp312 wheel hashes below, unchanged);
Docker Hub as in 1.3 (index digest confirmed; then rate-limited). Downloads are in
`prep2/dl/0c-final/`. Where a value below rests on the draft only, the row says so.

**Where this spec relies on the registry draft.** The platform digests of the Postgres image; the
`npm audit` result with and without the `effect` override and the advisory id; the licence list of
the resolved 156-package tree (the four exceptions); the engine download code paths
(`PRISMA_SCHEMA_ENGINE_BINARY`, the mirror variables, the sidecar-only hash check); the three
telemetry channels; the config-candidate order; the argv exposure of the datasource URL (T1). I
re-checked the engine hashes for `debian-openssl-3.0.x` myself (1.3 header) and the npm, PyPI and
index-digest values above; the rest is the draft's, cited as such.

| Item | Exact pin | Licence | Source | Confidence |
|---|---|---|---|---|
| Postgres image | `postgres:18.7-trixie@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328` (index; amd64 `sha256:32f5fdbf4d27ebe0d4552313126a593400f40b21bff207e43617b2305838bce3`, arm64 `sha256:a86f3436d25922261becd750696f3d8212ee14164b87793f408c85011cad3b5a`) | PostgreSQL Licence (image contents; not re-read today) | today: `docker-content-digest` of `manifests/18.7-trixie` and `manifests/18.7` on `registry-1.docker.io` both returned the index digest; `latest` returned `sha256:4ea94de5…c00e` (19.0). Platform digests: draft §1 | high (index, today); high (platforms, draft) |
| `prisma` (devDependency) | `7.10.1` | Apache-2.0 | today: `npm view prisma dist-tags` (`latest` = `8.0.0-rc.42`, `prev` = `7.10.1`); deps `@prisma/config 7.10.1`, `@prisma/engines 7.10.1`, `postgres 3.4.7`, `mysql2 3.24.4`, `@prisma/dev 0.24.17`, `@prisma/studio-core 0.33.0`; engines `node ^20.19 || ^22.12 || >=24.0`; `preinstall` script; integrity `sha512-GoVeErHG…OvjNcQ==` | high |
| `@prisma/client` | `7.10.1` | Apache-2.0 | today: `npm view` (`latest` 7.10.1); peer `prisma *`, `typescript >=5.4.0`; no install script; integrity `sha512-5tgAbFGh…/Owo99Mx0+cr0j1FOrxkYBMuyhaQ==` | high |
| `@prisma/adapter-pg` | `7.10.1` | Apache-2.0 | today: deps `pg ^8.16.3`, `@types/pg ^8.16.0`, `postgres-array 3.0.4`, `@prisma/driver-adapter-utils 7.10.1` | high |
| `pg` | `8.23.1` | MIT | today: `npm view pg` (`latest` 8.23.1); integrity `sha512-aL96AHAN…izDoQ==` | high |
| `@types/pg` | `8.23.1` | MIT | today: `dist-tags.latest = 8.23.1` | high |
| npm override `effect` | `3.22.6` | MIT | today: `@prisma/config@7.10.1` pins `effect 3.20.0`; `effect` `prev` = 3.22.6 (published 2026-12-02T03:20:01Z), `latest` = 4.2.1. Advisory GHSA-7589-6fvf-x4pw and `npm audit` result: draft §2 | high (versions); medium (advisory, draft) |
| Schema engine | commit `d1b3f377ca835d73fd50954a5e22128b9ebdd6b8` | Apache-2.0 (Prisma engines) | today: `@prisma/engines@7.10.1` depends on `@prisma/engines-version 8.1.0-1.d1b3f377…`. Hashes (gz / raw): `debian-openssl-3.0.x` `5827f561…fad6` / `7116e002…311f`; `linux-arm64-openssl-3.0.x` `aee61c23…cb0e` / `81d8f205…76ce`; `darwin-arm64` `d7e50db1…3dc6` / `6032ea1b…7ba1` (full values in the draft §2 table) | high (commit, today); high (hashes recomputed in the draft) |
| `asyncpg` (`granivan-core` dependency) | `0.32.0` | Apache-2.0 | today: PyPI JSON `info.version 0.32.0`, `license_expression Apache-2.0`, `requires_python >=3.9.0`, `requires_dist` only `async_timeout` below 3.11 and `gssauth` extras. Wheels and hashes: draft §3 (cp312 manylinux_2_28 x86_64 `54851411…723d`, aarch64 `14ff79ca…3c72`, macOS arm64 `7cb31f7a…359c`) | high |
| `asyncpg-stubs` (root dev group) | `0.32.0` | BSD-3-Clause | today: PyPI JSON `0.32.0`, `requires_dist ['asyncpg<0.33,>=0.32', 'typing-extensions<5.0.0,>=4.16.0']`; `typing-extensions 4.16.0` already in `uv.lock` (draft §3) | high |
| `postgres` (transitive via `prisma`) | `3.4.7` | Unlicense | today: `prisma@7.10.1` dependency | high |
| Licence exceptions (version-pinned, with reasons) | `elkjs@0.11.1` EPL-2.0, `robust-predicates@3.0.3` Unlicense, `postgres@3.4.7` Unlicense, `@visx/vendor@4.0.0-alpha.0` "MIT and ISC" | — | draft appendix (lockfile licences of the resolved tree); plan Q7 | high (draft) |
| `psycopg` | not used | LGPL-3.0-only | draft §3 | high |

To read during implementation (not checked today): `pg-pool`'s inherited defaults
(`idleTimeoutMillis`), to name them in the note; whether Prisma's `createMany` avoids RETURNING;
`npm audit` and the licence checker over the final lockfile.

---

## 6. CI

**Jobs changed** (names unchanged; no new required check; `REQUIRED_CHECKS` in
`tests/guards/required-checks.test.ts` and the `ci.yml` header stay as they are):

`test-ts` (`timeout-minutes: 10`, G50):

```yaml
services:
  postgres:
    image: postgres:18.7-trixie@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328
    env:
      POSTGRES_PASSWORD: ci-${{ github.run_id }}-${{ github.run_attempt }}
      POSTGRES_INITDB_ARGS: --auth-local=scram-sha-256 --auth-host=scram-sha-256
    ports: ['127.0.0.1:5432:5432']
    options: >-
      --health-cmd "pg_isready -U postgres -h 127.0.0.1" --health-interval 2s
      --health-timeout 5s --health-retries 30
env:
  GRANIVAN_TEST_PG_HOST: 127.0.0.1
  GRANIVAN_TEST_PG_PORT: '5432'
  GRANIVAN_TEST_PG_SUPERUSER: postgres
steps:
  - checkout (unchanged)
  - setup (unchanged inputs; the action now fetches the engine and generates the client)
  - name: Write the throwaway superuser password file and secrets directory
    run: |
      install -d -m 0700 "$RUNNER_TEMP/db-secrets"
      umask 077; printf '%s' "ci-${{ github.run_id }}-${{ github.run_attempt }}" > "$RUNNER_TEMP/pg-superuser"
      echo "GRANIVAN_TEST_PG_SUPERUSER_FILE=$RUNNER_TEMP/pg-superuser" >> "$GITHUB_ENV"
      echo "GRANIVAN_TEST_PG_SECRETS_DIR=$RUNNER_TEMP/db-secrets" >> "$GITHUB_ENV"
  - run: node scripts/db/bootstrap-roles.ts --binding both --host 127.0.0.1 --port 5432 --superuser postgres --superuser-password-file "$RUNNER_TEMP/pg-superuser" --secrets-dir "$RUNNER_TEMP/db-secrets"
  - run: node scripts/db/migrate.ts --binding paper --host 127.0.0.1 --port 5432 --secrets-dir "$RUNNER_TEMP/db-secrets"
  - run: node scripts/db/migrate.ts --binding live --i-am-applying-a-promoted-manifest --host 127.0.0.1 --port 5432 --secrets-dir "$RUNNER_TEMP/db-secrets"
  - run: node scripts/db/reap-test-databases.ts --host 127.0.0.1 --port 5432 --superuser postgres --superuser-password-file "$RUNNER_TEMP/pg-superuser"
  - jest (unchanged command) and the population check (unchanged)
```

The two migrate steps apply the repository's migrations to the real-named databases the bootstrap
created, so `tests/tamper/real-databases.test.ts` and the real-name cases of
`account-binding.test.ts` have something to read. The live step passes the flag on a throwaway
cluster that holds no account row and is destroyed with the job; the flag exists to stop a habit on
production (7d replaces it), and CI is the one place its success path must run. The steps name the
secrets directory, never the migrator's file (2.2, the guard of 2.11). No step and no script sets
`GRANIVAN_DB_HARNESS` (guard, 2.11).

`test-py`: the same service, env and five database steps; setup with `npm-install: 'true'` and
`python: 'true'`.

`lint`, `typecheck`, `audit`, `schema-drift`: no service; the setup action runs `npm ci` for them
(`npm-install` defaults to `'true'`, `.github/actions/setup/action.yml:6-8`; `audit` sets only
`python`, `ci.yml:109-111`), so each also fetches the hashed engine and generates the client.
Only `roadmap` keeps `npm-install: 'false'` (`ci.yml:98`) and downloads nothing.

**Wall time.** Additions per job: engine download and two hash checks (about 9 MB), `prisma
generate` (17 ms in the draft's probe, plus CLI start), bootstrap (28 roles, 2 databases), two
migrate runs (five migrations each), reaper,
templates and clones (2 templates plus 2 × workers clones; `CREATE DATABASE` default strategy
`WAL_LOG` is "the most efficient … where the template database is small", PG 18 docs
`sql-createdatabase`), and for `test-py` an `npm ci`. Not measured (no Docker daemon here). The PR
records each job's duration from its first green run with `scripts/ci/ci-wall-time.ts` against the
10-minute limit (plan §2.1), and if a job comes within 2 minutes of it, says so.

**Connection budget.** The global setup refuses a run whose worst case does not fit the server
(2.8 step 7, `HARNESS_CONNECTION_BUDGET_EXCEEDED`). On a GitHub-hosted Linux runner Jest's default
`maxWorkers` is the CPU count minus one; at 4 CPUs that is 3 workers, (3 + 2) × 6 + 4 = 34 of the 97
non-reserved connections of an untuned server. The first CI run records the image's
`max_connections`, `superuser_reserved_connections` and `reserved_connections` (16.15 untuned:
100, 3, 0; 1.3 rev).

**Check on the first CI run:** whether `127.0.0.1:5432:5432` is accepted in `ports` (low
confidence); fallback `5432:5432`, still reached at 127.0.0.1.

---

## 7. Port notes (inflect-compliance, read only)

| inflect file | Take / adapt / leave | Why |
|---|---|---|
| `tests/setup/globalSetup.ts` | **Adapt.** Take: migrate a base, `CREATE DATABASE … TEMPLATE` one database per Jest worker, terminate stray sessions on the template first, record the names actually created and publish the record's path in the environment before workers start, teardown drops exactly what setup recorded. Leave: the per-checkout advisory run lock and checkout tag (granivan names carry a fresh run id, so two runs never derive the same names); the "CI already migrated, skip" branch (here the template is the product of the migrations, built every run); the migration-drift check (0c2); the fallback to a shared base database when cloning fails (granivan fails closed: no clone, no run); the in-setup orphan reap (the reaper script does it by marker and age). | Per-run names remove the class of bug inflect's lock and tags fixed after the fact. |
| `tests/helpers/test-db-checkout.js` | **Adapt (small).** Take: one marker per run whose path is in the environment and never re-derived by readers. Leave: CommonJS form (granivan's setup files are TS through swc), checkout tags, pid-named markers and their reaping. | Same reason; the run directory holds the marker. |
| `tests/helpers/resolve-test-database-url.js` | **Leave**, keep the lesson. granivan has no `DATABASE_URL`, no placeholder URL and no env-file chain. The lesson kept: a worker without a marker throws `HARNESS_NOT_INITIALISED` with the cause named, rather than falling back to anything. | OD-91 (no URLs) and G12. |
| `scripts/reap-test-databases.ts` | **Adapt (mechanism).** Take: report-or-drop, plain `DROP DATABASE` without FORCE, never drop a database with a connection, print what the decision rests on. Leave: checkout enumeration, per-tag locks, `--mine`/`--unmatched`. granivan decides by prefix, a parsable marker and age by the server's clock, and refuses the two real names. | The marker makes the decision local to each database; no inference about checkouts. |
| `src/lib/db/concurrency-limits.ts` | **Adapt (pattern).** Take: every limit stated with its reason, the invariant `connectionTimeoutMillis >= maxWait` and a test pinning invariants. Leave: the numbers (derived for inflect's audit queue) and module-level constants. | granivan takes the limits as required constructor options (G12, D1); reasons go to the note. |
| `src/lib/prisma.ts` | **Adapt (pattern).** Take: `PrismaPg` built from an explicit pool config. Leave: the singleton, the `?? ''` URL fallback (G12 forbids a fallback), the `$extends` stack (PII encryption, soft delete, audit), and the slow-query log that prints query parameters. | D1 no singletons; OD-91 no URLs; parameters can carry account data. |
| `prisma/migrations/20260324010000_audit_log_immutable_trigger/migration.sql` | **Adapt (shape).** Take: a `BEFORE UPDATE OR DELETE … FOR EACH ROW` trigger raising `restrict_violation` with a stable code, and REVOKE as defence in depth. Change: add `BEFORE TRUNCATE … FOR EACH STATEMENT` (inflect left TRUNCATE open for its test reset); put the code alone in MESSAGE; drop the `IF EXISTS app_user` DO block (granivan's roles always exist after the bootstrap, and a missing role should fail the migration); drop "idempotent, safe to re-run" (the runner applies each file once). | The prompt requires TRUNCATE refused for every role. |
| `tests/guardrails/rls-coverage.test.ts` | **Adapt (method only).** Take: derive the inventory from the live schema and compare with the catalog by set equality, failing with the exact name. Leave: RLS policies and FORCE ROW LEVEL SECURITY (not used, D1), and the `describeFn` skip when no database is reachable (granivan fails instead). | Used by `role-grants.test.ts` and `append-only.test.ts`. |
| `tests/helpers/prisma-schema-models.ts` | **Take, adapt.** The parser (models, fields, `dbColumn` from `@map`, `tableName`, relations). Add: text input, `///` doc tags, native types, reading the folder through `repoFiles()`. | Needed now by the account-scope and money guards (plan §5.3). |
| `src/app-layer/repositories/FindingRepository.ts` | **Adapt (pattern).** Take: static repository methods taking the transaction client first, explicit `select` shapes. Change: `accountId` where `tenantId` stood; the client is the branded `Tx`. Leave: `RequestContext` (one operator), list filters. | Explicit select is required by the column grants. |
| `src/app-layer/usecases/finding.ts` | **Pattern only.** Usecase calls repository inside a transaction. Leave: policies, tenant context, sanitisation, encryption. | Usecases arrive with processes (0e onward). |
| `tests/unit/no-direct-prisma.test.ts` | **Adapt (idea).** Prisma only in repositories. Leave: `readdirSync` walks and comment-stripping line regexes; use the git file list and imports read by AST, or 0b2's `local/single-import-seam` rule. | G35/G36; the repo's population rule (files from git). |
| `prisma/schema/agentic.prisma` | **Reference only; leave.** Its standing rules are mostly G rules already; tenantId, RLS and compliance relations do not apply. | — |

---

## 8. Risks and open questions

### 8.1 Owner decisions and roadmap questions

1. **Settled 2026-12-10 as (b), the runner: see OD-94. The text below is the question as it was put.**
   **Migration runner: this spec's own runner (T1) or Prisma Migrate. Open; raise with the owner or
   in the H-series before 0c ships, and do not settle it inside the 0c pull request.** Plan §5.3's
   goal says "forward-only Prisma migrations", and that is what the owner accepted; the own runner
   is this spec's proposal, not an accepted default. It also meets 0c2's prompt as written: item 1
   fails on "a failed migration in the history", and its test list plants "a failed migration row"
   (`phase-00-foundation.md:1121-1124`, `1148-1151`). Under the runner a file that fails rolls back
   and leaves no row. Options:
   - (a) Prisma Migrate everywhere (`prisma migrate deploy` in CI and on the live path). 0c2 runs as
     written. Cost: the Prisma CLI hands the datasource URL, password included, to the schema
     engine's argv (registry draft §4 item 3, a code read; medium confidence, I did not observe the
     argv myself). On the production migrate path that is against OD-91's "a process reads its
     password from a file path, never from a URL". 2.1 says what changes in this spec if (a) is
     chosen.
   - (b) The runner, with 0c2 item 1 and its planted test amended to the runner's history: a
     failure leaves no row and stops the run; drift is a row whose hash differs or whose file is
     gone. If the owner wants failed attempts on record, the runner writes a
     `granivan_migration_attempt` row in its own transaction before and after each file (not built
     in 0c).
   Recommended: (b). Either way, 0c2's "fresh database built from the migrations alone matches the
   Prisma schema" check works without a shadow database: `prisma migrate diff
   --from-config-datasource` against a database the runner built gives an empty script once the
   schema carries the database defaults (probed, 1.3 rev), and 0c already runs that check
   (`tests/tamper/prisma-schema-matches-migrations.test.ts`).

No other owner decision is needed. Every other choice sits inside the owner's rulings of 2026-12-09
(OD-54, OD-88, OD-89 Phase 0 part, OD-91, OD-92, OD-93) and the plan's technical defaults, which the
owner accepted (plan §3.2, §3.4: Q9 asyncpg, Q10 `packages/db`, Q12 the role list, Q13 Postgres
18.7 and Prisma 7.10.1, Q19 OD-91's shape, `migrator_<b>`). OD-89's storage question stays open
until 5f and 0c does not touch it: the column exists with no format CHECK, and no LIVE row is
written.

**Adapts the pull request states** (the prompt's letter, what 0c does instead, why):
- Item 1, "allow its host and port in the outbound-socket guard": host only (T16).
- Item 4, "every other role gets column-level SELECT on account_id, alias and binding": read over
  the prompt's own list of nine bases; the four Q12 extras get CONNECT only (2.12a).
- Hardening item 1, "none owns a table or holds TRUNCATE": read over the application roles; the
  migrator owns its database and is held by the append-only triggers (section 4).
- Hardening item "the migrator credential is mounted in no service": deferred with a date, the
  part checkable now shipped (section 4).
- Item 8, "only through one harness helper, withSuperuserForTamperTest": met literally (one export,
  2.8); confinement is by guard and environment, not by the operating system (2.8, 8.3).

Scheduled, not open, at the 0H review (plan Q10): whether `packages/db` joins G42's soak-frozen
list, and whether it joins G51's money-path list (recommended: yes to both; it holds the order
path's repositories and the migration runner the live apply uses); and whether
`granivan_core.testing` stays in the soak-frozen `py/core` (recommended: yes; the prompt puts the
fixture there, `phase-00-foundation.md:1028`, it reads no privileged value from the environment, and
its one privileged input arrives through the root conftest's fixture, 2.10).

### 8.2 Technical defaults (decided here, with reasons)

- **T1. Settled by OD-94 (2026-12-10), formerly 8.1 item 1: own migration runner over `pg`, not `prisma migrate deploy`.** The Prisma CLI passes the
  datasource URL, password included, to the native schema engine's argv (draft §4 item 3, code
  read), against OD-91's "never from the URL"; the runner also keeps the native engine out of the
  production migrate path. Cost: 0c2 ports inflect's failed/applied-drift checks against
  `granivan_migration` instead of `_prisma_migrations`, and its fresh-database drift check builds
  the database with this runner. Prisma's CLI stays for `generate` and for drafting DDL.
  **Coordination, if the owner chooses (b):** the 0c2 draft spec (`prep2/0c2-spec.md`, lines 165, 203, 562, 600) reads
  `_prisma_migrations` and runs `prisma migrate diff --from-config-datasource`, and its item 19
  says its checks "use the same mechanism as 0c's migrate command, never a second one". With T1:
  0c2's history checks read `granivan_migration` (a file that fails leaves no row, because each
  file runs in one transaction, so "failed in history" becomes "a row whose sha256 differs or whose
  file is missing", which the runner already refuses); `migrate diff` stays allowed for CI and
  developer checks against throwaway scratch databases only, where a per-run password in the
  engine's argv on the runner is accepted, and never with a production credential. The guard of
  2.11 refuses `migrate deploy|dev|reset|resolve` and `db push|execute`, not `migrate diff`.
  Limit: a statement that cannot run in a transaction (`CREATE INDEX CONCURRENTLY`) is not
  supported by the runner in 0c; a later step that needs one adds a per-file marker with its own
  review.
- **T2. Group roles by bare base with LOGIN members per binding; CONNECT only to LOGIN roles of the
  matching binding.** From the plan; consequence: `has_table_privilege('desk_live', …)` in the
  paper database is true (group grant), but `desk_live` cannot connect there. The tests check CONNECT
  and table privileges separately and say so.
- **T3. `database_binding` from the migrating role's name**, plus a name check for the two real
  databases and the test names. Stronger than a role setting, which the role itself can change.
- **T4. CI superuser password `ci-<run_id>-<run_attempt>`.** Not committed, different per run;
  predictable from the run, which does not matter for a database reachable only from the job's
  loopback for its life. The 28 LOGIN passwords are random per run through the bootstrap (OD-91).
  Alternative considered: starting Postgres with `docker run` in a step to use a random password;
  rejected because the prompt asks for a service and the guard checks services.
- **T5. No LIVE account row anywhere in Phase 0, test databases included.** The two mismatch tests
  are refusals; a refused insert leaves no row. The positive case "a LIVE row is accepted in the
  live database" is not exercised until 5f.
- **T6. `owner_command` insert through parameterised `$executeRaw`.** Prisma's `create` returns the
  row (needs SELECT); `createMany` not checked.
- **T7. No role reads `owner_command` in 0c.** The executor's SELECT comes with its poll at Step 1g
  (`phase-01:1646-1647`), which needs it; the 21:10 draft granted it now, which Q12's "no grant
  until a step needs it" rules out by its spirit. Tests read the row as the migrator, in tamper.
- **T8. `body_hash` is the §4.1 content id (`granivan.owner-command/1`).** One hash scheme across
  the system; the executor recomputes it with `contentId`. The repository takes the body as a value
  and stores `canonicalJsonText(value)`, so the stored text is canonical and its hash is its content
  id; the assertion is signed text and is checked for canonical form, never rewritten.
- **T9. Desk's INSERT on `owner_command` is column-level** (`command_id`, `account_id`, `body`,
  `assertion`). The database-set columns cannot even be named by desk.
- **T10. `database_binding` and `owner_command` are append-only for every role**, through the same
  helper.
- **T11. `broker_account_number` is UNIQUE.** The "same number, different id" test runs inside one
  rolled-back transaction (insert, delete, insert).
- **T12. No SELECT on `database_binding` in 0c.** 0e grants it to the roles it connects with (plan
  §5.7, `phase-0-plan.md:465`). The 21:10 draft granted it to all 13 groups; Q12 rules that out for
  the four extras, and nothing in 0c reads it as an application role.
- **T13. The harness fails closed** when the database is not configured (`HARNESS_NOT_CONFIGURED`);
  a developer runs the pinned image locally (`packages/db/CLAUDE.md`). Skipping would hide grants.
  A developer who runs only unit files sets `GRANIVAN_DB_HARNESS=off` in their own shell (2.15); no
  workflow or script sets it (guard, 2.11).
- **T14. Python fixture calls the Node template builder**, so there is one migration runner;
  `test-py` gains `npm ci` (it needs `pg` for the bootstrap anyway).
- **T15. Privileged values reach pytest code only through the root conftest's fixture
  `granivan_privileged_env`** (2.10). The shipped `granivan_core.testing` requests it by name and
  imports no test module; the superuser helper stays in `tests/py/helpers/`.
- **T16. Network guard unchanged (loopback, host only): an adapt of prompt item 1**, stated in the
  pull request (8.1). Tightening loopback to a port would refuse the later loopback fakes, each of
  which would then need a declared port in both languages' guards; the "and port" half is not met
  and the pull request says so.
- **T17. Codes split**: DB-raised and migrate-command codes in §6.3.1, tool codes in
  `packages/db/CLAUDE.md` (§6.3.1's own rule for tools off the order path).
- **T18. Dependabot**: Postgres majors and Prisma minors/majors move by hand (the engine hash and
  the image's data-directory layout move with them).
- **T19. Deferral date 2027-01-31** for the migrator-mount item, a review date.
- **T20. Server `transaction_timeout` = client transaction timeout + 1000 ms**, a backstop that
  ends a session Prisma failed to end; `connectionTimeoutMillis = maxWait`.
- **T21. `database_binding` admits only `granivan_<b>` and the harness names of the same binding.**
  The draft admitted any other name; an allowlist refuses a migration into a stray database.
  Probed on 16.15 for the template names. Tamper tests use `t.scratchDatabase` to stay inside it.
- **T22. The authority-grant guard also refuses DELETE and TRUNCATE** for `desk` and `worker`
  (beyond the prompt's INSERT and UPDATE): deleting a hold clears it, which OD-88 forbids.
- **T23. Secret file names keep the base's underscores** (`db-validator_review-paper`): one
  spelling, one-to-one with the role; the binding stays the last token for 0e's rule.
- **T24. `sqlstateOf` and `dbCodeOf` read both error shapes** (`pg` and Prisma's
  `meta.driverAdapterError.cause`), so no test or caller reaches into an error object (probed, 1.3).
- **T25. Every Node child a test spawns runs under the G49 guard** (`--import
  tests/setup/network-guard.setup.ts`): the migrate-command test, the parallel-workers child, the
  type-stripping guard and the pytest fixture's template builder. The Jest global setup runs in the
  parent process, outside `setupFiles`, and dials only the configured loopback host.
- **T26. pytest moves the privileged variables out of `os.environ`** at configure time into the
  root conftest's closure, exposed only as the `granivan_privileged_env` fixture (2.10). The Jest side deletes them before
  workers start (2.8).
- **T27. The `audit` job also fetches the engine and generates the client**, because it runs
  `npm ci` (`npm-install` default). Gating generation on a new input would save seconds and add a
  second path; not done.
- **T28. Tamper tests never change an expected role.** A role chain or a scratch role is built
  from `granivan_test_role_<hex12>_*` roles granted only to each other, so no reader of the shared
  roles (the bootstrap, `role-grants`, the idempotence snapshot) needs a prefix exemption.
- **T29. Connection budget refused at setup**, not discovered as `53300` mid-run (2.8 step 7):
  6 connections per worker, two for the parallel-workers child, four for the parent.
- **T30. `broker_account_number` has no format CHECK until 5f** (OD-89 open); UNIQUE and the
  alias CHECK stay.
- **T31. `tamper.ts` has one export**; the migrator, scratch databases and CLI arguments come
  through its context (2.8).
- **T32. The bootstrap revokes CONNECT and TEMPORARY on `postgres` and `template1` from PUBLIC**
  (2.3 step 5). Superusers keep both; `CREATE DATABASE` still works (probed, 1.3 rev).
- **T33. The reaper casts nothing in SQL**; the age is computed in code from two server values.
- **T34. The migrate CLI takes `--secrets-dir`**, not a file, so no workflow line names the
  migrator's file and the guard of 2.11 needs no `ci.yml` exception.
- **T35. SECURITY DEFINER functions are allowlisted from 0c** (`SECURITY_DEFINER_FUNCTIONS`, empty),
  so 0d's `ledger_status` writer (OD-86) is an entry, not a test change.

### 8.3 Risks

- **The table owner can disable an append-only trigger** (probed: `ALTER TABLE … DISABLE TRIGGER`
  then DELETE works for the owner). Controls in 0c: `append-only.test.ts` fails if a migration
  leaves a trigger disabled or changes the function body; the migrator credential is used only by
  the migrate command (OD-91; mount guard at 0e). Not closed for an interactive session holding the
  migrator password. A superuser-owned event trigger that refuses `DISABLE TRIGGER`, `DROP TRIGGER`
  and a replaced function on marked tables would close it; it belongs with 0d's tamper work and is
  raised there, not built here.
- **A grant broader than §3.4 hidden by indirect grants.** The effective-privilege test uses
  `has_*_privilege`, which follows membership, and compares both ways with the manifest.
- **A clone ACL that silently grants PUBLIC.** Probed: clones reset the ACL. The harness re-applies
  `databaseAclStatements` and `role-grants.test.ts` checks every clone.
- **Superuser harness hiding a missing grant.** Tests connect as LOGIN roles; the guard confines
  privileged connections.
- **Prisma's `latest` is a release candidate** (8.0.0-rc.42). Exact pins and the Dependabot ignore.
- **Telemetry egress** from the CLI: three channels (registry facts §2, v2). `CHECKPOINT_DISABLE=1`
  stops the checkpoint and the init activation; only `--no-hints` stops the generate-time hint,
  which fires in an interactive terminal. The setup action sets the variable, every `prisma
  generate` carries the flag, and `tests/guards/prisma-cli-sends-no-telemetry.test.ts` holds both.
- **Engine download at install and at every CLI command** unless `PRISMA_SCHEMA_ENGINE_BINARY`
  names the pinned file (code read today). A local `npm install` without it downloads unhashed;
  `scripts/db/fetch-schema-engine.ts` and `packages/db/CLAUDE.md` give the hashed path.
- **Timestamps through Prisma lose microseconds** (`Date`). 0c reads no timestamp in application
  code; later reads that need microseconds use `$queryRaw` with epoch microseconds into 0b2's
  `Instant.fromEpochMicros` (depends on 0b2 as merged).
- **`body` is checked as a JSON object, not as canonical JSON**, by the database. The repository
  canonicalises the value (2.5), and the repository guard (2.11) is the one path; a raw INSERT as
  `desk` that bypasses the repository could store non-canonical text whose hash is not its content
  id. The Phase 1 reader recomputes `contentId` from the parsed body and compares.
- **Superuser confinement is by guard, not by the operating system.** Jest workers and pytest run
  as the same user as the global setup; a test that builds the path to `privileged.json` at run
  time can read it. The guards catch the ways this happens by mistake; a separate process under
  another user would be a real boundary and is not built (2.8).
- **The maintenance-database revoke can surprise a tool.** After the bootstrap, no application
  role can connect to `postgres` or `template1`. A tool that connects there as an application role
  (some health checks do) fails; `pg_isready` does not log in and is unaffected. Superusers are
  unaffected. Rollback in 8.4.
- **A Dependabot pull request that bumps the Postgres image stays red** until somebody edits the
  `image:` lines of `ci.yml` to the new reference. Intended (one reference, checked);
  `packages/db/CLAUDE.md` says how to finish one.
- **The connection budget** refuses a local run on a machine with many CPUs and an untuned server
  (`maxWorkers` 16 needs 112 connections). The error names the numbers; the developer passes
  `--maxWorkers` or raises `max_connections`.
- **The 18.7 image's `pg_hba.conf` is not read here.** The service passes `--auth-local` and
  `--auth-host` as `scram-sha-256`; what the entrypoint appends is read on the first CI run. The
  startup probe in `login-auth.test.ts` proves what the server asks over TCP for every LOGIN role,
  whatever the file says.
- **Migration runner open** (8.1 item 1): if the owner chooses Prisma Migrate, 2.1, 2.2 and the
  guard of 2.11 change before the pull request is opened.
- **Not probed on 18.7**: MAINTAIN, `transaction_timeout`, and every probe of 1.3 (run on 16.15).
  The first CI run is the 18.7 evidence.
- **CI wall time** against the 10-minute job limit and G50: unmeasured here.
- **Hardest to prove**: "account_id is never derived" beyond the tested cases (one generator, no
  id parameter, refusal of supplied ids); that no future SECURITY DEFINER function leaks the number
  (0c checks every such function against `SECURITY_DEFINER_FUNCTIONS`, whose entries cannot type
  `readsBrokerAccountNumber: true`, plus a `prosrc` tripwire; a function that builds its SQL at run
  time escapes the tripwire, and `pg_depend` records nothing for a PL/pgSQL body); OD-54(a) with only
  the connection changed (nothing reads "same cluster", but no second cluster runs in CI).

### 8.4 Rollback plan and risk note (for the PR)

Rollback: revert the pull request; drop `granivan_paper` and `granivan_live` (empty) and the roles
the bootstrap made, if a cluster was bootstrapped outside CI, and restore the maintenance databases'
defaults with `GRANT CONNECT, TEMPORARY ON DATABASE postgres TO PUBLIC; GRANT CONNECT ON DATABASE
template1 TO PUBLIC;` (their defaults, 1.3 rev). No data exists yet. Risks to state:
a grant broader than §3.4, and a harness that connects as the superuser and hides a missing grant
(both controlled as above).

---

## 9. Checker findings rejected

The checker sent 21 findings (2026-12-09). I verified each against the sources and, where it could
be run, on the PostgreSQL 16.15 cluster in `prep2/pgprobe-rev/` (1.3 rev). All 21 point at a real
gap and each is fixed above. What I rejected is part of a finding: a fix option, or a sub-claim
that the evidence did not support. Each is listed with the evidence.

| # | What is rejected | Evidence | What the spec does instead |
|---|---|---|---|
| 7 | A runtime check that makes `privileged.json` "readable only after `assertTamperCaller` passes", as a security control | Jest workers are child processes of the global setup's process and run as the same OS user; the file is mode 0600 owned by that user. Any code in a worker can open it once it knows the path. A check inside our helper cannot stop code that does not call the helper. | The path is derived inside the one reader and exported by no name (2.8 step 6); the guard catches the accidental ways (2.11 (c), (e)-(h)); the spec states that confinement is by guard and environment, not by the OS (2.8, 8.3). |
| 8 | "Make the bootstrap's membership check and the snapshot ignore `granivan_test_role_*`" | The bootstrap's membership check is the production check (2.3 plan step, `BOOTSTRAP_ROLE_UNEXPECTED`). Ignoring a name prefix there would let a role named `granivan_test_role_x` granted to `worker` on the production cluster pass the bootstrap silently. | The race is real and is removed at its source: tamper tests build chains from scratch roles granted only to each other and pass them to the guard through its `roles` parameter (2.5, 3.2, T28); the snapshot reads only the expected roles, their edges and four named databases. No prefix is ignored anywhere. |
| 10 | The sub-claim that, with T3 and T21, "Prisma's shadow-database diff cannot build a fresh database", so 0c2's fresh-database check cannot work | 0c2 item 1 asks that "a fresh database, built from the migrations alone, whose schema differs from the Prisma schema" fail the job (`phase-00-foundation.md:1121-1124`); it does not ask for Prisma's shadow database. `prisma migrate diff --from-config-datasource --to-schema prisma/schema --exit-code` against a database the runner built returned 0 with the fixed schema and 2 with a planted missing default (`scripts-rev/drift/`, `scripts-rev/drift-planted/`, prisma 7.10.1 on 16.15). | Accepted the main point: T1 is not an accepted default and conflicts with 0c2's "failed migration row"; it is now 8.1 item 1, open, to raise before 0c ships. 0c runs the schema-match check itself (`tests/tamper/prisma-schema-matches-migrations.test.ts`). |
| 11 | "Put the session fixture that builds databases in the root `conftest.py` or `tests/py/`, outside the shipped package" | Prompt item 8: "the same template through a fixture in py/core" (`phase-00-foundation.md:1028`). Moving it out would break the prompt's letter. | The contradiction is removed the other way: the shipped fixture requests `granivan_privileged_env`, a fixture defined in the root `conftest.py`, so `granivan_core.testing` imports no test module and reads no privileged value from the environment (2.10, T15, T26). Whether `granivan_core.testing` stays soak-frozen is added to the 0H list (8.1). |
| 12 | The sub-claim that application roles "create temp tables … there" in `template1` | On 16.15 `template1`'s ACL is `{=c/postgres,postgres=CTc/postgres}`: PUBLIC holds CONNECT only. `desk_paper` connected to `template1` and `CREATE TEMP TABLE` was refused; in `postgres` (`datacl` NULL) it succeeded (1.3 rev). | The fix is unchanged by this: the bootstrap revokes CONNECT and TEMPORARY on both from PUBLIC (2.3 step 5), and `role-grants` and `schema-hygiene` check both databases. |
| 21(b) | That a red Dependabot pull request for the Postgres image is a defect to remove | One image reference, checked in one place, is the point of the guard; a bump that moves `deploy/postgres/Dockerfile` without `ci.yml` would run tests on another image than the one deployed. | Accepted the other half: the guard now reads only Postgres services, so a later non-Postgres service is not blocked (2.11). The red bump is documented with how to finish it (2.13, 2.15, 8.3). |
| 21(c) | Exempting `deploy/secrets.yaml` lines in the migrator-secret guard now | The file does not exist before 7c (`phase-07:760`); an exemption for a file nobody can write today would be an untested rule. | 7c changes the guard in the same pull request that adds the file: a `db-migrator-<b>` row with an empty service list passes, one naming a service fails (2.11, 2.15). |

No finding was rejected whole. Findings 1 to 6, 9, 13 to 20 and 21 (a), (d), (e), (f) are accepted as
written or with the fix option the checker named first; where I chose between the checker's options,
the choice is in the section the finding names (for example finding 1: the test moved to
`tests/tamper/`, not a harness mode that pre-creates clones, because a pre-created clone would not
prove that the child's own setup gives each worker its own database).
