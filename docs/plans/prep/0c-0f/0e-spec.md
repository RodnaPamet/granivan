# Step 0e design spec: process skeletons and the paper/live split in configuration

Written 2026-12-09 by a read-only prep run. Not merged code; a design for the implementer.

- Base: granivan `main` at `306a098` ("Roadmap: record the owner rulings of 2026-12-09 (H2)"),
  read from a frozen detached checkout. `git log --oneline -1` run today.
- The prompt is `docs/roadmap/phases/phase-00-foundation.md:1519-1641` ("phase-00" below).
  Hardening is `phase-00:1645-1658`; exit is `phase-00:1660-1661`.
- The plan is `docs/plans/phase-0-plan.md:452-507` ("plan §5.7"); Q15 is at `plan:89`.
- The architecture is `docs/roadmap/02-architecture.md` ("arch" below).
- Step 0c and Step 0d are designed in `prep2/0c-spec.md` and `prep2/0d-spec.md`. Step 0b2's Clock
  is in `prep/0b2-spec.md`. None of them is merged at 306a098. Every item that rests on them is
  marked **depends on 0c/0d as merged** or **depends on 0a2/0b2 as merged**. At implementation
  time each such item is re-read against the merged code (arch §13.3, `arch:1500`). If it differs,
  stop and report.
- inflect-compliance is read at `55115a3` (`git log -1` run today), read only.
- Confidence labels: **high** means read today from the named file or registry. **medium** means
  taken from a prep spec written today but not yet merged. **low** means inferred.
- **Revision 1 (2026-12-09, after the checker).** Every checker finding was verified against the
  sources. Accepted fixes are marked **(rev1)** where they change the design. Rejected parts are in
  section 9. The 0c and 0d specs were revised after the first draft, so every citation into them
  was re-read today against the current files (`prep2/0c-spec.md`, `prep2/0d-spec.md`). The
  pre-revision text is kept at `prep2/history-0e/0e-spec.before-rev1.md`.

---

## 1. Read-as-built checks

The prompt's "check that these exist" list is at `phase-00:1534-1537`. The plan adds its own
stop and adapt rows (plan §5.7, `plan:458-474`). Each check is below.

| # | Check | Answer at 306a098 | Evidence | Reading |
|---|---|---|---|---|
| C1 | Databases `granivan_paper` and `granivan_live` exist with the roles of arch §3.4 (Step 0c) | **No.** No `packages/db`, no Prisma schema, no migrations, no bootstrap script. Workspaces are `apps/*`, `services/*` and `packages/*`, and only placeholders exist. | (rev1) `ls packages` lists `core`, `ledger` and `ui` (`ui` holds a README only); `ls services` lists `executor`, `notifier`, `validator`, `validator-review`; `ls apps` lists `desk`, `worker` (all today, high); `package.json` workspaces | **Depends on 0c as merged.** Designed in `0c-spec.md`: `createDbClient(DbClientOptions)` (`0c-spec.md:238-263`); role names `<base>_<binding>`; file names `db-<base>-<binding>` and who reads each (`0c-spec.md:491-520`). (rev1) **0c grants no role SELECT on `database_binding`** (`0c-spec.md:589-592`, T12 at `:1849-1851`, the grants table at `:1304`); 0e grants it (2.7.4). The first draft said 0c granted it to all 13 groups; that was an earlier 0c draft. Bootstrap `--binding both` creates both real databases and CI migrates both (`0c-spec.md:423-460`, `:1683-1685`). |
| C2 | The Clock (Step 0b2) | **No.** `packages/core/src` has no `clock.ts`. | `ls packages/core/src` today | **Depends on 0b2 as merged.** 0e needs the Clock only to hand to the sealer if the sealer runs in-process. The sealer runs as a child (see 2.7.5), and the child builds its own. livez carries no timestamp (plan note, `plan:474`). The `local/no-wall-clock` lint of 0b2 (`phase-00:862-866`) then bans `Date.now` in every 0e file, which this design respects. |
| C3 | The ledger's `readLedgerWritable` (Step 0d) | **No.** `packages/ledger/src/index.ts` is a one-line placeholder. | `cat packages/ledger/src/index.ts` today | **Depends on 0d as merged.** Designed as `createLedgerWritableReader({ db, processName, sealerSeenLimitMs, oldestUnsealedLimitMs })` returning `{ read(chainId), readLedgerWritable(chainId) }` (`0d-spec.md:1136-1159`; reasons now include `NOT_OWNER`, `0d-spec.md:1140-1141`). The child sealer is `startSealerChild(SealerChildOptions, events)` (`0d-spec.md:952-990`). (rev1) The child refuses `LEDGER_SPOOL_NOT_OWNED` unless its parent holds the spool owner lock that `openSpool` takes (`0d-spec.md:813-818`), and `SealerChildOptions` requires an absolute `childEntry` (`0d-spec.md:954-957`, `:970-976`). |
| C4 | `packages/core/errors` | **Missing.** There is no `errors.ts`. Each module defines its own constants and class, for example `CANONICAL_VALUE_REFUSED` (`packages/core/src/canonical-json.ts:24-40`), `CONTENT_ID_DOMAIN_INVALID` (`content-id.ts:17-30`), `DECIMAL_STRING_INVALID` (`decimal-string.ts:16-30`). `DevModelBudgetError` has no code (`dev-model-budget.ts:11`). | `grep -n` today | Create `packages/core/src/errors.ts` (plan §5.7 adapt row, `plan:460`). Re-type the existing constants against the union, with values unchanged. (rev1) The union also takes 0b2's library codes (`prep/0b2-spec.md:1547-1558`). |
| C5 | Packages run as ES modules | `packages/core/package.json` has `"type": "module"`. `packages/ledger`, `apps/desk`, `apps/worker`, `services/validator`, `services/validator-review` and `services/executor` do not. | `grep -L '"type"' */*/package.json` today | Add `"type": "module"` to each. A probe today (`prep2/scripts-0e/r2/ws`, Node 26.14.0) shows a `MODULE_TYPELESS_PACKAGE_JSON` warning on stderr for each `.ts` file of a package without it, and none with it (high). |
| C6 | `import.meta` in test-loaded modules | Jest uses the SWC CommonJS transform (`jest.config.mjs`). `packages/core/scripts/schema-pipeline.ts` gets the repo root from `git rev-parse` to avoid `import.meta`. | `jest.config.mjs`; (rev1) `packages/core/scripts/schema-pipeline.ts:18-19` | Keep `import.meta` out of every module a test loads. Mains take paths from argv and their configuration (the sealer child entry is a config key, 2.4.1). |
| C7 | Network guard for child processes | `tests/setup/network-guard.setup.ts` and `network-guard.ts` exist and refuse non-loopback TCP. Extra hosts come from `GRANIVAN_TEST_DB_HOST`. | `ls tests/setup`; `jest.config.mjs:14` | Spawned mains get `--import <abs>/tests/setup/network-guard.setup.ts` through `execArgv`, the way 0d's child tests do (`0d-spec.md:979-983`). |
| C8 | Quarantine money paths | `tests/guards/lib/quarantine.ts:4` lists `services/executor`, `services/validator`, `packages/ledger`, `py/broker_*` | `grep -n` today | Spawned tests of the validator and executor live under `services/*/tests/` (plan §5.7, `plan:471`). A flaky one can then not be quarantined (G51), so they must be deterministic (section 3, D-TEST). |
| C9 | CI shape | Jobs `lint`, `typecheck`, `test-ts`, `test-py`, `roadmap`, `audit`, `schema-drift`, each `timeout-minutes: 10`; aggregate `required-checks` has 5. `test-ts` runs `npx jest --ci --json` and then `scripts/ci/check-test-population.ts`. | `.github/workflows/ci.yml:60-75`; `tests/guards/required-checks.test.ts` (`REQUIRED_CHECKS`) | No new check name. `test-ts` gains steps (section 6). **Depends on 0c as merged** for the Postgres service and the bootstrap and migrate steps (`0c-spec.md:1652-1700`). |
| C10 | Guard helpers | `repoFiles()` is at `tests/guards/lib/repo-files.ts`. The deferral marker is `(deferral marker)` (`tests/guards/lib/deferrals.ts`). | `ls tests/guards/lib` today | **Depends on 0a2 as merged**: 0a2 moves helpers to `tests/helpers/` (`phase-00:623-627`). Use whichever path is on `main`. |
| C11 | Local ESLint plugin | `eslint.config.mjs` is flat config with `tseslint.configs.strict` and no local plugin. | read today | **Depends on 0a2 as merged**: `eslint-rules/` registered as `local`, CommonJS `.js` (`phase-00:628-632`). The `no-bare-error` rule is added there. |
| C12 | `.secret-patterns` | Not present at 306a098 (`ls -a` today). | — | **Depends on 0a2 as merged** (`phase-00:574`). Planted secrets in 0e tests must not match its patterns (plan note, `plan:474`). |
| C13 | Root `CLAUDE.md` | Not present at 306a098. | `ls -a` today | **Depends on 0a2 as merged**. 0e adds nested `CLAUDE.md` rules (arch §13.5, `arch:1515`). |
| C14 | `LIVE_BINDING_ENABLED` retirement | OD-90 is settled. Step 7d's prompt removes the constant, its assignment guard and its `LIVE_NOT_ENABLED` tests (`docs/roadmap/phases/phase-07-operations.md:897,940-943,987`). | `grep -n` today | Build the constant exactly as specified (OD-90). The plan's Q18 adapt row (`plan:459`) is closed by H2. |
| C15 | §6.3.1 refusal codes | The table (`arch:828-897`) has no start-up code: none of `LIVE_NOT_ENABLED`, `BINDING_MISMATCH`, `CONFIG_REFUSED`, `SECRET_NOT_IN_ZONE`, `SECRET_BINDING_MISMATCH`, `DATABASE_BINDING_MISMATCH`, `SIGNING_KEY_ABSENT` or `LEDGER_UNWRITABLE`. | `grep -n` on arch today returns no row | 0e adds the rows (2.6.1). |
| C16 | Redis in the port text | (rev1) The plan's note (`plan:473`) says `docs/roadmap/03-port-inflect.md:144` lists a Redis check. It does not: line 144 is "Every image pinned by digest", and the probes row (line 145) points to `port-inflect/part-a-order-path-records-security-ops.md:217`, which already says "Drop … the Redis policy check: granivan has no Redis (D45)". | `sed -n 140,148p docs/roadmap/03-port-inflect.md` and `grep -n Redis docs/roadmap/port-inflect/part-a-*.md` today, high | Nothing to drop and no port text to fix. The 0e note records that the plan's citation is stale. |
| C17 | `/run/secrets` and the secrets mount | MH-25 (`docs/facts/08-mac-host.md:29`): Compose secrets are single files bind-mounted at `/run/secrets/<name>`, granted per service, Linux containers only. | read today; MH-25 cites docs.docker.com, high | The fixed root is `/run/secrets`. Spawned tests prepare it with sudo in CI (Q15, `plan:89`). (rev1) The test harness never deletes a file it did not write there (D-TEST). |
| C18 | Live account id file | OD-93: mounted into `executor-live`, `validator-live`, `ibkr-orders-live`, `ibkr-read-live` (arch §3.3). Its file name is not fixed. OD-89 (where else the number is stored) is open until 5f. | `arch:156-176`; `docs/decisions/OD-93.md` | Not declared in 0e. Step 5f adds it (T10). |
| C19 | YAML and Zod versions in core | `packages/core/package.json` depends on `yaml@2.9.1` and `zod@4.6.7`, has `"main": "src/index.ts"` and no `"exports"`. `dev-model-budget.ts` already loads YAML with `parse` (default core schema). No file at 306a098 imports a `@granivan/core/…` subpath (`grep -rn "@granivan/core/"` today, high); the 0c, 0d and 0b2 specs name none either (grep of the three specs today, medium). | read today | No new npm dependency. (rev1) `packages/runtime` depends on `yaml@2.9.1` and `zod@4.6.7` (the same exact pins). Core gains no `"exports"` field (2.0). |
| C20 | Python core | `py/core/pyproject.toml`: `requires-python ==3.12.*`, dependency `pydantic==2.14.4`. `uv.lock` holds `pyyaml 6.0.4` only as a transitive of `datamodel-code-generator` (dev group). | read today | Add `pydantic-settings==2.16.4` and `pyyaml==6.0.4` to py/core, and `types-pyyaml` to the dev group (section 5). |
| C21 | (rev1) `pg` reads `PG*` environment variables | `pg@8.23.1` (0c's pin, `0c-spec.md:45`) `lib/connection-parameters.js:9-22`: `val(key, config)` returns `config[key]` when set and otherwise `process.env['PG' + KEY]`; `PGSSLMODE` (`:26`), `PGCONNECT_TIMEOUT` (`:127`) and `PGAPPNAME`, `PGSSLNEGOTIATION` are read the same way; `lib/index.js:41` reads `NODE_PG_FORCE_NATIVE`. 0c's factory sets host, port, database, user, password, options and application name, so the fields left to the environment include `binary`, `client_encoding`, `replication`, `ssl` and `connect_timeout`. | npm tarball `pg-8.23.1.tgz` unpacked under `prep2/dl/0e-rev-pg/x/`, `grep -n process.env lib/*.js` today, high | "No environment variable is read" holds only for granivan's own code. 0e adds a start check (step 1b): a set variable whose name starts with `PG` or equals `NODE_PG_FORCE_NATIVE` refuses `CONFIG_REFUSED`, naming the variable and never its value. Spawned tests run with an environment of `PATH` only. |
| C22 | (rev1) Spool ownership for the child sealer | 0d: `openSpool` takes the owner lock `lock.owner.<pid>.<startToken>.<pidNsInode>` and returns a writer whose `owner` is `{ pid, startToken }` (`0d-spec.md:713-737`, `:813-818`); the child takes `owner = { pid: process.ppid, startToken }` from its first IPC message (`0d-spec.md:984-985`); without a live owner lock the sealer refuses `LEDGER_SPOOL_NOT_OWNED`. `openSpool` refuses `LEDGER_SPOOL_DIR_UNSAFE` only for a `<binding>` or `<processName>` directory that is a symlink, foreign-owned or group/other-accessible (`0d-spec.md:650-652`). | read today, medium (0d not merged) | The worker and executor mains open the spool before they fork the sealer (start steps 11 and 13). `SealerChildOptions` omits `owner` (`0d-spec.md:954`), so how the parent's start token reaches the child's message is 0d's: **depends on 0d as merged**. If the merged `startSealerChild` takes no owner and does not send the parent's own token, stop and report. |

**Stop rule.** 0c, 0d and 0b2 must be merged before 0e starts (plan §5.7 stop row, `plan:458`).
0a2 must be merged for C10 to C13. If any merged API differs from what this spec assumes, the
implementer stops and reports (arch §13.3).

---

## 2. Design

### 2.0 Layout (arch §10, `arch:1203-1239`)

```text
packages/core/src/
  errors.ts                  closed ErrorCode union, ERROR_CODES list, GranivanError, codeOf()
  live-binding.ts            LIVE_BINDING_ENABLED (leaf module, imports nothing)
  actor-context.ts           ActorContext, makeActorContext()
  process-registry.ts        PROCESSES, ProcessName, Zone, Binding, SecretDecl, lookupProcess()
  binding-token.ts           tokensOf(), bindingTokensIn(), endsInBinding()
packages/core/schemas/
  error-code.ts              z.enum(ERROR_CODES).meta({ title: 'ErrorCode' }) for the pipeline
packages/runtime/            NEW package @granivan/runtime (see 2.7; technical default T16, the Q10 precedent)
  src/config/
    strict-yaml.ts           parseStrictYaml(): the YAML subset (2.4.2); pure, string in
    check.ts                 checkProcessConfig(): every config and secret rule over values already read; pure
    read.ts                  readConfigInputs(): the file, the directory listing, lstat, the secret files (the only I/O)
    refusal.ts               ConfigRefusal, formatRefusal() (never prints a value)
    schemas/<process>.ts     one Zod schema module per process kind (five)
  src/probe-server.ts        node:http server for GET /livez and GET /readyz only
  src/readiness.ts           ReadyCheck, runReadiness() (single-flight, 2.1.1)
  src/start.ts               startProcess() and runStart(): the fixed start order
  src/shutdown.ts            SIGTERM and SIGINT handling
  src/database-binding.ts    checkDatabaseBinding()
  src/ledger-ready.ts        ledgerReadyCheck(), startLedgerSealer() (opens the spool, then forks the sealer)
apps/desk/src/main.ts        plain Node HTTP entry (no Next.js)
apps/desk/src/connections.ts openDeskConnections(), readFrom()
apps/worker/src/main.ts
services/validator/src/main.ts
services/validator-review/src/main.ts
services/executor/src/main.ts
deploy/config/<process>.yaml one file per process name (nine files, 2.4.1)
prisma/migrations/<ts>_database_binding_select/  GRANT SELECT on database_binding to five groups (2.7.4)
evals/config/vectors.json    shared TS/Python vectors: YAML subset, token matcher, loader rules
py/core/src/granivan_core/
  settings.py                load_settings(): the pydantic-settings helper
  strict_yaml.py             parse_strict_yaml(): the same YAML subset
  binding_token.py           tokens_of(), binding_tokens_in()
  errors.py                  GranivanError over the generated ErrorCode
  generated/error_code.py    generated by the schema pipeline (do not edit)
```

`packages/core/src/index.ts` (the barrel) exports `errors`, `live-binding`, `actor-context`,
`process-registry` and `binding-token`. All five are pure: no `node:fs`, no `node:http`, no
socket. (rev1) The configuration loader is not in core. The first draft put it under
`packages/core/src/config/` behind a new `"exports"` subpath. That gave core file I/O, against
the reason for keeping the runtime out of core, and an `"exports"` field would close every deep
import a merged 0b2 or 0d might use. The loader now lives in `packages/runtime/src/config/`, split
into a pure checker (`check.ts`, over the file text, the directory listing and the secret bytes)
and one module that reads them (`read.ts`). Core's `package.json` gains no `"exports"` field.

Workspace dependencies are exact `"0.0.0"` (plan §5.7, `plan:469`; `.npmrc` `save-exact=true`).

### 2.1 Item 1: skeletons with livez and readyz

**Mains.** Each main is a short file that only calls `startProcess` from `@granivan/runtime`
with its process kind's checks:

```ts
// services/executor/src/main.ts
import { startProcess } from '@granivan/runtime';
import { executorChecks } from './checks.ts';
await startProcess({ kind: 'executor', argv: process.argv.slice(2), checks: executorChecks });
```

`startProcess` never returns on a refusal. It writes one line to stderr and exits with the code's
exit status (table below).

(rev1) `startProcess(opts)` is a thin wrapper over `runStart`:

```ts
export type StartOutcome =
  | { readonly kind: 'refused'; readonly code: ErrorCode; readonly status: ExitStatus; readonly line: string }
  | { readonly kind: 'running'; readonly handle: RunningProcess };   // probe address, stop()
export function runStart(o: StartOptions & {
  readonly secretsRoot: string;              // tests: a temporary directory; startProcess: RUN_SECRETS_ROOT
  readonly env: Readonly<Record<string, string | undefined>>;   // only for the PG* check of step 1b
  readonly stdout: (line: string) => void; readonly stderr: (line: string) => void;
}): Promise<StartOutcome>;
export function startProcess(o: StartOptions): Promise<void>;   // runStart with the constants, then process.exit on a refusal
export function statusOf(code: ErrorCode): ExitStatus;           // total over the union
```

`runStart` is exported for in-process tests only (Q15: refusals are proved below the process
boundary). It is not a second configuration path: a main cannot reach it with another root,
because a main calls `startProcess`, which passes the constants, and T-G3 proves each main does.

**Command line.** `node <main>.ts --process <name> --config <absolute path> [--dev]`. `--process`
and `--config` are required, each exactly once. (rev1) `--dev` is optional, at most once, and takes
no value; it is the second, separate act that a dev profile needs (step 5). Anything else (an
unknown flag, a repeat, a positional argument, a value after `--dev`, a `--secrets-root`) refuses
with `CONFIG_REFUSED` naming the flag. No environment variable is used as configuration (G12; the
plan's "never read `DATABASE_URL` from the environment", `plan:472`); step 1b only checks that no
`PG*` variable is set (C21). The secrets root is the constant `RUN_SECRETS_ROOT = '/run/secrets'`
in `packages/runtime/src/start.ts`. The checker takes the root as a parameter, so loader and
`runStart` tests inject a temporary root (Q15). No main can pass another root: the argv parser has
no flag for it, and a test proves it (T-ARGV-2).

**Start order** (fixed; each step before the next; no socket before step 12):

1. Parse argv. Error: `CONFIG_REFUSED`.
   1b. (rev1) Environment check: a set variable named `PG…` or `NODE_PG_FORCE_NATIVE` refuses
   `CONFIG_REFUSED`, naming the variable (C21). Nothing else in the environment is read.
2. Look up `--process` in `PROCESSES`. The name must exist and its kind must equal the main's
   kind. Error: `BINDING_MISMATCH` when the kind disagrees (an executor main given
   `--process worker-paper`); `CONFIG_REFUSED` (naming `--process`) for an unknown name.
3. Live brake: if the registry binding is `live` and `LIVE_BINDING_ENABLED` is false, refuse
   `LIVE_NOT_ENABLED`. This runs before any file is read, so a live process refuses even with no
   config file and no secrets (G31). Desk is binding-neutral and does not stop here (2.3).
4. Read the config file and parse it with the strict YAML subset (2.4.2). Error: `CONFIG_REFUSED`
   with file and line, never the line's text.
5. Profile: the file's `profile` key selects `dev`, `paper` or `live`.
   - Order-path process: a paper process accepts `dev` or `paper`; a live process accepts only
     `live`. A live profile in a paper process, or a paper or dev profile in a live process,
     refuses `BINDING_MISMATCH`.
   - Desk: accepts `dev`, `paper` and `live`; desk's paper and live schemas are one schema (2.3).
   - (rev1) `dev` needs `--dev`, and `--dev` needs `dev`. Either without the other refuses
     `CONFIG_REFUSED` naming `profile` or `--dev`. So a production file that says `dev` does not
     start unless its command line also says so; 7b's Compose guard can then refuse `--dev`
     (handed to 7b, section 8.4).
6. Binding: an order-path file's `binding` key must equal the registry's binding. Error:
   `BINDING_MISMATCH`. Desk's file has no `binding` key (an unknown key there, `CONFIG_REFUSED`);
   desk's bindings are its two connection sections (2.3).
7. Schema: the profile's strict Zod schema (2.4.3). Errors, each naming the key path:
   `CONFIG_REFUSED` for missing, empty string, unknown key, wrong type, out of range. Before the
   schema runs, every string value is scanned for a connection string (2.4.4) and for a path into
   the secrets directory (2.5.2).
8. Foreign-binding scan of every string value (2.5.3). Errors: `SECRET_BINDING_MISMATCH` (a value
   that names a secret), `DATABASE_BINDING_MISMATCH` (the database name), `BINDING_MISMATCH` (any
   other value). The database name must also equal `granivan_<binding>` exactly
   (`DATABASE_BINDING_MISMATCH`). For desk the scan runs per section: values under
   `connections.paper` against binding paper, under `connections.live` against binding live, and a
   value outside `connections` that carries any binding token refuses `BINDING_MISMATCH` (desk's
   other values are binding-neutral).
9. Secrets (2.5): list the secrets directory; check each entry in the order of 2.5.2; read every
   start-required secret; check modes; check repeated values. Errors, in that order:
   `SECRET_BINDING_MISMATCH`, `SECRET_NOT_IN_ZONE`, `SECRET_FILE_INVALID`, `SECRET_FILE_MODE`,
   `CONFIG_REFUSED`.
10. Build the `ActorContext` for the process (2.6.4).
11. (rev1) Worker and executor: open the spool with 0d's `openSpool` (the process becomes the
    spool owner and holds `lock.owner.<pid>.<startToken>.<pidNsInode>`, `0d-spec.md:640-652`,
    `:713-737`). Errors are 0d's, raised before any socket: `LEDGER_SPOOL_DIR_UNSAFE`,
    `LEDGER_SPOOL_LOCKED`. The writer stays open for the life of the process.
12. Connect: `createDbClient` with the role from the registry (`<base>_<binding>`), then one
    transaction reads `current_database()` and the `database_binding` row (2.2.3). Errors:
    `DATABASE_UNREACHABLE`, `DATABASE_BINDING_MISMATCH`. Desk connects its paper connection only
    while the brake holds (2.3).
13. Worker and executor: fork the sealer child with `startSealerChild`, after step 11, so the
    child finds its parent's live owner lock (2.7.5). Wire the writer's `onAccepted` to
    `handle.wake()` and `onSpoolHealth` to `handle.reportSpoolHealth` (`0d-spec.md:721-722`,
    `:962-963`).
14. Start the probe server on the configured host and port. Install SIGTERM and SIGINT handlers.
    Write one line `started <process> <binding> probe <host>:<port>` to stdout, where `<port>` is
    the port actually bound (so a test may configure port 0, 2.4.3). Desk writes `started desk`.
    No value is printed.

Steps 1 to 11 make no socket. A test proves it (T-ORDER-1): with an unreachable database host and a
bad step-7 value, the refusal is `CONFIG_REFUSED`, not `DATABASE_UNREACHABLE`.

**Exit status.** One table in `packages/runtime/src/start.ts`; `statusOf(code)` is total over the
union:

| Exit status | Meaning |
|---|---|
| 0 | stopped on SIGTERM or SIGINT |
| 64 | `LIVE_NOT_ENABLED` |
| 65 | any configuration refusal: `CONFIG_REFUSED`, `BINDING_MISMATCH`, `SECRET_NOT_IN_ZONE`, `SECRET_BINDING_MISMATCH`, `SECRET_FILE_MODE`, `SECRET_FILE_INVALID` |
| 66 | `DATABASE_BINDING_MISMATCH` |
| 69 | `DATABASE_UNREACHABLE` |
| 70 | any other code (for example 0d's `LEDGER_SPOOL_DIR_UNSAFE` at step 11) or an internal error after start |

The stderr line is `refused <CODE>: <reason>`, where the reason names a key, a flag, a file
name or a line number, and never a value (2.5.6). Tests assert the code and the status of every
row (`phase-00:1624-1626`; T-EXIT-*, section 3.1). The exact numbers are a technical default (T1).

**Probe server** (`packages/runtime/src/probe-server.ts`). `node:http` `createServer`. Only
`GET /livez` and `GET /readyz` are served; any other method or path is 404 with an empty body.
Bind host and port are required config keys (`probe.host`, `probe.port`); there is no default
port. (rev1) `probe.port` admits 0 (the system picks a port, reported on the started line) so
spawned tests need no free-port race. T-CFG-5 refuses 0 in every committed `deploy/config` file.

- `GET /livez` answers `200` with `{"status":"alive"}` while the event loop runs. No timestamp, no
  uptime (plan note; the 0b2 no-wall-clock lint). This differs from inflect's livez, which returns
  a timestamp and uptime (`src/app/api/livez/route.ts:20-22`).
- `GET /readyz` runs every check of the process in parallel (2.1.1) and answers:

```json
{ "status": "ready" | "not_ready",
  "binding": "paper",
  "checks": [ { "name": "database", "status": "ok" },
              { "name": "ledger", "status": "error", "code": "LEDGER_UNWRITABLE", "detail": "SEALER_STALE" } ],
  "failed": ["LEDGER_UNWRITABLE"] }
```

HTTP `200` when every check is ok, `503` otherwise. `failed` lists every failing check's code in
the order of the check list, with repeats removed. `detail` is optional and comes from a closed
enum (the ledger reader's reasons); it is never error text.

### 2.1.1 Readiness checks (closed list per process kind)

```ts
export type CheckName = 'database' | 'database_binding' | 'ledger' | 'signing_key' | 'desk_live_connection';
export type CheckResult =
  | { readonly status: 'ok' }
  | { readonly status: 'error'; readonly code: ErrorCode; readonly detail?: ReadyDetail };
export interface ReadyCheck { readonly name: CheckName; run(signal: AbortSignal): Promise<CheckResult>; }
export function runReadiness(checks: readonly ReadyCheck[], timeoutMs: number): Promise<ReadinessReport>;
```

| Process kind | Checks, in order |
|---|---|
| desk | `database` (paper connection), `database_binding` (paper), `desk_live_connection`, which reports ok and a body field `"live":"closed"` while the brake is false (2.3). (rev1) In every desk profile. |
| worker | `database`, `database_binding`, `ledger` |
| validator | `database`, `database_binding`, `signing_key` |
| validator-review | `database`, `database_binding` |
| executor | `database`, `database_binding`, `ledger` (rev1: no key check, see below) |

- `database`: `SELECT 1` in a transaction. Error `DATABASE_UNREACHABLE`.
- (rev1) Every database query of a readiness check runs in its own transaction whose first
  statement is `SET LOCAL statement_timeout = <probe.check_timeout_ms>`, so the server cancels a
  query the check has given up on, and the pooled connection comes back. The transaction is also
  bounded by 0c's `transactionTimeoutMs` (`0c-spec.md:248`). `runReadiness` is single-flight: a
  `/readyz` request that arrives while a run is in flight waits for that run and gets its report,
  so probes cannot multiply queries on the pool (`pool_size` is small). An abandoned check is
  never retried inside the run.
- `database_binding`: re-reads `current_database()` and the `database_binding` row each time, so
  a row changed after start is caught. Error `DATABASE_BINDING_MISMATCH` (or
  `DATABASE_UNREACHABLE` when the read fails).
- `ledger`: 2.7.3. Error `LEDGER_UNWRITABLE`.
- `signing_key` (validator only): (rev1) absent → `SIGNING_KEY_ABSENT`; present but not a regular
  file (`lstat`), empty or longer than 4096 bytes → `SECRET_FILE_INVALID`; present with a mode other
  than exactly 0400 → `SECRET_FILE_MODE`. Until Step 1d no file exists, so it reports
  `SIGNING_KEY_ABSENT` (`phase-00:1589-1591`). The key is not parsed or loaded in 0e: format
  checking is Step 1d's. A key file may contain LF (PEM), so the password rule "no CR or LF" does
  not apply to it.
- (rev1) The executor has no key check in 0e. The first draft added `ticket_public_key` with a new
  code `TICKET_PUBLIC_KEY_ABSENT`; that kept `executor-paper` not ready until Step 1d, which the
  prompt does not ask (it names only the validator's `SIGNING_KEY_ABSENT`) and which the exit text
  ("report readiness", `phase-00:1660-1661`) does not need. The executor's public-key path is still
  declared and mode-bound at start, by the `checked-if-present` policy (2.5.1). Step 1d, which
  writes the file and the reader, adds the readiness check with its code.
- Each check runs under `AbortSignal.timeout(probe.check_timeout_ms)`. A check that does not
  finish reports `READY_CHECK_TIMEOUT` **(new, from the plan)**. `probe.check_timeout_ms` is a
  required key (1..10000). inflect uses a fixed 2000 ms (`src/app/api/readyz/route.ts:64`); here
  it is config (G12).
- A check never throws to the server. A thrown error inside a check becomes its code; the error's
  message is not logged (it could hold driver text) and only its class name and SQLSTATE are
  logged.

The validator has no `ledger` check in 0e (technical default T6). (rev1) OD-86 says "each
process's readyz reads its own row on the `system` chain" (`docs/decisions/OD-86.md`). Its own
row is the row its own sealer keeps. In 0e only the worker and the executor seal (prompt item 7,
`phase-00:1600-1604`, written under OD-86 in H2); a validator check now would read `NO_ROW` for
ever, since nothing writes that row before the validator has a spool. Step 1d, which gives the
validator its first ledger write and so its spool and sealer, adds the check.

### 2.1.2 Shutdown

`installShutdown({ server, closers })`: on the first SIGTERM or SIGINT, stop accepting
connections (`server.close()`), stop the sealer child (`handle.stop()`, which sends SIGTERM and
waits for its exit), (rev1) close the spool writer (`writer.close()`, which releases the owner
lock; it comes after the child has stopped, because the child's sealer checks that lock),
close each database client, then `process.exit(0)`. A second signal exits
at once with status 70. The stop has a deadline `shutdown.deadline_ms` (required key,
1000..60000): if not finished by then, exit 70. 0f builds the general shutdown interface; 0e's
helper is the minimum the prompt asks ("exits on SIGTERM", `phase-00:1543`), and 0f may replace it.

PID 1 behaviour in a container is not provable in 0e (no Compose until 7b; plan "hardest to
prove", `plan:506`). The main installs its own handler, so it does not rely on Node's default.

### 2.2 Item 2: bindings

### 2.2.1 Process registry (`packages/core/src/process-registry.ts`)

```ts
export type Binding = 'paper' | 'live';
export type Zone = 'DESK' | 'BRAIN' | 'GATE' | 'VAULT';
export type ProcessKind = 'desk' | 'worker' | 'validator' | 'validator-review' | 'executor';
export type RoleBase = 'desk' | 'worker' | 'validator' | 'validator_review' | 'executor';
export type SecretKind = 'db-password' | 'signing-key' | 'ticket-public-key';
// (rev1) four policies; 2.5.1 says what each one checks and when
export type SecretPolicy = 'start-required' | 'readiness-checked' | 'checked-if-present' | 'live-connection';

export interface SecretDecl {
  readonly name: string;              // file name under the secrets root, e.g. 'db-worker-paper'
  readonly kind: SecretKind;
  readonly policy: SecretPolicy;
  readonly binding: Binding;          // the binding token the name ends in
}

export interface OrderPathProcess {
  readonly name: `${Exclude<ProcessKind, 'desk'>}-${Binding}`;
  readonly kind: Exclude<ProcessKind, 'desk'>;
  readonly zone: 'BRAIN' | 'GATE' | 'VAULT';
  readonly binding: Binding;
  readonly roleBase: Exclude<RoleBase, 'desk'>;
  readonly secrets: readonly SecretDecl[];
  readonly orderPath: true;
}

export interface DeskProcess {
  readonly name: 'desk';
  readonly kind: 'desk';
  readonly zone: 'DESK';
  readonly roleBase: 'desk';
  readonly connections: { readonly paper: SecretDecl; readonly live: SecretDecl };
  readonly orderPath: false;
}

export type ProcessEntry = OrderPathProcess | DeskProcess;
export const PROCESSES: Readonly<Record<ProcessName, ProcessEntry>>;   // nine entries
export function lookupProcess(name: string): ProcessEntry | null;
export function roleOf(entry: OrderPathProcess): `${RoleBase}_${Binding}`;
export function roleOfDesk(binding: Binding): `desk_${Binding}`;
export function databasePasswordDecl(entry: OrderPathProcess): SecretDecl;  // (rev1) the one db-password decl
```

The nine entries (arch §3.1 and §3.2, `arch:99-108`, `arch:118-128`):

| Name | Kind | Zone | Binding | Role | Secrets (name, kind, policy) |
|---|---|---|---|---|---|
| `desk` | desk | DESK | both (connections) | `desk_paper`, `desk_live` | `db-desk-paper` (db-password, start-required); (rev1) `db-desk-live` (db-password, live-connection) in every profile (2.3) |
| `worker-paper` | worker | BRAIN | paper | `worker_paper` | `db-worker-paper` (db-password, start-required) |
| `worker-live` | worker | BRAIN | live | `worker_live` | `db-worker-live` (db-password, start-required) |
| `validator-paper` | validator | GATE | paper | `validator_paper` | `db-validator-paper`; `ticket-signing-key-paper` (signing-key, readiness-checked) |
| `validator-live` | validator | GATE | live | `validator_live` | `db-validator-live`; `ticket-signing-key-live` (signing-key, readiness-checked) |
| `validator-review-paper` | validator-review | GATE | paper | `validator_review_paper` | `db-validator_review-paper` |
| `validator-review-live` | validator-review | GATE | live | `validator_review_live` | `db-validator_review-live` |
| `executor-paper` | executor | VAULT | paper | `executor_paper` | `db-executor-paper`; (rev1) `ticket-public-key-paper` (ticket-public-key, checked-if-present) |
| `executor-live` | executor | VAULT | live | `executor_live` | `db-executor-live`; (rev1) `ticket-public-key-live` (ticket-public-key, checked-if-present) |

- The database file names follow 0c exactly (`db-<base>-<binding>`, underscores kept,
  `0c-spec.md:491-495`). **Depends on 0c as merged.**
- (rev1) The database password path is derived, never configured: `<secrets root>/<name>` of the
  entry's one db-password declaration (`databasePasswordDecl`; for desk, the connection's). There is
  no `password_file` key. The path is handed to 0c's `createDbClient` as `passwordFile`
  (`0c-spec.md:238-263`), which reads the file (OD-91: the process reads the password from a file
  path, never from a URL).
- The key file names `ticket-signing-key-<b>` and `ticket-public-key-<b>` are new. They follow the
  whole-token rule and say what they hold. Step 1d creates the paper files under these names; if
  1d chooses others, it changes this table (technical default T7).
- The registrar credential (`db-registrar-<b>`, read by the executor after verifying a signature,
  `0c-spec.md:513`) is not declared in 0e. No executor code in 0e uses it, and a declared
  start-required secret with no reader would be a credential mounted for nothing (G28). Step 4c or
  4h declares it with its first reader (plan note, `plan:474`).
- Every `name` of an order-path entry is `<kind>-<binding>`, so "the binding comes from the
  process name" (`phase-00:1547-1550`) holds by construction. A unit test derives the binding from
  the name's last token and compares (T-REG-1).

### 2.2.2 `BINDING_MISMATCH`

Raised when any of these disagree, each with a reason naming what disagreed:

1. The main's kind and the registry kind of `--process` (start step 2).
2. The profile and the registry binding (step 5): `live` profile in a paper process, `dev` or
   `paper` profile in a live process.
3. The file's `binding` key and the registry binding (step 6). Desk has no `binding` key.
4. A string value that carries the foreign binding token (step 8). Example: `spool_root:
   /var/granivan/live` in a paper process. (rev1) The database name is checked by 2.2.3, not here.
   In desk, each `connections.<b>` section is checked against its own `<b>`; a binding token in any
   desk value outside `connections` refuses.

### 2.2.3 `DATABASE_BINDING_MISMATCH`

Raised by:

1. Config (step 7): the database name is not exactly `granivan_<binding>`, or it carries the foreign
   token. No socket is made. Example: `worker-paper` with `database.name: granivan_live`
   refuses here, which covers "a paper process given a live database URL refuses"
   (`phase-00:1625-1626`) in the form OD-91 allows (host, port, name, role, password file; no URL).
2. Connect (step 12) and the `database_binding` readiness check: in one READ COMMITTED transaction,

```sql
SELECT current_database() AS db, (SELECT binding FROM public.database_binding) AS binding;
```

   `db` must equal the configured name, and `binding` must equal the process binding in upper case
   (`PAPER` or `LIVE`; 0c's column and CHECK, `0c-spec.md:560-562`). A missing row, a NULL or any
   other value refuses. **Depends on 0c as merged** for the table name, column name and values.

(rev1) 0c grants no role SELECT on `database_binding` (`0c-spec.md:589-592`, grants table
`:1304`, `:1338`). (Seam check, 2026-12-10.) 0d grants it to its five ledger roles, `worker`,
`validator`, `executor`, `registrar` and `updater`, because its sealer reads the row at start
(0d spec, grants table, and 0d2 request R5). So 0e's own forward migration
`prisma/migrations/<ts>_database_binding_select/migration.sql` grants only the two roles 0e
connects with that 0d did not:

```sql
GRANT SELECT ON public.database_binding TO desk, validator_review;
```

With 0d's grant, the five group roles 0e connects with can read it, as can 0d's `registrar` and `updater`; no other role can (plan §5.7, `plan:465`: "a
forward migration granting SELECT only"). The 0c migration that "is checked against how 0d's
single-writer guard treats GRANT" (`plan:465`) is re-read at implementation: if that guard counts
a GRANT on another table as a write, stop and report. The same PR updates the 0c tests that assert
the refusal for every role: `tests/db/database-binding.test.ts` (`0c-spec.md:1495`) keeps the
refusal for the other six bases and asserts SELECT succeeds for the seven roles 0d and 0e grant, and 0c's statement at
`0c-spec.md:1363` is updated in `packages/db/CLAUDE.md` if it was copied there. **Depends on 0c as
merged** for the group role names.

The row check is what makes the hardening item "whatever the database name" true
(`phase-00:1657`): the name check alone could pass on a renamed live database.

### 2.3 Desk: two connections, the live one closed

Desk is one process (arch §3.2, `arch:120`; `phase-00:1553-1559`). It is not on the order path,
takes no binding from its name, and is started as `--process desk`.

(rev1) Desk config has a `connections` section with both sub-sections in **every** profile: "Desk
has both connection sections and never opens live while the brake is false" (`plan:467`). After 7d
only the desk role's grants gate the live connection (OD-92), so the live section must already be
declared and validated; a profile that dropped it would have to be changed by the step that removes
the brake. The two sub-sections use one schema; they differ only in which binding token they must
carry.

| Profile | `connections.paper` | `connections.live` |
|---|---|---|
| dev | required, validated | required, validated, never opened while the brake holds |
| paper | required, validated | required, validated, never opened while the brake holds |
| live | required, validated | required, validated, never opened while the brake holds |

While `LIVE_BINDING_ENABLED` is false, in every profile:

- `connections.live` is validated like any other section (no connection string, database name
  `granivan_live`, port range, every key present).
- The secret `db-desk-live` has the `live-connection` policy: it is declared, so its presence in
  the secrets root is not `SECRET_NOT_IN_ZONE`, but it is **not read**: the file is not opened, its
  mode is not checked and its value is not compared with others. Reading the live password while
  the brake holds would put a live credential in a process memory for nothing.
- No `DbClient` is created for live. The `DeskConnections` type makes the closed state explicit:

```ts
export type DeskConnection<B extends Binding> =
  | { readonly binding: B; readonly state: 'open'; readonly db: DbClient }
  | { readonly binding: B; readonly state: 'closed'; readonly reason: 'LIVE_NOT_ENABLED' };
export interface DeskConnections {
  readonly paper: DeskConnection<'paper'> & { readonly state: 'open' };
  readonly live: DeskConnection<'live'>;          // (rev1) never null: declared in every profile
}
export interface BindingLabelled<T> { readonly binding: Binding; readonly value: T; }
export function readFrom<T>(c: DeskConnection<Binding> & { state: 'open' }, fn: (tx: Tx) => Promise<T>): Promise<BindingLabelled<T>>;
```

`readFrom` is the only way desk code reads; it returns every result labelled with the binding it
came from (`phase-00:1558`). In 0e desk's only reads are its readiness checks.

- `openDeskConnections(config, brake)` in `apps/desk/src/connections.ts` is the one function that
  can open the live connection. It takes the brake as a parameter so a unit test can show that
  with `brake = false` it returns `state: 'closed'` and calls neither `createDbClient` nor the
  secret reader for live (spies), and with `brake = true` (a test-only argument, never the
  constant) it opens both (T-DESK-1).
- Once Step 7d removes the constant, only the desk role's grants gate the live connection (OD-92).
  7d deletes the `brake` parameter.
- Desk declares no signing key, no public key and no broker credential. The registry guard (T-G4)
  holds it. Any other file in the secrets root is `SECRET_NOT_IN_ZONE` for desk (2.5.2).

Committed `deploy/config/desk.yaml` (values are placeholders, as in 2.4.1):

```yaml
profile: "paper"
probe:
  host: "0.0.0.0"
  port: 8080
  check_timeout_ms: 2000
shutdown:
  deadline_ms: 10000
connections:
  paper:
    host: "postgres"
    port: 5432
    name: "granivan_paper"
    pool_size: 2
    connect_timeout_ms: 5000
    lock_wait_timeout_ms: 2000
    transaction_timeout_ms: 30000
    application_name: "desk"
  live:
    host: "postgres"
    port: 5432
    name: "granivan_live"
    pool_size: 2
    connect_timeout_ms: 5000
    lock_wait_timeout_ms: 2000
    transaction_timeout_ms: 30000
    application_name: "desk"
```

The desk profile is `paper` in the committed file: one desk serves both bindings, and the profile
says which schemas apply (2.4.3), not which binding desk runs. Desk accepts `dev`, `paper` and
`live`; the paper and live desk schemas are the same in 0e.

### 2.4 Item 4: typed configuration per zone

### 2.4.1 Files

`deploy/config/<process>.yaml`, one per process name (nine). Each order-path file names its
profile and its binding inside the file (plan §5.7, `plan:467`):

```yaml
# deploy/config/worker-paper.yaml
profile: "paper"
binding: "paper"
probe:
  host: "0.0.0.0"
  port: 8081
  check_timeout_ms: 2000
shutdown:
  deadline_ms: 10000
database:
  host: "postgres"
  port: 5432
  name: "granivan_paper"
  pool_size: 4
  connect_timeout_ms: 5000
  lock_wait_timeout_ms: 2000
  transaction_timeout_ms: 7000        # <= ledger.lock_timeout_ms + 5000 (cross-key rule below)
  application_name: "worker-paper"
ledger:
  spool_root: "/var/lib/granivan/spool"
  sealer_child_entry: "/app/packages/ledger/dist/sealer-child.js"
  lock_timeout_ms: 2000
  pass_interval_ms: 500
  sealer_seen_limit_ms: 5000
  oldest_unsealed_limit_ms: 60000
```

- The live files exist with `profile: "live"`. They cannot start while the brake holds; a test
  loads each through the pure checker (not a main) with the brake check skipped, to prove the
  files themselves are valid (T-CFG-5).
- Dev files are not committed in 0e. The dev stack is Step 1a2's (`phase-00:1573-1574`). The
  dev profile schemas exist, and loader tests use dev fixtures under `tests/fixtures/config/`.
- The role is not a config key. It is derived from the registry (`plan:472`). A `role` key is an
  unknown key.
- (rev1) There is no password key. The database password path is derived from the registry
  (2.2.1). A string value anywhere in the file that names a path inside the secrets root refuses
  (2.5.2), so a file cannot point a process at another process's secret.
- (rev1) `ledger.sealer_child_entry` is the absolute path of 0d's built child entry, which 0d makes
  required with no default (`0d-spec.md:954-957`, `:970-976`). It is config, not a constant,
  because the path differs between the image and a test checkout. A relative path refuses
  `CONFIG_REFUSED`. **Depends on 0d as merged** for the entry's file name.
- (rev1) Cross-key rules, checked after the schema (step 7) with `CONFIG_REFUSED` naming both keys:
  `database.transaction_timeout_ms <= ledger.lock_timeout_ms + 5000` (0d's `startSealerChild`
  refuses otherwise with `LEDGER_CONFIG_INVALID`, `0d-spec.md:590-591`; refusing it at config
  time names the keys an operator edits), and `ledger.sealer_seen_limit_ms >
  2 × ledger.pass_interval_ms` (0d's rule, `0d-spec.md:1507`).
- (rev1) `probe.port` admits `0..65535` so in-process tests can ask for an ephemeral port; a
  committed file with port 0 refuses (T-CFG-5).
- Values shown above are placeholders for the spec. The implementer chooses the committed values
  and records them in the note. They are data, not code defaults (G12).

### 2.4.2 The YAML subset (same in TS and Python)

Probes today showed both libraries are unsafe as used by default:

- yaml 2.9.1: `017` → `17`, `0o17` → `15`, `0x1F` → `31`, `1e3` → `1000`, `True` → `true`;
  `DUPLICATE_KEY` and `BAD_INDENT` error messages contain the line's text; anchors, aliases and
  multi-document streams parse silently; a `%YAML 1.1` directive is accepted
  (`prep2/scripts-0e/probe-ts.mjs`, `prep2/scripts-0e/r2/probe2.mjs`, run today, high).
- PyYAML 6.0.4 `safe_load`: a duplicate key is last-wins (`{"a": 2}`); a `ScannerError` message
  contains the secret value on the line (`prep2/scripts-0e/probe_py.py` Y2, Y3, re-run today,
  high).

So neither side calls `toJS()` or `safe_load`. Each walks the library's node tree or event stream
and accepts only this subset:

- (rev1) Bytes first, before any library sees the file: only printable ASCII (`0x20..0x7E`) and LF.
  A BOM, CR, TAB or any other byte refuses with its line. yaml 2.9.1 accepts a BOM, CRLF and a TAB
  in a value silently (checker probe, re-read today, high), so this cannot be left to the parser.
- Exactly one document. No `%YAML` or `%TAG` directive, implicit or explicit. No `---` or `...`.
  (rev1) yaml 2.9.1 accepts an explicit `%YAML 1.2` without an error, so the walker reads
  `doc.directives.yaml.explicit`, `doc.directives.docStart` and `doc.directives.docEnd`; Python
  reads `DocumentStartEvent.version`, `.tags`, `.explicit` and `DocumentEndEvent.explicit`.
- No tag, no anchor, no alias, no flow collection (`{}` or `[]`), no sequence.
- Block mappings only, at most 3 levels deep. Comments are allowed.
- Keys: plain scalars matching `^[a-z][a-z0-9_]*$` (this also refuses the merge key `<<`). No
  duplicate key at any level. (rev1) A key must start at the first non-space column of its line:
  that refuses the explicit key form `? a`, which yaml 2.9.1 parses to an ordinary plain key whose
  type does not show it (its range starts after `? `, checker probe, high). TS compares the key
  node's `range[0]` with the line's first non-space offset; Python compares `start_mark.column`.
- Values: a double-quoted string with no backslash and no character below U+0020 or U+007F; a plain
  decimal integer `^(0|[1-9][0-9]{0,14})$`; plain `true` or `false`. Every other plain scalar
  (`yes`, `null`, `~`, `1.5`, `0x1F`, `1_000`, `2026-12-09`, a bare word) refuses. A single-quoted,
  literal or folded scalar refuses.
- Any library error becomes `CONFIG_REFUSED: <file>: line <n>: not in the configuration subset`.
  The library's message is discarded (it may contain a value).

TS: `parseDocument(src, { schema: 'failsafe', uniqueKeys: true, merge: false, strict: true,
prettyErrors: false, lineCounter })` with a fresh `new LineCounter()` gives string scalars with
their `type` (`QUOTE_DOUBLE` or `PLAIN`), tags, anchors, `isAlias` and `flow`, and error lines
through `lineCounter.linePos(err.pos[0])`. (rev1) Without a `LineCounter`, `linePos` is undefined
on every error (probe today, `prep2/scripts-0e-rev/lines.mjs`, high), so the first draft's line
numbers would have been missing in TS.

Python: (rev1) `yaml.parse(stream, Loader=yaml.SafeLoader)`, pinned, not `CSafeLoader`: on the
same file `CSafeLoader` reports a plain scalar's `style` as `''` and `SafeLoader` as `None`
(`prep2/scripts-0e-rev/style.py`, PyYAML 6.0.4 with libyaml, run today, high). The walker treats
both `None` and `''` as plain, so the choice of loader cannot change a decision, and the shared
vectors are also run through `CSafeLoader` when it is available (P-YAML). `tag`, `anchor`,
`AliasEvent` and `flow_style` are visible. A duplicate key is not a PyYAML error; the walker finds
it and reports the second key's `start_mark.line + 1`. Error lines come from `problem_mark.line + 1`.

(rev1) Lines agree on the cases probed today: TAB in a value at line 2, an unterminated quote at
line 3, a bad indent at line 3, a missing space after a colon at line 1, a duplicate key at line 2,
in yaml 2.9.1 with `LineCounter`, PyYAML `SafeLoader` and `CSafeLoader`
(`prep2/scripts-0e-rev/lines.mjs`, `style.py`, high). Where they may not agree on other errors,
the vectors pin the code always and the line only where the vector names one.

`evals/config/vectors.json` holds the subset vectors (accept and refuse cases, each with the
expected error code and, where pinned, the line). Both languages run every vector. `evals/README.md`
gains a line.

### 2.4.3 Zod schemas per process

(rev1) `packages/runtime/src/config/schemas/<kind>.ts` exports one schema per profile:

```ts
export const workerSchemas: ProfileSchemas<WorkerConfig> = {
  dev:   z.strictObject({ ...common, ...ledgerKeys, ...devOnly }),
  paper: z.strictObject({ ...common, ...ledgerKeys }),
  live:  z.strictObject({ ...common, ...ledgerKeys }),
};
```

- Every object is `z.strictObject` (unknown key refuses). No key may get a value the file did not
  write. (rev1) The first draft's check (walk `z.toJSONSchema`, fail on a `default` or a
  non-required property) misses `.prefault()` and `z.preprocess()`: both supply a value and both
  pass that walk (checker probe with zod 4.6.7, re-run today, high). So T-CFG-6 is two checks:
  (a) a lint (`no-restricted-syntax`, T-G9's block) over `packages/runtime/src/config/schemas/**`
  refusing calls named `default`, `prefault`, `catch`, `optional`, `nullish` and `preprocess`;
  (b) a behavioural test: for each process kind and profile, take a valid fixture, and for every
  leaf key path read from the schema's JSON Schema, remove that key and assert the result fails
  with a `missing` issue at exactly that path. (b) catches any mechanism (a)'s names miss.
- Empty string is unset: before Zod runs, the checker turns `""` into a missing key, so the message
  is "missing required key `database.host`", the same as an absent key (`phase-00:1568-1571`).
- Zod issues are mapped to `CONFIG_REFUSED` with the key path and the issue kind only. The issue's
  `input` is never read. `reportInput` is never set (probe today: zod 4.6.7 issues carry no input
  unless `reportInput: true`, high). The same lint block (T-G9) bans `reportInput` in
  `packages/runtime/src/config`.
- Ranges: (rev1) `probe.port` 0..65535 (0 only in tests; a committed file refuses it, T-CFG-5),
  `database.port` 1..65535; `check_timeout_ms` 1..10000; the database limits as 0c's
  `DbClientOptions` (`0c-spec.md:238-263`); the ledger keys as 0d's (`0d-spec.md:1501-1514`). The
  cross-key rules are in 2.4.1. **Depends on 0c/0d as merged** for the ranges.
- Config keys use `snake_case` in YAML. The checker maps them to the camelCase options of 0c and 0d
  (`DbClientOptions`, `SealerChildOptions`, the reader options) in one function per process.
  0c's `parseDbClientOptions` and 0d's `LEDGER_CONFIG_INVALID` path are not used by mains: the
  0e checker is the one place a process's config is checked, and it passes already-typed options.
  0c and 0d keep their own constructor checks as a second line.
- Desk's schema is `{ profile, probe, shutdown, connections: { paper: conn, live: conn } }` with one
  `conn` schema (2.3).
- The planted dev-only key (`phase-00:1574-1577`): the worker's dev schema declares
  `dev_fake_broker: z.boolean()` (`devOnly`). Step 1a2 decides whether it stays. It exists so the
  guard test has a real dev-only key, not one made up in a test (T-CFG-4).

### 2.4.4 Connection strings

(rev1) Every string value is checked before the schema. A value refuses `CONFIG_REFUSED: <key
path>: a connection string` when any of these hold:

1. it contains `://`;
2. it matches `/[^\s\/@:]+:[^\s\/@]*@/` (a `user:password@` part, with or without a scheme);
3. it matches `/password=/i` (a keyword or query parameter).

No 0e key takes a URL, so rule 1 costs nothing. The first draft's rule (`URL.canParse` with a
non-empty `password`, or a lower-case scheme regex) missed `postgresql://h/db?password=x`,
`u:p@h` (which `URL` parses as scheme `u:`) and `POSTGRES://u:p@h` (checker probe, re-run today,
high). The new rule was run on nine refusing values (`postgres://u:planted@h/granivan_paper`,
`POSTGRES://u:planted@h/granivan_paper`, `postgresql://h/db?password=planted`, `u:planted@h`,
`//u:planted@h/db`, `host=h password=planted`, `postgres:///db?host=/tmp&PASSWORD=planted`, and two
more) and nine accepted values (host names, file paths, `granivan_paper`, `0.0.0.0`): no mismatch
(`prep2/scripts-0e-rev/url.mjs`, Node 26, run today, high). The check runs before the unknown-key
check, so `database_url: postgres://u:p@h/granivan_paper` refuses as a connection string, not
merely as an unknown key (`phase-00:1630-1631`, OD-91). The value is not printed.

### 2.4.5 Repeated secret values

After every start-required secret is read (2.5), the checker compares values pairwise (by
SHA-256 digest, so no two raw values are held in one comparison structure longer than needed).
Equal values under two names refuse `CONFIG_REFUSED: secrets <name1> and <name2> hold the same
value`. A config string value equal to any secret value also refuses, naming the key and the
secret name (a password pasted into a non-secret key). Files with the `readiness-checked`,
`checked-if-present` and `live-connection` policies are not read for their value at start, so they
are not compared; the step that first reads each one adds the comparison.

### 2.4.6 Python helper (`py/core/src/granivan_core/settings.py`)

```python
class GranivanSettings(BaseSettings):
    model_config = SettingsConfigDict(
        extra="forbid", case_sensitive=True, hide_input_in_errors=True,
        env_prefix="", env_file=None, secrets_dir=None, validate_default=True,
        frozen=True,
    )
    @classmethod
    def settings_customise_sources(cls, settings_cls, init_settings, env_settings,
                                   dotenv_settings, file_secret_settings):
        return (init_settings,)   # no environment, no .env, no secrets dir source

def load_settings(model: type[T], *, config_path: Path, secrets_root: Path,
                  declared: Sequence[SecretDecl], binding: Binding) -> T: ...
```

- Reads the YAML file with `parse_strict_yaml` (2.4.2, `yaml.SafeLoader`), applies the
  empty-string-is-unset rule, the connection-string rule of 2.4.4 (the same three patterns, the
  third with `re.IGNORECASE`), the foreign-token scan and the secrets rules in 2.5.2's order, then
  calls `model(**data)` and catches `ValidationError`.
- Errors are reported from `e.errors(include_input=False, include_url=False,
  include_context=False)` (location and type only). `str(e)` is never used: a probe today shows the
  default string contains the input value (P1), and `hide_input_in_errors=True` stops it (P2)
  (pydantic-settings 2.16.4, pydantic 2.14.4, re-run today, high).
- `settings_customise_sources` returns only `init_settings`. Probe today (P3): the environment
  source is on by default and picked up a variable; with only `init_settings`, a missing key reports
  `missing` (P4). P5: an empty string stays `""`, so the helper removes it before validation.
- pydantic-settings' own `secrets_dir` source is not used: it reads every file under the
  directory, strips values and only warns on a missing directory (facts file, today), which breaks
  the declared-names and exact-mode rules.
- Raises `GranivanError(code, reason)` where `code` is an `ErrorCode` (2.6.2). Same codes as TS:
  `CONFIG_REFUSED`, `SECRET_NOT_IN_ZONE`, `SECRET_BINDING_MISMATCH`, `SECRET_FILE_MODE`,
  `SECRET_FILE_INVALID`, `BINDING_MISMATCH`, `DATABASE_BINDING_MISMATCH`.
- First user: Step 1b (`phase-00:1572-1573`). Python services have no live brake yet (plan note,
  `plan:474`; flag for 1b and 5a).

### 2.5 Item 5: secrets per zone

### 2.5.1 Root and files

- Root: `/run/secrets` (MH-25). One file per secret, named exactly as declared. Mains take no root
  argument; only `runStart`'s in-process callers (tests) pass another root (2.1, T-ARGV-2).
- (rev1) The four policies, each checked at a fixed point:

| Policy | Used by | At start (step 9) | At readiness |
|---|---|---|---|
| `start-required` | every db password but `db-desk-live` | must exist; regular file (`lstat`, not a symlink); mode exactly `0400` (`st.mode & 0o777`); 1..4096 bytes; no NUL, CR or LF; value read | 0c reads it again at each connect |
| `readiness-checked` | validator signing key | not opened | `signing_key` check (2.1.1): absent `SIGNING_KEY_ABSENT`; not a regular file, empty or over 4096 bytes `SECRET_FILE_INVALID`; mode not `0400` `SECRET_FILE_MODE`; LF allowed (PEM) |
| `checked-if-present` | executor public key | absent is fine; if present, the same file rules as the signing key (LF allowed, ≤ 4096 bytes, mode `0400`), value not read | none in 0e; Step 1d adds the check and its code |
| `live-connection` | `db-desk-live` | not opened, not stat-ed, not compared, while the brake holds (2.3) | `desk_live_connection` reports `closed` |

- Errors for a start-required file: missing → `CONFIG_REFUSED: secret <name> missing`; mode →
  `SECRET_FILE_MODE` **(new, from the plan)**; any other rule → `SECRET_FILE_INVALID` **(new)**.
- Database password files are read again by 0c's `readPasswordFile` at each connect, with its own
  rules (`DB_PASSWORD_FILE_INVALID`; `0c-spec.md:276-280`). 0e's start check is stricter on mode
  (exactly 0400) and runs first, so 0c's check is the second line. **Depends on 0c as merged.**
- Uid ownership is not checked: under Docker Desktop the uid seen inside a container is not known
  today (plan "hardest to prove", `plan:505`; Step 7b or 1i measures it).

### 2.5.2 `SECRET_NOT_IN_ZONE` and the check order

```ts
export interface SecretReader { read(name: string): string; }   // only declared start-required names
export function readDeclaredSecrets(root: string, entry: ProcessEntry, profile: Profile): DeclaredSecrets;
export function listSecretsDir(root: string): readonly string[];
```

- `read(name)` refuses any name not declared start-required by the process.
- (rev1) Config never names a secret path (2.4.1). A config string value that names a path inside
  the secrets root (the real `/run/secrets`, or the root `runStart` was given; compared after
  `path.resolve`, and also by the literal prefix `/run/secrets/`) refuses: with
  `SECRET_BINDING_MISMATCH` when it carries the foreign binding token, otherwise with
  `SECRET_NOT_IN_ZONE` (step 7's pre-scan).
- At start, the checker lists the secrets directory. (rev1) The order of refusals is fixed, so a
  directory with several faults always reports the same one first (T-SEC-2):
  1. a file whose name carries the foreign binding token → `SECRET_BINDING_MISMATCH` naming it;
  2. a file not declared by this process → `SECRET_NOT_IN_ZONE: <file name> is not declared by
     <process>` (plan §5.7, `plan:468`). This matches production, where Compose grants a service
     only its own files (MH-25);
  3. a declared entry that is not a regular file (a `..data` symlink, a subdirectory) →
     `SECRET_FILE_INVALID`;
  4. a start-required file with the wrong mode → `SECRET_FILE_MODE`;
  5. a start-required file missing → `CONFIG_REFUSED`.
  Within one rule, names are taken in byte order.
- For desk, rule 1 does not apply (desk declares both bindings); `db-desk-paper` and `db-desk-live`
  are its declared names, and any other file is rule 2. Spawned tests prepare the directory per
  process (section 3, D-TEST).

### 2.5.3 Whole-token binding matching

```ts
export function tokensOf(text: string): readonly string[];   // lower-case, split on [^a-z0-9]+, empties dropped
export function bindingTokensIn(text: string): readonly Binding[];
export function endsInBinding(name: string, binding: Binding): boolean;   // last token equals binding
```

- `tokensOf('delivery-window') = ['delivery','window']`: no binding token, so "delivery" passes
  (`phase-00:1583-1584`).
- `tokensOf('ticket-signing-key-live') = [...,'live']`.
- `tokensOf('db-validator_review-paper') = ['db','validator','review','paper']`. Underscore is a
  separator, so `validator_review` does not hide a token.
- Rule for an order-path process: every declared secret name must end in its own binding token
  (`endsInBinding`), and no token anywhere in it may be the foreign binding. A name with no binding
  token refuses (`phase-00:1584-1585`). Error `SECRET_BINDING_MISMATCH`. The registry test (T-REG-1)
  runs this rule over `PROCESSES`.
- The same token scan runs over every config string value (start step 8). A value naming a path in
  the secrets root gives `SECRET_BINDING_MISMATCH` (above); the database name gives
  `DATABASE_BINDING_MISMATCH`; any other value gives `BINDING_MISMATCH`. The spool root is
  binding-neutral (0d adds the binding below it), so only a foreign token refuses there
  (plan note, `plan:474`).
- Python twin in `binding_token.py`. Both run `evals/config/vectors.json` `tokens` cases, which
  include `delivery`, `deliver-live`, `live`, `LIVE`, `paper_live`, `livestock`, `alive`, `db-desk-live`,
  `ticket-signing-key-live`, `paperless`, and an empty string.

### 2.5.4 Signing key paths (G28)

Only `validator-paper` and `validator-live` declare a secret of kind `signing-key`. The registry is
the only place a process declares secrets, and (rev1) config holds no secret path at all, so the
guard (T-G4) runs over `PROCESSES`. The validator's readyz reports `SIGNING_KEY_ABSENT` until
Step 1d.

### 2.5.5 Migrator secret

No registry entry and no `deploy/config` file may name `db-migrator-*`, `migrator_paper` or
`migrator_live` (OD-91). The guard T-G5 checks the registry behaviourally and the config files by
running the pure checker on them. (rev1) With no password key in config, a config file can name
the migrator file only as a string value, which the secrets-root rule of 2.5.2 refuses; T-G5 plants
such a value. This closes the part of 0c's dated deferral that 0e can prove ("no process or
configuration names the migrator credential"; `0c-spec.md:1592`). The Compose half ("mounted in no
service") stays deferred to 7b, so the `(deferral marker) 2027-01-31` marker is kept and its text is
narrowed to Compose (plan §5.7 task 13). 0c's text guard `migrator-secret-named-only-by-db-tools.test.ts`
stays (`0c-spec.md:1236`).

### 2.5.6 No value in any output

- `ConfigRefusal` carries `{ code, keyPath?, secretName?, file?, line?, reason }`. `reason` is
  built from fixed text and those fields only. No field holds a config or secret value.
- `formatRefusal` is the only function that writes a refusal. Mains write nothing else to stderr
  before the refusal.
- Driver and library errors are never printed: Zod issues (input not read), yaml and PyYAML
  messages (discarded), pg and Prisma errors (only class name and SQLSTATE).
- Tests plant a value in a secret file and in a config value and search stdout, stderr and the
  readyz body for it (T-LEAK-*). The planted values must not match `.secret-patterns` (0a2), for
  example `planted-0e-a7f3c9e1d5b2`.

### 2.6 Item 6: typed errors and the actor context

### 2.6.1 Errors (`packages/core/src/errors.ts`)

```ts
export const ERROR_CODES = [ /* closed list, sorted */ ] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
export const ERROR_CODE_INFO: { readonly [C in ErrorCode]: { readonly orderPath: boolean } };
export class GranivanError extends Error {
  readonly code: ErrorCode;
  readonly detail: string | undefined;      // fixed text plus key names, never a value
  constructor(code: ErrorCode, detail?: string);   // message: `${code}` or `${code}: ${detail}`
}
export function isErrorCode(x: string): x is ErrorCode;
export function codeOf(err: unknown): ErrorCode | null;   // GranivanError, or any error whose `code` is in the union
```

- The union holds: every code §6.3.1 lists today (`arch:828-897`); core's existing codes
  (`CANONICAL_VALUE_REFUSED`, `CANONICAL_TEXT_INVALID`, `CONTENT_ID_DOMAIN_INVALID`,
  `CONTENT_ID_DOMAIN_RESERVED`, `DECIMAL_STRING_INVALID`); 0c's database codes (`0c-spec.md:1177-1185`,
  plus `DB_CLIENT_CONFIG_INVALID`, `DB_PASSWORD_FILE_INVALID`); 0d's ledger codes on the order path
  (`0d-spec.md:1226-1251`); and 0e's codes below. **Depends on 0c/0d as merged** for their exact
  lists.
- The existing core classes keep their names and `code` fields; the constants are re-typed as
  `ErrorCode` members. 0c's and 0d's constants (`packages/db/src/errors.ts`,
  `packages/ledger/src/codes.ts`) re-export the literals from core, so there is one spelling.
  Core imports neither package (no cycle; plan §5.7, `plan:459`).
- 0d's `LEDGER_CONFIG_INVALID` is not in the union: mains never reach it, because the 0e loader
  checks ledger keys first. It stays a module code in `packages/ledger/CLAUDE.md`
  (`0d-spec.md:1253-1256`), raised only when a constructor is called directly.
- `DevModelBudgetError` is left as it is (dev tooling, not a process); recorded in the note.

0e codes:

| Code | New? | Raised by | Meaning |
|---|---|---|---|
| `LIVE_NOT_ENABLED` | prompt | every live process at start | `LIVE_BINDING_ENABLED` is false (removed by Step 7d, OD-90) |
| `BINDING_MISMATCH` | prompt | every process at start | Process name, kind, profile, `binding` key or a value disagree on the binding |
| `DATABASE_BINDING_MISMATCH` | prompt | every process at start and in readyz | Database name not `granivan_<binding>`, or the `database_binding` row names another binding |
| `CONFIG_REFUSED` | prompt | every process at start | Missing, empty, unknown or invalid key; a connection string; a repeated secret value; a bad argv; a `PG*` variable set; `dev` without `--dev` |
| `SECRET_NOT_IN_ZONE` | prompt | every process at start | An undeclared secret name, path or file |
| `SECRET_BINDING_MISMATCH` | prompt | every order-path process at start | A secret name or path without its own binding as last token, or with the foreign token |
| `SIGNING_KEY_ABSENT` | prompt | validator readyz | (rev1) The ticket signing key file is absent (until Step 1d); a present but unusable file reports `SECRET_FILE_INVALID` or `SECRET_FILE_MODE` (2.1.1) |
| `LEDGER_UNWRITABLE` | prompt | worker and executor readyz | The process's own `ledger_status` row on `system` reads UNKNOWN or UNWRITABLE, or its sealer child exited |
| `DATABASE_UNREACHABLE` | **new** (plan) | every process at start and in readyz | The database did not answer within `connect_timeout_ms` |
| `READY_CHECK_TIMEOUT` | **new** (plan) | readyz | A readiness check did not finish within `probe.check_timeout_ms` |
| `SECRET_FILE_MODE` | **new** (plan) | every process at start and in readyz | A secret file's mode is not exactly 0400 |
| `SECRET_FILE_INVALID` | **new** | every process at start and in readyz | A secret file is not a regular file, is empty, too long, or holds a control character |

Every code with `orderPath: true` gets a §6.3.1 row in the same PR (plan §5.7, `plan:459`), "Raised
by" as in the table above. (rev1) All 12 rows above are order-path (desk shares them, but the rows are
needed for the order-path processes).

### 2.6.2 Generated Python enum

`packages/core/schemas/error-code.ts`:

```ts
export const ErrorCodeSchema = z.enum(ERROR_CODES).meta({ title: 'ErrorCode' });
```

Registered in `SCHEMAS` (`packages/core/schemas/index.ts`) as stem `error-code`. The pipeline
(`packages/core/scripts/schema-pipeline.ts`: `z.toJSONSchema` draft 2020-12, then datamodel-codegen with
`--enum-field-as-literal all --use-title-as-name`) emits
`packages/core/schemas/generated/error-code.schema.json` (`{"type":"string","enum":[...]}`, zod
4.6.7 probe today, high) and `py/core/src/granivan_core/generated/error_code.py`. An earlier probe
today (`prep2/scripts-0e/dmcg/`) shows datamodel-codegen renders a `RootModel[Literal[...]]`
named `ErrorCode` (medium: that probe is from today's prep, not re-run in this pass).
(rev1) `errors.py` does not derive a `Literal` from the generated `RootModel` at run time: pyright
cannot check a type built that way. It holds one hand-written `ErrorCodeLiteral = Literal[...]`,
and `GranivanError(ValueError)` takes `code: ErrorCodeLiteral`. P-ERR-1 compares that list with the
generated enum, both ways, so the hand-written list cannot drift. The existing guards `generated-schemas-match-sources.test.ts` and
`generated-schemas-are-swift-mappable.test.ts` then cover the enum without change.

### 2.6.3 No bare errors in services

Lint rule `local/no-bare-error` (**depends on 0a2 as merged**): in `services/**` and
`apps/**/src/**`, refuse `throw <string literal or template>`, `throw new Error(...)`,
`throw new TypeError(...)` and other built-in error constructors, and `Promise.reject(<non-GranivanError>)`
where the argument is a literal or a built-in error construction. `throw new GranivanError(...)`
and re-throwing a caught binding (`throw err`) pass. (rev1) An identifier whose `const` or
`let` declaration in the same function is initialised with a built-in error construction
(`const e = new Error('x'); throw e`) is refused like the construction itself; a `catch`
parameter is not, because the rule cannot know what was thrown. It is an AST rule (G35), with a `RuleTester`
test holding each refused and accepted form. Packages are out of the rule's scope in 0e: core's
existing classes already carry codes; widening to `packages/**` is Step 0f's decision (technical
default T9).

### 2.6.4 Actor context (`packages/core/src/actor-context.ts`)

```ts
export type ActorType = 'OPERATOR' | 'DEVICE' | 'JOB' | 'SERVICE' | 'SYSTEM';
export type ActorContext =
  | { readonly actorType: 'OPERATOR' | 'DEVICE'; readonly actorId: string;  readonly zone: Zone; readonly binding: Binding | null; readonly accountId: string | null }
  | { readonly actorType: 'SERVICE';             readonly actorId: string;  readonly zone: Zone; readonly binding: Binding | null; readonly accountId: string | null }
  | { readonly actorType: 'JOB' | 'SYSTEM';      readonly actorId: null;    readonly zone: Zone; readonly binding: Binding | null; readonly accountId: string | null };
export function makeActorContext(input: ActorContextInput): ActorContext;   // GranivanError CONFIG_REFUSED on a bad input
export function serviceContext(entry: ProcessEntry): ActorContext;           // actorType SERVICE, actorId = process name
```

- Built once per entry point and passed explicitly (`phase-00:1594-1599`). No AsyncLocalStorage
  and no module-level context (inflect's `RequestContext` is threaded explicitly too,
  `src/app-layer/types.ts`; `getTenantCtx` builds it once, `src/app-layer/context.ts:113`).
- A JOB or SYSTEM context has `actorId: null`, enforced by the type and by `makeActorContext`
  (which refuses a non-null id for them). inflect's system context sets `userId` to the made-up
  principal `'system'` (`src/app-layer/context-system.ts:96,155`); that is the pattern 0e leaves.
- Absence only narrows: `binding: null` means "no binding", and `bindingAllows(ctx, b)` returns
  false for every `b`; `accountId: null` means "no account", and `accountAllows(ctx, id)` is false
  for every `id`. No helper treats null as "any" (inflect: "ABSENCE IS NOT PERMISSION",
  `src/app-layer/types.ts:73,195`).
- `binding` for desk's service context is `null` (desk spans both bindings; each read carries its
  own label instead, 2.3).
- 0e builds one context per process (`serviceContext`), used only to label the start log line. Job
  and operator contexts are built by 0f and later steps.
- Zone is the registry zone. `accountId` is null in 0e for every process.

### 2.7 Item 3 and item 7: the brake and the ledger check

### 2.7.1 `LIVE_BINDING_ENABLED` (`packages/core/src/live-binding.ts`)

```ts
// Removed by Step 7d (OD-90). Nothing sets it to true before then.
export const LIVE_BINDING_ENABLED: boolean = false;
```

A leaf module: it imports nothing. It is typed `boolean`, not the literal `false`, so code that
branches on it is not dead code to the compiler and 7d's removal is a visible diff. Mains read it
in start step 3. Desk reads it in `openDeskConnections`.

### 2.7.2 Assignment guard (T-G1)

`tests/guards/live-binding-enabled-single-definition.test.ts` uses the TypeScript compiler API
(`ts.createSourceFile`) over every `.ts`, `.mts`, `.cts`, `.js`, `.mjs` and `.cjs` file `repoFiles()`
lists, and fails when any file other than `packages/core/src/live-binding.ts`:

- declares a binding named `LIVE_BINDING_ENABLED` (variable, parameter, property, enum member);
- assigns to it (`=`, compound assignment, `++`/`--`, destructuring target);
- re-exports it under another name, or imports it under an alias (`as`), which would hide later
  assignments to the alias;
- calls `Object.defineProperty` or `Reflect.set` with it, or writes `globalThis.LIVE_BINDING_ENABLED`.

And it fails when `live-binding.ts` itself has more than one statement or the initialiser is not
the literal `false`. Python has no copy (Python live services have no brake yet, plan note).

### 2.7.3 Ledger readiness (`packages/runtime/src/ledger-ready.ts`)

```ts
export function ledgerReadyCheck(reader: LedgerWritableReader, sealer: SealerChildHandle): ReadyCheck;
```

- `run()`: if the sealer child has exited, `{status:'error', code:'LEDGER_UNWRITABLE', detail:'SEALER_EXITED'}`.
  Otherwise `reader.read('system')`; `WRITABLE` is ok; `UNKNOWN` or `UNWRITABLE` is
  `LEDGER_UNWRITABLE` with the reader's reason as `detail` (`OK`, `LATEST_ATTEMPT_FAILED`,
  `SEALER_STALE`, `UNSEALED_TOO_OLD`, `NO_ROW`, `LIMIT_INVALID`, `READ_FAILED`; `0d-spec.md`).
- The reader is built with `processName` equal to the registry name (`worker-paper`), so it reads
  the caller's own row (OD-86). The SQL function `ledger_writable(chain, process, ...)` reads the
  row keyed `(chain_id, process_name)` (`0d-spec.md:823-833,901-907`). Another process's fresh row
  is a different key and cannot make it pass. **Depends on 0d as merged.**
- The four ledger options are required keys (`ledger.spool_root`, `ledger.lock_timeout_ms`,
  `ledger.sealer_seen_limit_ms`, `ledger.oldest_unsealed_limit_ms`), plus `ledger.pass_interval_ms`
  that 0d's sealer requires (`0d-spec.md:1266`).
- `oldest_unsealed_at` and staleness are judged in database time (OD-86, arch §17), inside the SQL
  function. 0e passes limits only.

### 2.7.4 Grants

(rev1) `ledger_status` is read through 0d's `ledger_writable`, which is SECURITY INVOKER: it relies
on 0d's SELECT grant on `ledger_status` and its EXECUTE grant on the function, both to worker,
validator, executor, registrar and updater (`0d-spec.md` grants table, `:296-310`, and
`:1088-1117`). The first draft called it SECURITY DEFINER; it is not. `database_binding` SELECT is
not granted by 0c; 0e grants it to its five group roles in its own forward migration (2.2.3). 0e
adds no other grant unless one of 0d's is missing when merged; then a SELECT- or EXECUTE-only
forward migration (plan §5.7, `plan:465`; risk "grants widened", `plan:500`). **Depends on 0c/0d
as merged.**

### 2.7.5 The sealer child

Worker and executor start the 0d sealer as a child process (OD-86 allows it; `0d-spec.md:780-815`):
`startSealerChild({ ...sealerOptionsFromConfig, dbClient: dbClientOptionsFromConfig }, events)`.

- `execArgv` is `[]` in mains. Tests pass the network-guard `--import`.
- Policy on a child exit (0d leaves it to 0e/0f, `0d-spec.md:813`): 0e does not restart it. The
  `ledger` check reports `LEDGER_UNWRITABLE` with `detail: SEALER_EXITED` at once, and the exit code
  and `haltCode` are written to stderr. The process stays up so readyz can say why. 0f, which owns
  supervision and shutdown, may add a restart (technical default T8).
- On SIGTERM, `handle.stop()` runs before the database clients close.

---

## 3. Tests

Conventions: Jest files `*.test.ts`; pytest `test_*.py` under `py/` or `tests/py/`
(`scripts/ci/lib/population.ts`). (rev1) Every refusal is proved in-process: through the pure
checker, or through `runStart` with an injected temporary secrets root (Q15). Spawned tests
(`*.process.test.ts`) run the real mains and cover only Q15's three cases: `LIVE_NOT_ENABLED`, a
`/readyz` answer, and SIGTERM (`plan:89`). They use the real `/run/secrets`, because a main has no
root flag (T-ARGV-2), and the real `granivan_paper` that CI bootstraps with 0c's bootstrap
(section 6).

**D-TEST (spawned test harness)**, `tests/helpers/process-harness.ts`. (rev1) It never removes or
overwrites a file it did not write:

- `withRunSecrets(processName, fn)`:
  1. Takes the harness lock: a file `os.tmpdir()/granivan-run-secrets.lock` created with flag `wx`,
     holding the test process's pid and start time. A lock whose pid is not alive is stale and is
     replaced; a live one is waited for, with a bound, and the wait failing names the holder.
  2. Reads its manifest (`os.tmpdir()/granivan-run-secrets.manifest`, the names it wrote last time
     and their SHA-256). `/run/secrets` must hold nothing but those names with those digests;
     anything else fails the test with one message naming the file and asking the operator to
     empty the directory. The harness never deletes it, so a real mounted secret is never touched.
  3. Removes its own previous files, copies exactly the process's declared start-required files
     from 0c's harness role-secrets directory (mode 0400), writes the manifest, runs `fn`, then
     removes its files and the manifest and releases the lock in `finally`.
  Role passwords are cluster-wide, so the harness's files work for `granivan_paper`. **Depends on
  0c as merged** for the harness directory (`0c-spec.md:875-876`).
- `spawnMain(kind, processName, configPath)`: `child_process.spawn(process.execPath, ['--import',
  networkGuardSetup, mainPath, '--process', name, '--config', configPath])` with an environment of
  `PATH` only, so no `PG*` variable reaches the child (start step 1b would refuse it).
- (rev1) The probe port is 0 in every spawned config. The harness reads the bound port from the
  child's `started … probe <host>:<port>` line, so there is no free-port race.
- `waitReady(port, timeoutMs)` polls `GET /readyz` with a bound; no sleeps.
- When `/run/secrets` is absent or not writable by the test user, the harness fails with one
  message naming the CI preparation step. It never skips (G51).

### 3.1 Unit and loader tests (TypeScript)

Loader tests call the pure checker (`checkProcessConfig`) or `runStart` with a temporary root.

| ID | File | Asserts | Planted failure (G36) |
|---|---|---|---|
| T-ERR-1 | `packages/core/src/errors.test.ts` | `ERROR_CODES` is sorted and unique; every member of `ERROR_CODE_INFO` is in the list; `codeOf` returns the code of a `GranivanError` and of each existing core error class, and null for a bare `Error`. | — |
| T-ERR-2 | `tests/guards/every-raised-code-is-in-the-union.test.ts` | (rev1) The union is built from every merged step's codes, 0b2's included. The guard takes the code lists each package exports (0b2's core codes, 0c's `packages/db` codes, 0d's ledger codes; **depends on them as merged** for the export names) and asserts each is a subset of `ERROR_CODES`. As a backstop it walks, with the TypeScript compiler API, every `.ts` file `repoFiles()` lists under `packages/*/src`, `services/*/src` and `apps/*/src`, and collects each upper-snake string literal passed as `code` to an error construction; each must be in the union. | A fixture source that constructs `new GranivanError('NOT_A_REAL_CODE', …)` is reported; an exported list with an extra code is reported. |
| T-ERR-3 | `scripts/roadmap/check-refusal-codes.ts` (run in the `roadmap` job) and its test | Every code in §6.3.1's table is in `ERROR_CODES`; every code with `orderPath: true` has a §6.3.1 row. | Test fixture: an arch copy missing the `LIVE_NOT_ENABLED` row fails; a union missing `TICKET_INVALID` fails. |
| T-REG-1 | `packages/core/src/process-registry.test.ts` | Nine entries; for each order-path entry the binding equals the last token of its name, the role is `<base>_<binding>`, and every secret's `binding` equals the entry's. | — |
| T-TOK-1 | `packages/core/src/binding-token.test.ts` | Runs `evals/config/vectors.json` `tokens` cases: `delivery` has no token; `signing-key-live` has `live`; `db-validator_review-paper` ends in `paper`; `livestock` and `alive` have none. Property test (fast-check 4.11.0): for any name built from non-binding words plus `-paper`, `endsInBinding(name,'paper')` holds and `bindingTokensIn` is `['paper']`. | — |
| T-YAML-1 | `packages/runtime/src/config/strict-yaml.test.ts` | Every `evals/config/vectors.json` `yaml` case: accepted ones give the expected value; refused ones give `CONFIG_REFUSED`, and the expected line where the vector pins one (2.4.2). Cases: duplicate key, anchor, alias, tag, flow map, sequence, `%YAML 1.1`, `%YAML 1.2`, two documents, `yes`, `017`, `0x1F`, `1e3`, single-quoted, backslash escape, NUL escape, a key not at its line's first column. | — |
| T-YAML-2 | same | A refused line holding a planted value: the error text does not contain it (yaml's own message did, probe today). | — |
| T-CFG-1 | `packages/runtime/src/config/check.test.ts` | (rev1) The key population comes from each profile schema (`z.toJSONSchema` properties, recursively), not from a list in the test. For each process kind and profile: each required key removed in turn → `CONFIG_REFUSED` naming the key path; each set to `""` → the same message as missing; an extra key at each level → `CONFIG_REFUSED` naming it. | — |
| T-CFG-2 | same | (rev1) The nine refusing values of 2.4.4 (`postgres://u:planted@h/granivan_paper`, `POSTGRES://u:planted@h/granivan_paper`, `postgresql://h/db?password=planted`, `u:planted@h`, `//u:planted@h/db`, `host=h password=planted`, `postgres:///db?host=/tmp&PASSWORD=planted`, and the two more the probe ran), each placed in a known key and in an unknown key: `CONFIG_REFUSED` naming the key as a connection string (not "unknown key"); the output does not contain `planted`. The nine accepted values (host names, file paths, `granivan_paper`, `0.0.0.0`) are not refused by this rule. | — |
| T-CFG-3 | same | Two secrets with the same value → `CONFIG_REFUSED` naming both names; a config value equal to a secret value → refused naming the key and the secret. Output searched for the value. | — |
| T-CFG-4 | `tests/guards/dev-only-key-refused-outside-dev.test.ts` | For every process kind and every key declared in its dev schema and not in paper: loading a paper and a live fixture holding that key refuses `CONFIG_REFUSED` naming it. At least one such key exists (`dev_fake_broker`), so the population is not empty (zero is never a pass). | Plant: a test-only schema set where `paper` is accidentally `dev.extend(...)`; the guard function returns a failure for it. |
| T-CFG-5 | `tests/config/deploy-config-files.test.ts` | Each of the nine `deploy/config/*.yaml` passes the checker with a prepared temporary secrets root (the loader does not read the brake); each names its profile and binding. (rev1) No committed file has profile `dev` or `probe.port: 0`. | — |
| T-CFG-6 | `tests/guards/config-schemas-have-no-defaults.test.ts` | (rev1) Two checks. Behavioural: walks `z.toJSONSchema` of every profile schema of every kind: no `default`, every property in `required`, `additionalProperties: false` on every object. Source: with the compiler API over `packages/runtime/src/config/schemas/**`, no call to `.default`, `.prefault`, `.catch`, `.optional`, `.nullish` or `z.preprocess` (2.4.3 says why the JSON Schema walk alone misses `prefault`, `preprocess` and `catch`). | Plant: a schema with one `.default(1)`, one `.optional()`, one `.prefault(1)` and one `z.preprocess(...)`; both checks report each that they can see. |
| T-CFG-7 | `packages/runtime/src/start.test.ts` | (rev1) A paper process with `profile: "dev"` and no `--dev` refuses `CONFIG_REFUSED` naming `profile`; `--dev` with a paper profile refuses naming `--dev`; a live process with `--dev` refuses `LIVE_NOT_ENABLED` first (the brake runs before the profile). | — |
| T-BIND-1 | `packages/runtime/src/config/check.test.ts` | `BINDING_MISMATCH`: `binding: "live"` in `worker-paper.yaml`; `profile: "live"` in a paper process; `profile: "paper"` in a live process (in-process, with the brake argument of the test seam); a value `"/x/live"` in a paper process. | — |
| T-DBB-1 | same | `DATABASE_BINDING_MISMATCH` from config: `database.name: "granivan_live"` in a paper process; `"granivan_paper2"`; `"granivan_test_t_0123456789ab_paper"` (a harness name is refused by mains). No socket opened (the network guard would throw). | — |
| T-SEC-1 | `packages/runtime/src/config/secrets.test.ts` | `SECRET_NOT_IN_ZONE`: `read('db-executor-paper')` from a worker reader; (rev1) a config value naming a path in the secrets root (`/run/secrets/db-executor-paper`, and the injected root's own path); an undeclared file present in the directory. | — |
| T-SEC-2 | same | `SECRET_BINDING_MISMATCH`: a paper process's directory holding `ticket-signing-key-live`; a config value `/run/secrets/db-worker-live` in `worker-paper`; a registry-shaped test entry declaring `db-worker` (no token) or `delivery-key` (no token). `delivery-window-paper` passes. (rev1) Order: a directory holding both an undeclared `x-paper` file and a foreign `y-live` file reports `SECRET_BINDING_MISMATCH` for `y-live` (rule 1 before rule 2, 2.5.2); one holding `b-paper` and `a-paper`, both undeclared, reports `a-paper` (byte order). | — |
| T-SEC-3 | same | `SECRET_FILE_MODE` for 0440, 0600, 0444; `SECRET_FILE_INVALID` for a symlink, an empty file, a 4097-byte file, a file with a trailing newline, a directory entry. | — |
| T-SEC-4 | same | (rev1) The four policies of 2.5.1: a missing signing key does not refuse start; a present executor public key with mode 0440 refuses `SECRET_FILE_MODE`, and an absent one does not refuse; `db-desk-live` with mode 0000 does not refuse a desk start (it is not opened or stat-ed while the brake holds; an `fs` spy sees no call on it). | — |
| T-ACT-1 | `packages/core/src/actor-context.test.ts` | JOB and SYSTEM with a non-null id refuse; OPERATOR without an id refuses; `bindingAllows(ctx with binding null, b)` is false for both bindings; `accountAllows(null)` is false. | — |
| T-DESK-1 | `apps/desk/src/connections.test.ts` | (rev1) For each desk profile (dev, paper, live), each holding both `connections` sections: with brake false, `openDeskConnections` returns live `state: 'closed'`, and spies show `createDbClient` and the secret reader were never called for live; the paper connection is open. With brake true (the test argument), both open. A desk file missing `connections.live` refuses `CONFIG_REFUSED` naming it. Every `readFrom` result carries the binding. | — |
| T-ARGV-1 | `packages/runtime/src/start.test.ts` | Unknown flag, repeated flag, positional argument, missing `--config`, a value after `--dev` → `CONFIG_REFUSED`; an executor main given `--process worker-paper` → `BINDING_MISMATCH`. | — |
| T-ARGV-2 | same | `--secrets-root /tmp/x` refuses `CONFIG_REFUSED` (there is no way to change the root from a main). | — |
| T-ENV-1 | same | (rev1) `runStart` with `env` holding `PGPASSWORD` (or `PGHOST`, or `NODE_PG_FORCE_NATIVE`) refuses `CONFIG_REFUSED` naming the variable and never its value; an unrelated variable is ignored. | — |
| T-ORDER-1 | same | With an unreachable database host and a missing key, the refusal is `CONFIG_REFUSED` (config before connect). With a live process name and no config file at all, the refusal is `LIVE_NOT_ENABLED` (brake before any read). | — |
| T-EXIT-1 | same | (rev1) One `runStart` case per row of the exit table (2.1), each asserting both the code and the status: 64 (`LIVE_NOT_ENABLED`), 65 (one case for each of the six configuration codes), 66 (`DATABASE_BINDING_MISMATCH`, from a config database name), 69 (`DATABASE_UNREACHABLE`, a closed loopback port), 70 (`LEDGER_SPOOL_DIR_UNSAFE`, a symlinked `<root>/paper` at start step 11). 0 is T-RUN-1's SIGTERM. A unit test also asserts `statusOf` is total over `ERROR_CODES`. | — |
| T-LEAK-1 | `packages/runtime/src/no-secret-in-output.test.ts` | (rev1, in-process; it was a spawned test) Plant `planted-0e-a7f3c9e1d5b2` as the content of a duplicated secret and as a config value; run the refusal paths through `runStart` (repeated value, connection string, bad YAML on the planted line, wrong mode, a `PG*` variable holding it); for each, search the captured stdout and stderr: the planted value never appears. | — |
| T-READY-1 | `packages/runtime/src/readiness.test.ts` | Two failing fake checks → 503 and `failed` lists both codes in check order; one hanging check → `READY_CHECK_TIMEOUT`; a throwing check → its code, and the thrown message does not appear in the body. All ok → 200. (rev1) Two concurrent `/readyz` requests during one slow run get the same report, and the check ran once (single-flight). | — |
| T-READY-2 | `packages/runtime/src/probe-server.test.ts` | Only `GET /livez` and `GET /readyz` answer; `POST /readyz`, `/`, `/livez/x` → 404; the livez body has no timestamp field. | — |

### 3.2 Database-backed tests (TypeScript, 0c harness databases)

**Depend on 0c/0d as merged** (`dbClientAs`, harness test databases, `t.scratchDatabase`,
`withSuperuserForTamperTest`).

| ID | File | Asserts |
|---|---|---|
| T-DB-1 | `packages/runtime/src/database-binding.test.ts` | `checkDatabaseBinding` against a paper harness database (name check off; the harness name is not a production name): the PAPER row passes for binding paper and fails `DATABASE_BINDING_MISMATCH` for binding live. |
| T-DB-2 | `tests/tamper/database-binding-row.test.ts` | (rev1) On a scratch database (0c's `t.scratchDatabase`, built from the paper template and dropped after the test), the tamper helper rewrites `database_binding` to LIVE (the table is append-only, so the helper disables the trigger as superuser, as 0c's tamper tests do). A `worker_paper` client then gets `DATABASE_BINDING_MISMATCH` from both the start check and the readiness check. This is "whatever the database name" (`phase-00:1657`). The shared per-worker database is never touched. |
| T-DB-3 | `packages/runtime/src/database-binding.test.ts` | A client to a port where nothing listens → `DATABASE_UNREACHABLE` within `connect_timeout_ms` plus 1 s. |
| T-DB-4 | `packages/runtime/src/database-binding.test.ts` | (rev1) With 0d's and 0e's grant migrations: `desk`, `worker`, `validator`, `validator_review`, `executor`, `registrar` and `updater` may SELECT `database_binding`; the other six bases may not (`42501`). 0c's refusal test is updated to match (2.2.3). |
| T-LED-1 | `tests/tamper/ledger-ready-own-row.test.ts` | Rows on chain `system`: `executor-paper` (own) and `worker-paper` (other), both written through `ledger_status_write` by their own roles. Tamper the own row's `sealer_seen_at` back past the limit; keep the other fresh. `ledgerReadyCheck` for `executor-paper` → `LEDGER_UNWRITABLE` (`SEALER_STALE`). Then refresh the own row: ok. Proves OD-86's "another process's fresh row does not make it pass". |
| T-LED-2 | `packages/runtime/src/ledger-ready.test.ts` | No own row → `LEDGER_UNWRITABLE` (`NO_ROW`, verdict UNKNOWN); a row owned by another role → `LEDGER_UNWRITABLE` (`NOT_OWNER`, 0d's revised verdict); a closed client → `LEDGER_UNWRITABLE` (`READ_FAILED`); a fake sealer handle whose `exited` resolved → `LEDGER_UNWRITABLE` (`SEALER_EXITED`). |
| T-LED-3 | `packages/runtime/src/ledger-sealer-start.test.ts` | (rev1) Under 0d's real refusal: `runStart` for `worker-paper` opens the spool, then forks the real child sealer; the child is still alive after three pass intervals and has written its own row (`ledger_writable` → `WRITABLE`). Forking with the spool not opened first (the step order reversed in a test-only start) makes the child exit with `LEDGER_SPOOL_NOT_OWNED`, so the order is load-bearing. |

### 3.3 Spawned process tests (Q15's three cases only)

Run under `withRunSecrets`, against the real `granivan_paper` that CI bootstraps (section 6).

| ID | File | Asserts |
|---|---|---|
| T-LIVE-1 | `services/executor/tests/live-not-enabled.process.test.ts`, `services/validator/tests/live-not-enabled.process.test.ts`, `services/validator-review/tests/live-not-enabled.process.test.ts`, `apps/worker/tests/live-not-enabled.process.test.ts` | Each live main (`executor-live`, `validator-live`, `validator-review-live`, `worker-live`) exits 64 with `refused LIVE_NOT_ENABLED` on stderr, with `--config` naming a file that does not exist. No `/run/secrets` and no database needed. Also run with the committed `deploy/config/<name>-live.yaml`. |
| T-RUN-1 | `apps/worker/tests/start.process.test.ts` | `worker-paper` starts, `/livez` 200, `/readyz` 200 with checks `database`, `database_binding`, `ledger` ok once its sealer has written its row; SIGTERM → exit 0 within the deadline, the sealer child gone, and the spool owner lock released. |
| T-RUN-2 | `services/executor/tests/start.process.test.ts` | (rev1) `executor-paper` starts; `/readyz` 200 with `database`, `database_binding` and `ledger` ok (no key check in 0e, 2.1.1); SIGTERM → exit 0. |
| T-RUN-3 | `services/validator/tests/start.process.test.ts` | `validator-paper`: `/readyz` 503 with exactly `["SIGNING_KEY_ABSENT"]`; SIGTERM → 0. |
| T-RUN-4 | `services/validator-review/tests/start.process.test.ts` | `validator-review-paper`: `/readyz` 200; SIGTERM → 0. |
| T-RUN-5 | `apps/desk/tests/start.process.test.ts` | (rev1) `desk` with a live profile, with `db-desk-live` present (the harness writes it with mode 0400): `/readyz` 200 and the body's `desk_live_connection` check reads `"live":"closed"`. While it runs, `pg_stat_activity` (read through the superuser test helper) has no session for `desk_live` and one or more for `desk_paper`. SIGTERM → 0. |
| T-RUN-6 | `apps/worker/tests/ledger-unwritable.process.test.ts` | (rev1) `worker-paper` with its sealer killed after start (SIGKILL to the main's only child process, found through `/proc/<pid>/task/<pid>/children`; CI is Linux): `/readyz` 503 with `failed: ["LEDGER_UNWRITABLE"]` and `detail: SEALER_EXITED`. This is the prompt's "readyz returns 503 with LEDGER_UNWRITABLE when ledger_status is unreadable" at process level. A symlinked spool directory refuses at start step 11 instead (0d refuses `<root>/<binding>` and `<root>/<binding>/<processName>` as symlinks, not the root itself, `0d-spec.md:553-555`); that refusal is T-EXIT-1's status-70 case, in-process. T-LED-2 covers `NO_ROW`, `NOT_OWNER` and `READ_FAILED`. |

### 3.4 Guards (each with a planted failure, G36)

| ID | File | Invariant | Planted failure |
|---|---|---|---|
| T-G1 | `tests/guards/live-binding-enabled-single-definition.test.ts` | Only `packages/core/src/live-binding.ts` declares, assigns or aliases `LIVE_BINDING_ENABLED`; its initialiser is `false`. | The detector function run over in-memory sources: `LIVE_BINDING_ENABLED = true` in another file; `const { LIVE_BINDING_ENABLED: x } = core`; `import { LIVE_BINDING_ENABLED as on }`; `export const LIVE_BINDING_ENABLED = false` in a second file; `live-binding.ts` with `= !false`. Each is reported. |
| T-G2 | `tests/guards/every-live-process-refuses.test.ts` | For every registry entry with binding `live`, `runStart` refuses `LIVE_NOT_ENABLED` before reading any file (an `fs` spy sees no call). The population comes from the registry, so a new live entry is covered. | A test-only start function that reads the config before the brake check: the guard's assertion fails for it. |
| T-G3 | `tests/guards/every-main-runs-the-start-sequence.test.ts` | (rev1) Each order-path main (found from `repoFiles()`: every `apps/*/src/main.ts` and `services/*/src/main.ts` but desk's), spawned with its live name and `--config /nonexistent`, exits 64 with `refused LIVE_NOT_ENABLED` on stderr within 10 s and prints no `started` line. Desk has no live name; T-RUN-5 proves its main runs the sequence (no `started desk` line before its checks pass). Behavioural replacement for inflect's text ratchet (`tests/guardrails/encryption-key-enforcement.test.ts:44-96`). | A temporary main in a temp workspace copy that starts an HTTP server without calling `startProcess`: within the 10 s bound it neither exits 64 nor prints the refusal line, so the guard reports it. |
| T-G4 | `tests/guards/signing-key-declared-only-by-signers.test.ts` | Over `PROCESSES`: only `validator-paper` and `validator-live` declare a `signing-key` secret; desk declares no key and no broker credential; every order-path secret name ends in its binding. | A registry copy with `executor-paper` declaring `ticket-signing-key-paper`, and one with desk declaring a key: each reported. |
| T-G5 | `tests/guards/no-process-declares-a-migrator-secret.test.ts` | No registry secret and no value in any `deploy/config/*.yaml` (loaded through the strict parser) names `db-migrator-*`, `migrator_paper` or `migrator_live`. Ticks 0c's deferred item. | A registry copy declaring `db-migrator-paper`; a config document with a value `"/run/secrets/db-migrator-live"`: each reported. |
| T-G6 | `eslint-rules/no-bare-error.js` + `eslint-rules/__tests__/no-bare-error.test.js` | No thrown string or built-in error in `services/**` and `apps/**/src/**`. | `RuleTester` invalid cases: `throw 'x'`, `` throw `x` ``, `throw new Error('x')`, `throw new TypeError('x')`, `Promise.reject(new Error('x'))`, (rev1) `const e = new Error('x'); throw e`. A config test (inflect's pattern) lints a planted file under `services/` with the real config and expects the error. |
| T-G7 | `tests/guards/config-schemas-have-no-defaults.test.ts` | (= T-CFG-6) | as T-CFG-6 |
| T-G8 | `tests/guards/dev-only-key-refused-outside-dev.test.ts` | (= T-CFG-4) | as T-CFG-4 |
| T-G9 | `eslint` `no-restricted-syntax` selector in `eslint.config.mjs` | No `reportInput` property in `packages/runtime/src/config/**`; no `process.env` read in `apps/**/src/**`, `services/**/src/**` or `packages/runtime/src/**` outside `start.ts`'s one read for step 1b. | A lint test with a planted file for each. |

### 3.5 Python tests

| ID | File | Asserts |
|---|---|---|
| P-YAML-1 | `py/core/tests/test_strict_yaml.py` | Every `evals/config/vectors.json` `yaml` case gives the same result as TS, and the same line where the vector pins one; run through `SafeLoader` and, when libyaml is present, `CSafeLoader` too (2.4.2). A refused line with a planted value: the error text does not contain it. |
| P-TOK-1 | `py/core/tests/test_binding_token.py` | Every `tokens` vector; a hypothesis property mirroring T-TOK-1. |
| P-SET-1 | `py/core/tests/test_settings.py` | `load_settings` refuses with `CONFIG_REFUSED` and the key named: a missing key; an empty string; an unknown key; a repeated secret value (two files, same content). The prompt's four cases (`phase-00:1631-1633`). |
| P-SET-2 | same | An environment variable named like a field (set with `monkeypatch.setenv`) is ignored: a missing key still refuses. A `.env` file in the working directory is ignored. |
| P-SET-3 | same | No `GranivanError` string and no `repr` contains a planted value; `errors()` entries carry no `input`. |
| P-SET-4 | same | `SECRET_NOT_IN_ZONE`, `SECRET_BINDING_MISMATCH` (`delivery` passes, `x-live` in a paper helper call refuses), `SECRET_FILE_MODE`, `BINDING_MISMATCH`, `DATABASE_BINDING_MISMATCH` from the shared loader vectors. |
| P-ERR-1 | `py/core/tests/test_errors.py` | (rev1) The hand-written `ErrorCodeLiteral` members equal the JSON Schema enum in `packages/core/schemas/generated/error-code.schema.json`, both ways (`typing.get_args`). |

### 3.6 Shared vectors

`evals/config/vectors.json` has three arrays: `yaml` (subset cases), `tokens` (matcher cases) and
`loader` (a config document, a secrets directory listing with modes and contents, a process name,
and the expected code and key path). Both languages run all three. (rev1) A `yaml` vector always
names the expected code, and names the line only where both languages were checked to agree
(2.4.2). Values in the vectors are planted strings that do not match `.secret-patterns`.

---

## 4. Hardening map

| # | Hardening item (`phase-00:1645-1658`) | Proved by |
|---|---|---|
| H1 | A paper process given any live secret, key path or database name refuses | T-SEC-2 (live secret name and path), T-DBB-1 (database name), T-BIND-1 (other values); the class is "any value carrying the `live` token" (plan: "any live value is unbounded; only classes are covered", `plan:503`). Recorded as a class in the note. |
| H2 | Every live process refuses with `LIVE_NOT_ENABLED`; only one file defines the constant | T-LIVE-1 (each live main), T-G2 (registry population), T-G1 (single definition) |
| H3 | Missing key, empty string, unknown key each refuse with the key named | T-CFG-1; P-SET-1 |
| H4 | Two keys with the same secret value refuse | T-CFG-3; P-SET-1 |
| H5 | A URL with a password refuses `CONFIG_REFUSED`; the password is read only from its file | T-CFG-2 (refusal); (rev1) the schema has no password key and the path is derived from the registry (T-CFG-1's population, T-SEC-1); 0c's `readPasswordFile` |
| H6 | readyz reads its own row; another process's fresh row does not make it pass | T-LED-1 |
| H7 | Reading an undeclared secret is refused | T-SEC-1, T-SEC-4 |
| H8 | No refusal message or log line contains a secret value | T-LEAK-1, T-YAML-2, T-CFG-2, T-CFG-3, T-ENV-1, P-SET-3. Planted values only (plan "hardest to prove", `plan:504`). |
| H9 | readyz lists every failing check by code and returns 503 | T-READY-1, T-RUN-3, T-RUN-6 |
| H10 | Name/binding disagreement gives `BINDING_MISMATCH` | T-BIND-1; start-step-2 case in T-ARGV-1 (executor main given `worker-paper`); T-EXIT-1 |
| H11 | Whole-token match: "delivery" passes, `signing-key-live` refuses in a paper process | T-TOK-1, T-SEC-2, P-TOK-1 |
| H12 | Only the two validator signers can declare a signing key path | T-G4 |
| H13 | A paper process on a database whose row reads LIVE refuses `DATABASE_BINDING_MISMATCH`, whatever the name | T-DB-2 (tamper, on a scratch database), T-DB-1 |
| H14 | A dev-only key refuses in paper and live profiles | T-CFG-4 / T-G8 |
| — | 0c's deferred item "the migrator credential is mounted in no service" | T-G5 for process schemas and `deploy/config`; marker removed. Compose is still 7b/7c's (the marker's own text). |

Not proved in 0e, and not hardening items of 0e (recorded in the implementation note, handed on in
8.4, never as a dated deferral marker: (rev1) the first draft invented a date, which would have
turned CI red on that day for a reason no step owns):

- Real 0400 mounts and the container uid under Docker Desktop: Step 7b, which builds Compose.
- PID 1 SIGTERM in a container: Step 7b.

---

## 5. Dependencies and pins

No new npm package. Read today with `npm view <pkg> version license dist-tags engines --json`,
saved under `prep2/dl/0e-recheck/`:

| Package | Pin | Licence | Source, date | Confidence |
|---|---|---|---|---|
| `zod` | 4.6.7 (already in `packages/core`) | MIT | npm registry, `latest` = 4.6.7, 2026-12-09 | high |
| `yaml` | 2.9.1 (already in `packages/core` and root dev) | ISC | npm registry, `latest` = 2.9.1, `next` = 3.0.0-2, engines `node >= 14.6`, 2026-12-09 | high |
| Node | 26.14.0 (engine, `.nvmrc`) | MIT | `package.json` `engines` | high |

`packages/runtime` depends on `@granivan/core` `"0.0.0"`, `@granivan/db` `"0.0.0"` and
`@granivan/ledger` `"0.0.0"` (exact; **depends on 0c/0d as merged** for the latter two names).

New Python packages (PyPI JSON API `https://pypi.org/pypi/<p>/json`, read 2026-12-09, summarised
with `python3 -I prep2/scripts-0e/pypi_summary.py`):

| Package | Pin | Licence | Notes | Wheel sha256 | Confidence |
|---|---|---|---|---|---|
| `pydantic-settings` | 2.16.4 (py/core runtime) | MIT (`License-Expression`) | requires-python >=3.11; uploaded 2026-12-03; requires `pydantic>=2.7.0`, `python-dotenv>=1.2.2`, `typing-extensions>=4.0.0`, `typing-inspection>=0.4.0` | `4847e7bee4579e8cc3c74beb22e462807270811e6aaadb4d07271a481e9daa75` | high |
| `python-dotenv` | 1.2.4 (transitive, locked in `uv.lock`) | BSD-3-Clause (free-text field) | required by pydantic-settings, not optional; its source is disabled (2.4.6); uploaded 2026-10-01 | `42269a8a5b3fd54ffa6f3d84b18abed50064717576b4ecf03dc4a55d8aa04fdc` | high |
| `PyYAML` | 6.0.4 (py/core runtime; today only a dev transitive) | MIT (licence field, no expression) | requires-python >=3.10; uploaded 2026-11-20. cp312 wheels: manylinux x86_64 `93bfb2459195406a518e2f487a9bbf01df240175f31e06f5a252ac6734c7bbf0`, aarch64 `45e37dd647db9d67b757444c74060c064ace5fdaa08f42bf4fda3812275d423e`, macosx arm64 `4d30c2f186612bd2f9f07c08a4c96721af59cfc8da3ec7cb27dfa2834e8bb019` | see left | high |
| `types-PyYAML` | 6.0.12.20261206 (dev group) | Apache-2.0 | stubs for pyright strict; uploaded 2026-12-06 | `ff9edf01ca2e513a10bfee745e6be045dc4e835491ecb4b2c55b583bfc6675a6` | high |
| `pydantic` | 2.14.4 (unchanged) | MIT | requires `pydantic-core==2.50.5` | `653a2ad9f6d8858529c77c72717d0ea991d6c6837fe683246b2f4b2bbfc3fadc` | high |

The local probe venv (`prep2/dl/0e-recheck/venv`, built with uv 0.13.13) had pydantic 2.14.4,
pydantic-settings 2.16.4 and PyYAML 6.0.4 with libyaml available (`yaml.__with_libyaml__ is True`)
(high). The lockfile is regenerated with `uv lock`, not hand-edited (plan §2.1).

Postgres is 0c's pin (`postgres:18.7-trixie@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328`,
`0c-spec.md:1372`); 0e adds no image. The local machine of this prep run has PostgreSQL 16 only
(`/usr/bin/psql --version`), so the database tests were not run here.

---

## 6. CI

No new job and no new check name. (rev1) `REQUIRED_CHECKS` keeps whatever it holds when 0e starts
(today `lint`, `typecheck`, `test-ts`, `test-py`, `roadmap`, `audit`, `schema-drift` and
`change-class`, plus 0c2's `migration-safety` if 0c2 has merged; read it as built), and the
aggregate stays `required-checks` (`tests/guards/required-checks.test.ts`). Every job keeps
`timeout-minutes: 10` (G50).

Changes, all in `.github/workflows/ci.yml` (a Significant change by path, arch §13.4):

`test-ts` (after 0c's Postgres service and its bootstrap and migrate steps, **depends on 0c as
merged**):

```yaml
      - name: Prepare /run/secrets for the process tests (Q15)
        run: |
          sudo install -d -m 0700 -o "$(id -u)" -g "$(id -g)" /run/secrets
```

- (rev1) 0e adds no database step. 0c's CI already runs its bootstrap, which creates
  `granivan_paper` and `granivan_live` and every role, and migrates both databases with their own
  migrators (`migrator_paper`, `migrator_live`; live behind the flag), so the spawned tests find
  `granivan_paper` as production would. The first draft created only `granivan_paper` with a
  `--create --superuser` command of its own and said `granivan_live` was absent; that contradicted
  0c's bootstrap and would have been a second way to build a database.
- 0e's own forward migration (the `database_binding` SELECT grant, 2.2.3) is applied by 0c's
  migrate steps like any other.
- `/run/secrets` is filled per test by `withRunSecrets` from 0c's role-secrets copy, and emptied of
  the harness's own files afterwards. Nothing is committed (OD-91).
- `GRANIVAN_TEST_DB_HOST` stays unset; the database is on loopback (`0c-spec.md:209`).

`roadmap`: runs `scripts/roadmap/check-refusal-codes.ts` (T-ERR-3).

`lint`: the new `local/no-bare-error` rule and the selectors run in the existing job.

`test-py`: no change beyond what 0c adds; the new pytest files are found by the population check.

Wall time: the spawned tests add nine process starts (four live refusals, which exit at once, and
five paper starts, each a Node start plus a database client and, for two, a sealer child). Estimate
15 to 30 seconds on `test-ts`, not measured today. The PR records the measured duration (plan §2.1).
If `test-ts` p90 moves past 10 minutes, the spawned tests move to their own job, which then needs a
new required check name (owner-visible change; not expected).

---

## 7. Port notes (inflect-compliance at 55115a3)

| inflect file | Decision | Why |
|---|---|---|
| `src/env.ts` (1109 lines) | **Adapt, pattern only.** Take: one typed schema read at start; empty string treated as unset (`emptyToUndefined`, `:31`; `emptyStringAsUndefined: true`, `:1108`). Leave: `@t3-oss/env-nextjs` (`createEnv`, `:10,34`), every variable, every `.default(...)` (`:40,141,145,212,...`) and `skipValidation` (`:1103`). | G12 forbids defaults in code. `skipValidation` is a bypass of exactly the check 0e builds. Config is a file per process, not environment variables. |
| `src/lib/security/startup-encryption-check.ts` (159 lines) | **Adapt, pattern only.** Take: a pure check over its input returning `{ ok: true } \| { ok: false; reason }` (`:32,41`), run before serving. Leave: the encryption key logic and the sentinel round-trip. | The loader is the same shape: pure over (file text, directory listing, registry), so it is unit-testable; the main does I/O and then calls it. |
| `src/app/api/livez/route.ts` (26 lines) | **Adapt.** Take: always 200, no dependency checks. Leave: `timestamp` and `uptime` (`:21-22`). | The 0b2 no-wall-clock lint bans `new Date()`; livez needs no time (plan note). |
| `src/app/api/readyz/route.ts` (267 lines) | **Adapt.** Take: parallel checks each under a timeout (`withTimeout`, `:121`); a bounded error vocabulary, never raw error text (`:47-48`); a `failed[]` list and 503 (`:7-9,43`); log names only. Leave: the module-level Prisma client, the fixed 2000 ms (`:64`), Redis and S3 checks, the "skipped" status (`:110`). | Every check here has a closed code from the union. No module-level client (each process builds its clients at start). The timeout is a config key (G12). A skipped check would read as ok; there is none. |
| `src/lib/errors/types.ts` (299 lines) | **Adapt.** Take: a base error with a `code` and a closed code union (`DomainErrorCode`, `:122`). Leave: the `@/env` import (`:2`), HTTP status and `expose` (`:21-44`), compliance codes, the response formatter (`:241`). | The prompt says drop the env read and the compliance codes (`phase-00:1612`). Processes have no HTTP error surface beyond readyz in 0e. |
| `tests/guardrails/encryption-key-enforcement.test.ts` (203 lines) | **Adapt as a behavioural guard (T-G3).** Leave: the source-text regexes (`:44-96`). | G36: text matching is not evidence. T-G3 spawns each main and observes the refusal. |
| `src/app-layer/types.ts` (264 lines) | **Pattern only.** Take: an explicit context object threaded as the first argument; "ABSENCE IS NOT PERMISSION" (`:73,195`); "only narrows". Leave: tenant, role, permissions, agent and A2A fields, `actorType` values (`'USER'\|'SYSTEM'\|'JOB'\|'API_KEY'`, `:29`). | Granivan's actor types are fixed by the prompt (OPERATOR, DEVICE, JOB, SERVICE, SYSTEM). |
| `src/app-layer/context.ts` (500 lines), `context-system.ts` | **Pattern only.** Take: built once per entry (`getTenantCtx`, `context.ts:113`). Leave: `SYSTEM_PRINCIPAL = 'system'` as a user id (`context-system.ts:96,155`) and the delegated job context (`:221`). | The prompt forbids a made-up person id for a job or system actor (`phase-00:1596-1598`). |
| `src/lib/security/encryption.ts`, `encryption-constants.ts` | **Reference only.** | One key, one purpose. Echoed by the key kinds in the registry (`signing-key` only for signers). No field encryption in Phase 0. |
| `src/lib/auth/api-key-auth.ts`, `api-key-path-scope.ts`, `src/lib/agentic/agent-authority.ts` | **Reference only.** | Each process has its own identity: its own role and its own declared secret names. |
| `docs/roadmap/03-port-inflect.md:144` "Redis policy check" | **Leave.** | No Redis (arch §3.2). |

---

## 8. Risks and open questions

### 8.1 Owner decisions

(rev1) None. The first draft raised four; each is already decided:

- **Where the runtime lives** (first draft OD-A): a new workspace `packages/runtime`, done the way
  Q10 did it (technical default T16).
- **Spawned tests on the Mac** (OD-B): settled by Q15. Spawned tests run in CI against a
  `/run/secrets` prepared with sudo; locally they run only where such a directory exists (the Linux
  dev container of Step 1a2), and elsewhere they fail with one message (D-TEST). The rejected
  alternative, a test-only secrets-root flag on mains, is what Q15 refused.
- **Undeclared files in `/run/secrets`** (OD-C): settled by the plan §5.7 row, "refuse foreign or
  undeclared files" (`plan:468`). 2.5.2 does that.
- **The executor's key-absent code** (OD-D): moot. 0e adds no executor key check (2.1.1), so no
  `TICKET_PUBLIC_KEY_ABSENT`. Plan §3.4 says a new code and its §6.3.1 row are not owner decisions
  in any case; Step 1d adds that one.

### 8.2 Technical defaults (decided here, each with a reason)

- **T1. Exit statuses** 0, 64, 65, 66, 69, 70 (2.1). Distinct statuses let a supervisor tell a
  brake from a config error without parsing text. Values follow BSD `sysexits.h` names loosely
  (64 usage, 65 data, 69 unavailable, 70 software); not read today, so only the numbers are
  claimed, not the convention.
- **T2. Strict YAML subset** in both languages (2.4.2). Default parsing differs between yaml 2.9.1
  and PyYAML 6.0.4 (YAML 1.2 core vs 1.1) and both leak line text in errors (probes today). A
  subset both sides parse by hand removes the difference.
- **T3. All string values double-quoted.** Removes every plain-scalar typing rule from the
  subset. Integers and booleans stay plain because Zod and pydantic need their types.
- **T4. The role is derived, not configured.** The plan says so (`plan:470`); a config key would be
  a second source.
- **T5.** (rev1) Withdrawn: there is no `TICKET_PUBLIC_KEY_ABSENT` in 0e (8.1).
- **T6. No ledger check in the validator's readyz in 0e.** (rev1) OD-86 says each process's readyz
  reads its own row, and the validator's own row is the one its own sealer writes. In 0e only the
  worker and the executor seal (prompt item 7), so a validator check would read `NO_ROW` for ever.
  Step 1d, which gives the validator its first ledger write and so its spool and sealer, adds the
  check (2.1.1).
- **T7. Key file names** `ticket-signing-key-<b>` and `ticket-public-key-<b>`. Step 1d may rename them in
  the registry.
- **T8. A sealer child exit is not restarted in 0e.** readyz reports it at once. 0f owns
  supervision.
- **T9. `no-bare-error` covers `services/**` and `apps/**/src/**` only.** The prompt says
  services; apps are added because the worker and desk mains are the same kind of code. Packages
  are left to 0f.
- **T10. The live account id file is not declared in 0e** (OD-93 names it; OD-89 is open until
  5f). Live processes refuse before reading secrets, so declaring it now proves nothing. Step 5f
  adds it with its reader.
- **T11. The registrar credential is not declared in 0e.** No reader exists yet (G28).
- **T12. The desk's live password is not read while the brake holds** (2.3).
- **T13. Repeated values compared by SHA-256 digest**, so the comparison table holds no raw
  value.
- **T14. Config files use `snake_case`; options are mapped once** to 0c and 0d's camelCase in one
  function per process.
- **T15. `deploy/config` holds paper and live files only;** dev files arrive with Step 1a2.
- **T16. A new workspace `packages/runtime`** (rev1, the Q10 precedent). The probe server, start
  sequence, shutdown, the configuration checker and reader, and the database and ledger checks
  need `node:http`, file I/O, 0c's client and 0d's ledger. In core they would give core I/O and a
  cycle (ledger depends on core); copied into each main they would be five copies. As Q10 did for
  its workspace: create it, add its arch §10 row and its Significant-path rule in
  `scripts/ci/lib/change-class.ts` in the same PR, and leave whether it joins the G42 soak-frozen
  list to the 0H-review, which reviews that list.

### 8.3 Risks

- A test seam becoming a second configuration path (plan). Mitigation: the secrets root and the
  brake are parameters only of library functions; mains have no flag for either (T-ARGV-2), and
  `openDeskConnections`'s brake argument is removed by 7d.
- Leaks through library messages (Zod input, YAML line text, pg error text, a URL). Mitigation:
  2.5.6 and the leak tests. Not proved for unplanted values.
- Spawned tests on money paths cannot be quarantined (G51). Mitigation: (rev1) only Q15's three
  cases are spawned; no sleeps; readiness by polling with a bound; serialisation by a lock the test
  process owns; port 0 read back from the started line.
- (rev1) A test harness deleting a real secret. Mitigation: D-TEST removes only files its own
  manifest names with matching digests, and fails on anything else in `/run/secrets`.
- Grants widened to make readyz work (plan). Mitigation: 2.7.4: SELECT and EXECUTE only, and
  only if 0c or 0d did not grant them.
- 0c and 0d are designs, not code. Every "depends on" item is re-read when they merge.

### 8.4 Handed to later steps

- **Step 7b** (Compose): refuse `--dev` in every committed service definition (2.1 step 5); prove
  the real 0400 mounts and the container uid under Docker Desktop; prove PID 1 SIGTERM handling in
  a container.
- **Step 1d**: the validator's `ledger` readiness check, with its spool and sealer (T6); the
  executor's public-key readiness check and its code (2.1.1).
- **Step 0f**: supervision and restart of a sealer child that exits (T8); whether `no-bare-error`
  widens to `packages/**` (T9).
- **0H-review**: whether `packages/runtime` joins the G42 soak-frozen list (T16).

---

## 9. Checker findings rejected

(rev1) The checker raised 18 findings on 2026-12-09. Each was checked against the sources before it
was applied. Sixteen were applied as proposed. These parts were not:

- **Finding 6, "use an injected temporary secrets root everywhere".** Applied for every refusal
  test, which now runs in-process with an injected root. Not applied to the spawned tests: a main
  has no root flag, by design (T-ARGV-2, Q15), so a spawned main reads `/run/secrets` and nothing
  else. The finding's real risk, a harness deleting files it did not write, is closed another way:
  D-TEST touches only files its own manifest names with matching digests, and fails on anything
  else. Its two other parts (port 0, a lock owned by the test process) are applied. Source: Q15
  (`plan:89`), 2.1 command line; 2026-12-10; high.
- **Finding 18, "list the deep imports that `exports` must keep".** Moot, not applied: the
  revision adds no `"exports"` field to core (the loader moved to `packages/runtime`, 2.0), so no
  deep import is closed. Source: C19, 2.0; 2026-12-10; high.
