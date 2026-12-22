# packages/runtime

The start sequence every process main runs (Step 0e; `docs/roadmap/02-architecture.md`
§10): the configuration and secret checks, the live brake, the database and
`database_binding` checks, the spool and the sealer child, livez and readyz, and SIGTERM.
The root [CLAUDE.md](../../CLAUDE.md) holds the index of every G rule, what enforces each
one, the working agreements and the commands; §11 holds the full text. This file names the
rules that bind this directory. A new rule that binds it goes here.

## Rules that bind this directory

- **G12.** Every configuration key is required, and no schema supplies a value the file
  did not write: no `.default`, `.prefault`, `.catch`, `.optional`, `.nullish` or
  `z.preprocess` in `src/config/schemas/` (`tests/guards/config-schemas-have-no-defaults.test.ts`).
  An empty string is a missing key. A dev-only key is refused in paper and live
  (`tests/guards/dev-only-key-refused-outside-dev.test.ts`). Configuration is the file:
  only `src/start.ts` reads `process.env`, and only to refuse a `PG*` variable.
- **G28.** A process reads only the secrets the registry (`packages/core/src/process-registry.ts`)
  declares for it, from `/run/secrets` (`RUN_SECRETS_ROOT`; a main has no flag for another
  root). The checks run in a fixed order: a foreign binding token, an undeclared file, a
  non-regular file, a mode other than 0400, a missing file. Only the validator signers
  declare the signing key (`tests/guards/signing-key-declared-only-by-signers.test.ts`).
  Step 1d: `src/signing-key.ts` holds the two key readiness checks: `signing_key` (the
  validator; SIGNING_KEY_ABSENT) and `ticket_public_key` (the executor;
  TICKET_PUBLIC_KEY_ABSENT). Each lstats the file, wants a regular file at mode 0400, and
  parses one Ed25519 PEM of its kind, else TICKET_KEY_INVALID; neither prints a byte.
- **G31 (until Step 7d).** `LIVE_BINDING_ENABLED` is false, and every live process refuses
  `LIVE_NOT_ENABLED` before it reads any file (`tests/guards/every-live-process-refuses.test.ts`,
  `tests/guards/every-main-runs-the-start-sequence.test.ts`). Step 7d replaces the
  constant with the promoted-manifest check (OD-90).
- **G41.** A process's binding comes from its registry name; the profile, the `binding`
  key, every value's binding tokens, the database name (`granivan_<binding>` exactly), the
  path the spool root resolves to (through any link; `checkSpoolRootBinding`) and the
  `database_binding` row must agree. Desk declares both connections and never opens
  the live one while the brake holds.
- **G3 (Step 1a2).** A process's clock comes from the start sequence: `processClock` in
  `src/start.ts` gives the dev stack's replay clock when a dev-profile file names one
  (`dev_replay_clock`, a key only the dev schemas have), else the system clock. It reaches
  the logger and, through `ExtendContext.clock`, the worker. No other source file under
  apps/, services/, packages/runtime or packages/ledger names `systemClock` (the sealer
  child names it for monotonic pacing only;
  `tests/guards/processes-take-the-clock-from-the-start-sequence.test.ts`). A dev process that
  cannot read the replay clock does not start (`REPLAY_CLOCK_UNREACHABLE`). The dev files
  are `deploy/config/dev/<process>.yaml` (`src/config/dev-files.test.ts`).
- **OD-91.** No configuration holds a password, a connection string or a path into the
  secrets directory. The role and the password file are derived from the registry.

## Writing here

- A refusal is a `GranivanError` (or `ConfigRefusal`) with a code of the union in
  `packages/core/src/errors.ts`; an order-path code has a row in §6.3.1
  (`scripts/roadmap/check-refusal-codes.ts`). Its text names a key path, a flag, a secret's
  file name or a line, never a value: no Zod issue input, no YAML library message, no
  driver text (`src/no-secret-in-output.test.ts`).
- The YAML subset (`src/config/strict-yaml.ts`) and its Python twin
  (`py/core/src/granivan_core/strict_yaml.py`) run the same vectors (`evals/config/vectors.json`);
  a change to one changes both and the vectors.
- Raw SQL is not called here: the database reads go through `DatabaseBindingRepository`
  in `packages/db` and the ledger's reader.
- Exit statuses: 64 `LIVE_NOT_ENABLED`, 65 a configuration refusal, 66
  `DATABASE_BINDING_MISMATCH`, 69 `DATABASE_UNREACHABLE`, 70 anything else; 0 on SIGTERM
  when every shutdown stage was ok, 70 when one failed, was cut, or the grace ran out.
- Shutdown (Step 0f) runs the stages of `shutdown.stages` in the order of `STAGE_ORDER`
  (`src/shutdown.ts`): stop taking work (the probe server first), finish or release the
  job (worker), stop the sealer (killed when its budget runs out; the spool keeps every
  unsealed line), close the database, flush the logs. The stage budgets plus 1000 ms fit
  in `shutdown.grace_ms` (a cross-key rule with loader vectors). A process's own start and
  stop go through `StartOptions.extend` (step 13b): the worker's queue and, since Step 1d,
  the Validator's signer loop (`services/validator/src/extension.ts`) use it. The
  Validator has a `ledger` section and a `validator` section (account alias, poll,
  `ticket_ttl_s`, its ibkr-read endpoint, the D34 envelope and the check policy; every key
  required, cross-key rules: no zero limit, per-trade below the one-lot floor). Since Step
  1e the Executor has an `executor` section (account alias, poll, batch, `lease_ttl_ms`,
  its ibkr-orders endpoint, `hard_caps_file`, `quote_max_age_ms`, `limit_tick`,
  `exit_recon_max_age_s`, the gateway's restart window; cross-key: a tick above zero and a
  lease longer than two polls; since Step 1e2 the Reconciler's `recon_interval_s`, 5 to
  3600, `leg_skew_s`, 1 to 300, and `skeleton_parameters_file`, and the dev-only
  `dev_reconciler.run`, false on the dev stack, refused in paper and live) and the
  `finish_or_release_job_ms` stage, and
  `ExtendContext.spool` hands an extension the process's spool writer (null without one).
- The process logger writes JSON lines to stderr at `warn` and above; its metrics sink is
  the no-op one until Step 7f.
- Clock skew (Step 1g, `src/clock-skew.ts`): `checkClockSkew` compares the process clock
  with one reference; the limit is at most 1 s and a setting may only narrow it.
  `sntpReference` asks one SNTP server once per check, never twice. The Executor's
  `clock_skew` section (paper and live) names the server, timeout, interval and limit; the
  Executor also gains `owner_control_dir` and `ladder_widen_dwell_s`.

## Tests here

In-process refusals through the pure checker or `runStart` with a temporary secrets root
(`src/**/*.test.ts`); database tests on harness clones (`tests/db/`); spawned mains against
the real `granivan_paper` and `/run/secrets` under `tests/helpers/process-harness.ts`, in
the `tests/` directory of each app and service.
