// The skeleton cycle through the queue (Step 1c; G13, G18, G25, G45, G46), as worker_paper on
// a harness clone, with the fake broker's alpaca personality seeded with the dev stack's
// recorded day and py/quant running on loopback:
// - one cycle seals one `analyzer.proposal` of origin rules on the account chain, with every
//   model slot OFF and ABSENT, and payload_refs naming the ALPACA_MSA bytes it stored;
// - a missing input (reconciled records, chain, session table) fails the job for good with
//   its reason code, and nothing of it is written: no record, no blob.
import { randomUUID } from 'node:crypto';
import { GranivanError, InMemoryMetrics, InMemoryTracer, canonicalJsonText, createLogger, parseJson, systemClock, type Clock } from '@granivan/core';
import { Proposal } from '@granivan/core/schemas/analyzer.ts';
import { AccountRepository, ReconciledStateRepository, type AccountId, type DbClient } from '@granivan/db';
import { connectAs, dbClientAs } from '../../../../../tests/helpers/db/harness.ts';
import { IN_SESSION, SKELETON_PARAMETERS_FILE, devReconciledBody, devDay, devSessionTable, startQuant, stubMarketData, type QuantChild } from '../../../../../tests/helpers/cycle.ts';
import { startFakeBroker, type FakeBroker } from '../../../../../tests/helpers/fake-broker.ts';
import { queueAs, TEST_POLICY, type TestQueue } from '../../../../../tests/helpers/queue.ts';
import { httpQuant } from '../../analyzer/quant-client.ts';
import { OBSERVER_MARKET_DATA_TOOLS, marketDataSession, type MarketDataConnector } from '../../observer/market-data.ts';
import type { RunDeps } from '../deps.ts';
import { enqueue } from '../enqueue.ts';
import { JOB_HANDLER_REGISTRY } from '../job-classes.ts';
import type { ClaimedJob } from '../pgboss-adapter.ts';
import { runJob, type RunOutcome } from '../run-job.ts';
import type { CycleServices } from './skeleton-cycle.ts';

jest.setTimeout(120_000);

const JOB = 'skeleton-cycle';
const TRACE = { traceId: '0af7651916cd43dd8448eb211c80319c', spanId: 'b7ad6b7169203331' };
const FEE_ROW = { venue: 'ibkr', source: 'IB-36', per_contract: { amount: '0.65', currency: 'USD' }, per_order_minimum: { amount: '1.00', currency: 'USD' } } as const;
const clock: Clock = { now: () => IN_SESSION, monotonicNs: () => systemClock.monotonicNs() };

let fake: FakeBroker;
let quant: QuantChild;

beforeAll(async () => {
  [fake, quant] = await Promise.all([startFakeBroker({ personality: 'alpaca', needed: OBSERVER_MARKET_DATA_TOOLS }), startQuant()]);
  await fake.control('fake/seed', devDay()['seed'] as Record<string, unknown>);
});
afterAll(async () => {
  await Promise.all([fake.close(), quant.close()]);
});

/** The fake's one connection, never closed by a cycle (afterAll closes it). */
const fakeMarketData: MarketDataConnector = () => Promise.resolve({ ...marketDataSession(fake.client), close: () => Promise.resolve() });

const services = (alias: string, over: Partial<CycleServices> = {}): CycleServices => ({
  binding: 'paper',
  accountAlias: alias,
  parametersFile: SKELETON_PARAMETERS_FILE,
  feeRow: FEE_ROW,
  sessionTable: () => devSessionTable(),
  marketData: fakeMarketData,
  quant: (signal) => httpQuant({ host: '127.0.0.1', port: quant.port, deadlineMs: 10_000 }, signal),
  ...over,
});

interface Rig {
  readonly q: TestQueue;
  readonly db: DbClient;
  readonly deps: RunDeps;
}

async function rig(cycle: CycleServices): Promise<Rig> {
  const q = queueAs('paper');
  const db = dbClientAs('worker', 'paper', undefined, { poolSize: 2 });
  const metrics = new InMemoryMetrics({ job: [JOB] });
  const log = createLogger({ clock: systemClock, sink: { write: () => undefined }, process: 'worker-paper', binding: 'paper', level: 'debug', metrics });
  await q.client.start();
  await q.client.ensureQueue(JOB, TEST_POLICY);
  const deps: RunDeps = {
    client: q.client,
    registry: { [JOB]: JOB_HANDLER_REGISTRY[JOB] },
    policies: { [JOB]: TEST_POLICY },
    log,
    metrics,
    tracer: new InMemoryTracer(systemClock),
    db,
    clock,
    processName: 'worker-paper',
    binding: 'paper',
    transactionTimeoutMs: 30_000,
    ledgerLockTimeoutMs: 5_000,
    signal: new AbortController().signal,
    cycle,
  };
  return { q, db, deps };
}

async function runCycle(cycle: CycleServices): Promise<{ outcome: RunOutcome } | { error: string }> {
  const r = await rig(cycle);
  try {
    await r.db.transaction((tx) => enqueue(tx, r.deps, JOB, {}, { idempotencyKey: `test-cycle:${randomUUID()}`, trace: TRACE }));
    const result = await new Promise<{ outcome: RunOutcome } | { error: string }>((resolve) => {
      void r.q.client.work(JOB, TEST_POLICY, async (job: ClaimedJob) => {
        try {
          resolve({ outcome: await runJob(r.deps, job) });
        } catch (err) {
          resolve({ error: (err as Error).message });
          throw err;
        }
      });
    });
    await r.q.client.offWork(JOB);
    return result;
  } finally {
    await r.q.stop();
    await r.db.close();
  }
}

async function sql<T extends Record<string, unknown>>(text: string, values: unknown[] = []): Promise<T[]> {
  const c = await connectAs('worker', 'paper');
  try {
    return await c.query<T>(text, values);
  } finally {
    await c.close();
  }
}

async function accountOf(alias: string): Promise<AccountId> {
  const db = dbClientAs('worker', 'paper');
  try {
    const found = (await db.transaction((tx) => AccountRepository.listVisible(tx))).find((a) => a.alias === alias);
    if (found === undefined) throw new Error(`no fixture account ${alias}`);
    return found.accountId;
  } finally {
    await db.close();
  }
}

async function seedReconciled(accountId: AccountId): Promise<void> {
  const db = dbClientAs('executor', 'paper');
  try {
    await db.transaction((tx) => ReconciledStateRepository.append(tx, { stateId: randomUUID(), accountId, body: parseJson(canonicalJsonText(devReconciledBody())) as never }));
  } finally {
    await db.close();
  }
}

const proposalsOn = (chain: string) =>
  sql<{ payload: string; payload_refs: string }>(`SELECT payload, payload_refs FROM public.ledger_record WHERE chain_id = $1 AND type = 'analyzer.proposal' ORDER BY seq`, [chain]);
const blobCount = async () => Number((await sql<{ n: string }>('SELECT count(*)::text AS n FROM public.vendor_blob'))[0]?.n);

test('one cycle seals one Proposal of origin rules, every slot OFF and ABSENT, naming the bytes it stored', async () => {
  const account = await accountOf('fixture-1');
  await seedReconciled(account);
  expect(await runCycle(services('fixture-1'))).toEqual({ outcome: 'done' });
  const records = await proposalsOn(account);
  expect(records).toHaveLength(1);
  const p = Proposal.parse(parseJson((records[0] as { payload: string }).payload));
  expect(p.origin).toBe('rules');
  expect(p.selected).toEqual({ candidate_id: p.rules_choice.candidate_id, no_trade_reason: null });
  expect([p.selected_structure, p.selected_expiry, p.selected_short_strike, p.selected_long_strike, p.quantity]).toEqual(['PUT_CREDIT_VERTICAL', '2026-12-18', '575.000', '570.000', '1']);
  expect(p.model_choices.length).toBe(8);
  expect(p.model_choices.every((m) => m.authority === 'OFF' && m.answer === 'ABSENT')).toBe(true);
  expect(p.plumbing_only).toBe(true);
  const refs = parseJson((records[0] as { payload_refs: string }).payload_refs) as { sha256: string; licence: string }[];
  // The 2026-12-18 chain, the SPY quote, the snapshot and the candidate set.
  expect(refs).toHaveLength(4);
  expect(refs.every((r) => r.licence === 'ALPACA_MSA')).toBe(true);
  const stored = await sql<{ sha256: string }>('SELECT sha256 FROM public.vendor_blob WHERE sha256 = ANY($1::text[])', [refs.map((r) => r.sha256)]);
  expect(stored).toHaveLength(4);
});

test('an account with no reconciled records fails the cycle SNAPSHOT_INPUT_MISSING and writes nothing', async () => {
  const account = await accountOf('fixture-2');
  const before = await blobCount();
  expect(await runCycle(services('fixture-2'))).toEqual({ error: 'SNAPSHOT_INPUT_MISSING' });
  expect(await proposalsOn(account)).toEqual([]);
  expect(await blobCount()).toBe(before);
});

test('a missing chain fails the cycle SNAPSHOT_INPUT_MISSING and writes nothing', async () => {
  const account = await accountOf('fixture-3');
  await seedReconciled(account);
  const before = await blobCount();
  const missing = stubMarketData({ chain: () => Promise.reject(new GranivanError('SNAPSHOT_INPUT_MISSING', 'the 2026-12-18 chain: the service answered no entry')) });
  expect(await runCycle(services('fixture-3', { marketData: () => Promise.resolve(missing.session) }))).toEqual({ error: 'SNAPSHOT_INPUT_MISSING' });
  expect(await proposalsOn(account)).toEqual([]);
  expect(await blobCount()).toBe(before);
});

test('no session table (paper and live until Step 1g0) fails the cycle SNAPSHOT_INPUT_MISSING', async () => {
  const account = await accountOf('fixture-4');
  await seedReconciled(account);
  expect(await runCycle(services('fixture-4', { sessionTable: () => null }))).toEqual({ error: 'SNAPSHOT_INPUT_MISSING' });
  expect(await proposalsOn(account)).toEqual([]);
});

test('a parameter file that cannot be read fails the cycle at admission, STRATEGY_PARAMETERS_INVALID', async () => {
  const account = await accountOf('fixture-5');
  await seedReconciled(account);
  const other = SKELETON_PARAMETERS_FILE.replace('spy_skeleton.json', 'absent.json');
  expect(await runCycle(services('fixture-5', { parametersFile: other }))).toEqual({ error: 'STRATEGY_PARAMETERS_INVALID' });
  expect(await proposalsOn(account)).toEqual([]);
});
