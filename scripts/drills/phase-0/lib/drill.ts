// The shared frame of the Phase 0 drills (Step 0H-review). Each drill is a command-line
// script run by plain node under the G49 network guard (--import
// tests/setup/network-guard.setup.ts, as tests/helpers/db/cli.ts runs the database CLIs);
// .github/workflows/phase-0-drills.yml runs them on a throwaway cluster.
//
// The harness: a drill builds the same run as Jest's global setup (tests/setup/
// db-global-setup.ts: one template per binding from the migrations and one clone each,
// a run record that names no privileged value), so the role-only helpers of
// tests/helpers/db/harness.ts, tests/helpers/process-harness.ts and
// packages/ledger/tests/lib/ledger-db.ts work unchanged, and Jest's global teardown drops
// it. Like the database tools in scripts/db/, a drill is a privileged command-line tool: it
// reads the GRANIVAN_TEST_PG_* variables (through the setup) and, where its drill needs
// it, opens a connection as the binding's migrator, the owner of the ledger objects. It
// never opens a superuser connection. No child it starts receives a privileged value: a
// main gets PATH only, a sealer child its options over IPC, the verifiers a role's
// password file.
import { randomBytes } from 'node:crypto';
import net from 'node:net';
import { setTimeout as sleepFor } from 'node:timers/promises';
import { systemClock } from '../../../../packages/core/src/clock.ts';
import type { Binding } from '../../../../packages/db/src/roles.ts';
import { migratorConnection } from '../../../db/lib/test-databases.ts';
import { readPrivileged } from '../../../../tests/helpers/db/privileged.ts';
import { rolePasswordFile, runRecord } from '../../../../tests/helpers/db/harness.ts';
import { runPythonChild } from '../../../../tests/helpers/python-child.ts';
import dbGlobalSetup from '../../../../tests/setup/db-global-setup.ts';
import dbGlobalTeardown from '../../../../tests/setup/db-global-teardown.ts';
import { runVerifyCli } from '../../../../packages/ledger/tests/lib/ledger-db.ts';
import { rng, type Rng } from './drill-rng.ts';

export { rng, type Rng } from './drill-rng.ts';

export interface Check {
  readonly name: string;
  readonly ok: boolean;
  readonly detail?: unknown;
}

export interface DrillContext {
  /** Records one expectation; the drill reaches its outcome only if every check holds. */
  check(name: string, ok: boolean, detail?: unknown): boolean;
  /** Free-form measurements printed with the outcome. */
  readonly data: Record<string, unknown>;
  readonly rng: Rng;
}

export const ms = (fromNs: bigint): number => Number((systemClock.monotonicNs() - fromNs) / 1_000_000n);
export const now = (): bigint => systemClock.monotonicNs();
export const sleep = (t: number): Promise<void> => sleepFor(t);

/** Polls until `cond` holds; false (never a throw) when the bound passes. */
export async function within(cond: () => Promise<boolean> | boolean, boundMs: number, stepMs = 25): Promise<boolean> {
  const from = now();
  for (;;) {
    if (await cond()) return true;
    if (ms(from) >= boundMs) return false;
    await sleep(stepMs);
  }
}

/** --seed <n> from argv, else a fresh one (printed in the outcome). */
export function seedFromArgs(argv: readonly string[]): number {
  const i = argv.indexOf('--seed');
  if (i >= 0) {
    const n = Number(argv[i + 1]);
    if (!Number.isInteger(n) || n < 0) throw new Error('--seed takes a non-negative integer');
    return n;
  }
  return randomBytes(4).readUInt32BE(0);
}

export function argValue(argv: readonly string[], flag: string): string | null {
  const i = argv.indexOf(flag);
  return i >= 0 ? (argv[i + 1] ?? null) : null;
}

/**
 * Runs one drill on a fresh harness and prints one JSON line: the drill, its expected
 * outcome, REACHED or NOT_REACHED, every check, the measurements. Exits 0 only when every
 * check held and nothing threw.
 */
export async function runDrill(name: string, expected: string, body: (ctx: DrillContext) => Promise<void>): Promise<never> {
  const started = now();
  const checks: Check[] = [];
  const data: Record<string, unknown> = {};
  const seed = seedFromArgs(process.argv);
  const ctx: DrillContext = {
    check(n, ok, detail) {
      checks.push(detail === undefined ? { name: n, ok } : { name: n, ok, detail });
      return ok;
    },
    data,
    rng: rng(seed),
  };
  let error: string | null = null;
  let setUp = false;
  try {
    // G49: refuse to run without the network guard (node --import tests/setup/network-guard.setup.ts).
    if (net.Socket.prototype.connect.name !== 'guardedConnect') throw new Error('the G49 network guard is not installed: run with --import tests/setup/network-guard.setup.ts');
    await dbGlobalSetup({ maxWorkers: 1 });
    setUp = true;
    await body(ctx);
  } catch (err) {
    error = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  } finally {
    if (setUp) {
      try {
        await dbGlobalTeardown();
      } catch (err) {
        error ??= `teardown: ${err instanceof Error ? err.message : String(err)}`;
      }
    }
  }
  const reached = error === null && checks.length > 0 && checks.every((c) => c.ok);
  const outcome = { drill: name, expected, outcome: reached ? 'REACHED' : 'NOT_REACHED', seed, durationMs: ms(started), error, failed: checks.filter((c) => !c.ok).map((c) => c.name), checks, data };
  process.stdout.write(`${JSON.stringify(outcome)}\n`);
  process.exit(reached ? 0 : 1);
}

/**
 * A connection as the binding's migrator (the owner of the ledger objects) on `database`, for
 * the drills that change a grant or delete vendor_blob rows. Closed by the caller.
 */
export function ownerConnection(binding: Binding, database: string): ReturnType<typeof migratorConnection> {
  return migratorConnection(readPrivileged(), binding, database);
}

export interface VerifierVerdict {
  readonly exit: number | null;
  readonly lines: readonly Record<string, unknown>[];
}

/** granivan-ledger verify (TypeScript) as worker_<binding>. */
export function verifyTs(database: string, chain: string, binding: Binding = 'paper'): VerifierVerdict {
  const r = runVerifyCli(database, ['--chain', chain], 'worker', binding);
  return { exit: r.status, lines: r.lines };
}

/** python -m granivan_core.ledger verify as worker_<binding>, through the guarded helper. */
export async function verifyPy(database: string, chain: string, binding: Binding = 'paper'): Promise<VerifierVerdict> {
  const run = runRecord();
  const out = await runPythonChild({
    module: 'granivan_core.ledger',
    args: ['verify', '--database', database, '--chain', chain, '--host', run.host, '--port', String(run.port), '--role', 'worker', '--password-file', rolePasswordFile('worker', binding)],
    timeoutMs: 180_000,
  });
  const lines = out.stdout
    .split('\n')
    .filter((l) => l !== '')
    .map((l) => JSON.parse(l) as Record<string, unknown>);
  return { exit: out.code, lines };
}

/** Both verifiers, each required to exit 0 with result OK. */
export async function bothVerifiersPass(ctx: DrillContext, database: string, chain: string, binding: Binding = 'paper'): Promise<void> {
  const ts = verifyTs(database, chain, binding);
  ctx.check('the TypeScript verifier passes', ts.exit === 0 && ts.lines.every((l) => l['result'] === 'OK'), ts);
  const py = await verifyPy(database, chain, binding);
  ctx.check('the Python verifier passes', py.exit === 0 && py.lines.every((l) => l['result'] === 'OK'), py);
}
