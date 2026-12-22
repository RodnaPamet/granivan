// `granivan replay` (Step 1f items 4 to 6; §6.5, G3, G25, G26, G43):
//
//   granivan replay <cycle-id>        --database <name> --host <h> --port <p> --password-file <path> [--quant <host:port>]
//   granivan replay --day <YYYY-MM-DD> --database <name> --host <h> --port <p> --password-file <path> [--quant <host:port>]
//
// It connects as validator_<binding> (the binding from the database name): the one role that
// reads the ledger, vendor_blob and vendor_blob_ibkr, and writes none of them. The password is
// read from the file --password-file names, never from the environment or a prompt (OD-91).
// --quant names py/quant (the dev stack's `quant:7500`); without it the CANDIDATES and RULES
// layers are NOT_REPLAYED. The day is the cycle's America/New_York calendar date.
//
// Output: one canonical JSON line per cycle (its layers, each MATCH, DIFF with the paths that
// differ, BLOB_ABSENT, or NOT_REPLAYED with why), one per chain read (verified or the break),
// and one summary line (the day report: cycles, trades, no-trade cycles, refusals by reason,
// the layers and the match rate). Nothing in it depends on when or how often it runs.
//
// Exit status: 0 every replayed layer matched and every chain verified; 3 a DIFF, a
// BLOB_ABSENT or a chain break; 1 refused (REPLAY_CYCLE_NOT_FOUND, a database error); 2 the
// arguments do not parse (CONSOLE_ARGS_INVALID).
import { parseArgs } from 'node:util';
import { CalendarDate, GranivanError, canonicalJsonText } from '@granivan/core';
import { createDbClient, isTestDatabaseName, type Binding } from '@granivan/db';
import { httpQuant } from '../../../worker/src/analyzer/quant-client.ts';
import type { Io } from '../hard-caps.ts';
import { dayReport, fullyMatched, replay, type ReplayDeps, type ReplayTarget } from './replay.ts';
import { postgresReplaySource } from './source.ts';

/** py/quant's deadline per call: the skeleton answers in well under a second. */
export const REPLAY_QUANT_DEADLINE_MS = 30_000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface ReplayArgs {
  readonly target: ReplayTarget;
  readonly database: string;
  readonly binding: Binding;
  readonly host: string;
  readonly port: number;
  readonly passwordFile: string;
  readonly quant: { readonly host: string; readonly port: number } | null;
}

const args = (detail: string): GranivanError => new GranivanError('CONSOLE_ARGS_INVALID', detail);

function bindingOf(name: string): Binding | null {
  for (const b of ['paper', 'live'] as const) if (name === `granivan_${b}` || isTestDatabaseName(name, b)) return b;
  return null;
}

const portOf = (text: string, flag: string): number => {
  const n = Number(text);
  if (!/^[0-9]{1,5}$/.test(text) || n < 1 || n > 65535) throw args(`${flag} must be a port from 1 to 65535`);
  return n;
};

export function parseReplayArgs(rest: readonly string[]): ReplayArgs {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...rest],
      options: { day: { type: 'string' }, database: { type: 'string' }, host: { type: 'string' }, port: { type: 'string' }, 'password-file': { type: 'string' }, quant: { type: 'string' } },
      strict: true,
      allowPositionals: true,
    });
  } catch (err) {
    throw args(err instanceof Error ? err.message : 'the arguments do not parse');
  }
  const v = parsed.values;
  const positional = parsed.positionals;
  if (positional.length > 1) throw args('give one cycle id');
  const cycleId = positional[0];
  if ((cycleId === undefined) === (v.day === undefined)) throw args('give exactly one of <cycle-id> and --day <YYYY-MM-DD>');
  let target: ReplayTarget;
  if (cycleId !== undefined) {
    if (!UUID_RE.test(cycleId)) throw args('a cycle id is the lowercase UUID of its job');
    target = { cycleId };
  } else {
    try {
      target = { day: CalendarDate.parse(v.day) };
    } catch {
      throw args('--day is a calendar date, YYYY-MM-DD');
    }
  }
  const need = (k: 'database' | 'host' | 'port' | 'password-file'): string => {
    const x = v[k];
    if (x === undefined) throw args(`--${k} is required`);
    return x;
  };
  const database = need('database');
  const binding = bindingOf(database);
  if (binding === null) throw args(`--database ${JSON.stringify(database)} is not granivan_paper, granivan_live or a test database`);
  let quant: ReplayArgs['quant'] = null;
  if (v.quant !== undefined) {
    const m = /^([A-Za-z0-9.-]{1,253}):([0-9]{1,5})$/.exec(v.quant);
    if (m === null) throw args('--quant is <host>:<port>');
    quant = { host: m[1] as string, port: portOf(m[2] as string, '--quant') };
  }
  return { target, database, binding, host: need('host'), port: portOf(need('port'), '--port'), passwordFile: need('password-file'), quant };
}

/** Runs the replay over `deps` and prints it; returns the exit status (0 or 3). */
export async function runReplay(deps: ReplayDeps, target: ReplayTarget, io: Io): Promise<number> {
  const run = await replay(deps, target);
  if ('cycleId' in target && run.cycles.length === 0) throw new GranivanError('REPLAY_CYCLE_NOT_FOUND', `no recorder.cycle record has cycle_id ${target.cycleId}`);
  for (const c of run.cycles) io.out(canonicalJsonText({ cycle: c }));
  for (const c of run.chains) io.out(canonicalJsonText({ chain: c }));
  io.out(canonicalJsonText({ summary: { target: 'cycleId' in target ? target.cycleId : target.day.toString(), ...dayReport(run) } }));
  return fullyMatched(run) ? 0 : 3;
}

export async function replayCommand(rest: readonly string[], io: Io): Promise<number> {
  const a = parseReplayArgs(rest);
  const db = createDbClient({
    host: a.host,
    port: a.port,
    database: a.database,
    role: `validator_${a.binding}`,
    passwordFile: a.passwordFile,
    binding: a.binding,
    applicationName: 'granivan-replay',
    poolSize: 1,
    connectTimeoutMs: 5000,
    lockWaitTimeoutMs: 5000,
    transactionTimeoutMs: 60_000,
  });
  try {
    const q = a.quant;
    const quant = q === null ? null : httpQuant({ host: q.host, port: q.port, deadlineMs: REPLAY_QUANT_DEADLINE_MS }, new AbortController().signal);
    return await runReplay({ source: postgresReplaySource(db), quant }, a.target, io);
  } finally {
    await db.close().catch(() => undefined);
  }
}
