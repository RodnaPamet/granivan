// Shared helpers for the ledger's database, tamper and crash tests. Every test asserts
// relative to a chain's state when it began (the per-worker clones are shared by the
// files a worker runs) and names its processes t-<hex8>, so its status rows are its own.
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { Instant, systemClock } from '@granivan/core';
import type { Binding, DbClient } from '@granivan/db';
import { pgErrorOf } from '@granivan/db';
import { REPO_ROOT } from '../../../../tests/helpers/repo-files.ts';
import { connectAs, rolePasswordFile, runRecord, testDatabase, type RoleConnection, type TestDatabase } from '../../../../tests/helpers/db/harness.ts';
import { sealInTransaction, type SealedRecord } from '../../src/append.ts';
import type { ChainId } from '../../src/chain-id.ts';
import { LEDGER_RECORD_TYPES } from '../../src/record-types.ts';
import type { LedgerRecordInput } from '../../src/record.ts';
import { postgresSealerDbPort } from '../../src/sealer/db-port.ts';
import { createSealer, type Sealer, type SealerEvent } from '../../src/sealer/sealer.ts';
import { openSpool, type SpoolWriter } from '../../src/spool/writer.ts';
import type { StoredRecordRow } from '../../src/verify/verify.ts';

export const CHILD_ENTRY = join(REPO_ROOT, 'packages/ledger/src/sealer/child-main.ts');
export const NETWORK_GUARD = join(REPO_ROOT, 'tests/setup/network-guard.setup.ts');
/** What a test passes to node for a child: the G49 network guard, as 0c's type-stripping guard does. */
export const TEST_EXEC_ARGV = ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--import', NETWORK_GUARD] as const;

export const processName = (): string => `t-${randomBytes(4).toString('hex')}`;

/** This worker's clone of the binding. */
export const testDb = testDatabase;

export function synthetic(chainId: ChainId | string, note: string, n?: number): LedgerRecordInput {
  return {
    chainId: chainId as ChainId,
    type: 'ledger-synthetic',
    schemaVersion: 1,
    payload: n === undefined ? { kind: 'SYNTHETIC', note } : { kind: 'SYNTHETIC', note, n },
    payloadRefs: [],
  };
}

export function seal(db: DbClient, record: LedgerRecordInput, lockTimeoutMs = 2000): Promise<SealedRecord> {
  return db.transaction((tx) => sealInTransaction(tx, record, LEDGER_RECORD_TYPES, { lockTimeoutMs }));
}

/** The account_id of a seeded PAPER account (fixture-1 .. fixture-8). */
export async function accountId(alias: string, db: TestDatabase = testDatabase('paper')): Promise<ChainId> {
  const c = await connectAs('worker', 'paper', db);
  try {
    const rows = await c.query<{ account_id: string }>('SELECT a.account_id FROM public.account a WHERE a.alias = $1', [alias]);
    if (rows[0] === undefined) throw new Error(`no account ${alias}`);
    return rows[0].account_id as ChainId;
  } finally {
    await c.close();
  }
}

export async function maxSeq(c: RoleConnection, chainId: string): Promise<bigint> {
  const rows = await c.query<{ m: string | null }>('SELECT max(r.seq)::text AS m FROM public.ledger_record r WHERE r.chain_id = $1', [chainId]);
  return BigInt(rows[0]?.m ?? '0');
}

export async function withConn<T>(base: Parameters<typeof connectAs>[0], binding: Binding, fn: (c: RoleConnection) => Promise<T>, db?: TestDatabase): Promise<T> {
  const c = await connectAs(base, binding, db ?? testDatabase(binding));
  try {
    return await fn(c);
  } finally {
    await c.close();
  }
}

/** Calls ledger_append over a pg connection and returns its row, or the refusal's message (the code). */
export async function rawAppend(
  c: RoleConnection,
  a: { chain: string; payload?: string; refs?: string; spoolId?: string; lockMs?: number; type?: string },
): Promise<{ seq: string; record_hash: string; written_at: string; replayed: boolean } | { refused: string | null; sqlstate: string | null }> {
  try {
    const rows = await c.query<{ seq: string; record_hash: string; written_at: string; replayed: boolean }>(
      'SELECT a.seq::text AS seq, a.record_hash, a.written_at, a.replayed FROM public.ledger_append($1, $2, 1, $3, $4, $5, $6) AS a',
      [a.chain, a.type ?? 'ledger-synthetic', a.payload ?? '{"kind":"SYNTHETIC","note":"raw"}', a.refs ?? '[]', a.spoolId ?? randomUUID(), a.lockMs ?? 2000],
    );
    return rows[0] as { seq: string; record_hash: string; written_at: string; replayed: boolean };
  } catch (err) {
    const e = pgErrorOf(err);
    return { refused: e.message, sqlstate: e.sqlstate };
  }
}

export async function writtenAtOf(c: RoleConnection, spoolId: string): Promise<Instant> {
  const rows = await c.query<{ us: string }>(
    'SELECT ((EXTRACT(EPOCH FROM r.written_at) * 1000000)::numeric(30,0))::text AS us FROM public.ledger_record r WHERE r.spool_id = $1',
    [spoolId],
  );
  return Instant.fromEpochMicros(BigInt((rows[0] as { us: string }).us));
}

/** Polls until `cond` holds (timers only). */
export async function until(cond: () => Promise<boolean> | boolean, ms = 10_000, what = 'condition'): Promise<void> {
  for (let waited = 0; !(await cond()); waited += 25) {
    if (waited >= ms) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export const VERIFY_CLI = join(REPO_ROOT, 'packages/ledger/src/verify/cli.ts');

/** Runs granivan-ledger verify under plain node as <role>_<binding>; returns the exit status and the JSON lines. */
export function runVerifyCli(database: string, target: string[], role: 'worker' | 'validator' | 'executor' = 'worker', binding: Binding = 'paper') {
  const run = runRecord();
  const r = spawnSync(
    process.execPath,
    [
      ...TEST_EXEC_ARGV,
      VERIFY_CLI,
      'verify',
      '--database',
      database,
      ...target,
      '--host',
      run.host,
      '--port',
      String(run.port),
      '--role',
      role,
      '--password-file',
      rolePasswordFile(role, binding),
    ],
    { encoding: 'utf8', cwd: REPO_ROOT, env: { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '' } },
  );
  const lines = r.stdout
    .split('\n')
    .filter((l) => l !== '')
    .map((l) => JSON.parse(l) as Record<string, string>);
  return { status: r.status, lines, stderr: r.stderr };
}


/** Inserts stored rows as given (a tamper context's superuser or migrator connection). */
export async function insertRows(c: RoleConnection, chainId: string, rows: readonly StoredRecordRow[]): Promise<void> {
  for (const r of rows) {
    await c.query(
      `INSERT INTO public.ledger_record (chain_id, seq, prev_hash, record_hash, type, schema_version, payload, payload_refs, written_at, spool_id)
       VALUES ($1, $2::bigint, $3, $4, $5, $6, $7, $8, to_timestamp(0) + ($9::bigint * interval '1 microsecond'), $10)`,
      [chainId, r.seq, r.prevHash, r.recordHash, r.type, r.schemaVersion, r.payload, r.payloadRefs, r.writtenAtMicros, r.spoolId],
    );
  }
}

export interface SealerRig {
  readonly writer: SpoolWriter;
  readonly sealer: Sealer;
  readonly events: SealerEvent[];
  readonly processName: string;
  readonly root: string;
  close(): Promise<void>;
}

/** An owner (spool writer) and an in-process sealer for one process, on `db`. */
export async function sealerRig(o: {
  readonly db: DbClient;
  readonly database: TestDatabase;
  readonly processName?: string;
  readonly passIntervalMs?: number;
  readonly chains?: readonly ChainId[];
  readonly root?: string;
  readonly start?: boolean;
}): Promise<SealerRig> {
  const name = o.processName ?? processName();
  const root = o.root ?? mkdtempSync(join(tmpdir(), 'ledger-rig-'));
  const events: SealerEvent[] = [];
  let sealerRef: Sealer | null = null;
  const writer = await openSpool({
    spoolRoot: root,
    binding: o.database.binding,
    database: o.database.name,
    processName: name,
    registry: LEDGER_RECORD_TYPES,
    onAccepted: () => sealerRef?.wake(),
    onSpoolHealth: (h) => sealerRef?.reportSpoolHealth(h),
  });
  const sealer = createSealer({
    spoolRoot: root,
    binding: o.database.binding,
    database: o.database.name,
    processName: name,
    owner: writer.owner,
    db: postgresSealerDbPort(o.db, name, 2000),
    lockTimeoutMs: 2000,
    passIntervalMs: o.passIntervalMs ?? 50,
    chains: o.chains ?? [],
    registry: LEDGER_RECORD_TYPES,
    clock: systemClock,
    events: (e) => events.push(e),
  });
  sealerRef = sealer;
  if (o.start !== false) {
    try {
      await sealer.start();
    } catch (err) {
      await writer.close().catch(() => undefined);
      throw err;
    }
  }
  return {
    writer,
    sealer,
    events,
    processName: name,
    root,
    async close() {
      await sealer.stop().catch(() => undefined);
      await writer.close().catch(() => undefined);
    },
  };
}

/** ledger_writable for `processName` on `chain`, read as `base`. */
export async function verdict(c: RoleConnection, chain: string, name: string, seenMs = 60_000, unsealedMs = 60_000): Promise<{ verdict: string; reason: string }> {
  const [r] = await c.query<{ verdict: string; reason: string }>('SELECT w.verdict, w.reason FROM public.ledger_writable($1, $2, $3, $4) AS w', [chain, name, seenMs, unsealedMs]);
  return r as { verdict: string; reason: string };
}
