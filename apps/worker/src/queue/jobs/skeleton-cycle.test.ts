// The skeleton cycle through the queue (Step 1c; G13, G18, G25, G45, G46), as worker_paper on
// a harness clone, with the fake broker's alpaca personality seeded with the dev stack's
// recorded day and py/quant running on loopback:
// - one cycle seals one `analyzer.proposal` of origin rules on the account chain, with every
//   model slot OFF and ABSENT, and payload_refs naming the ALPACA_MSA bytes it stored;
// - Step 1f: every cycle seals a `recorder.cycle` record (PROPOSED, NO_TRADE or REFUSED, G26);
//   a refusal of the cycle (reconciled records, chain, session table, parameter file) is
//   recorded with its code, its stage and the inputs read up to it, and seals no Proposal;
//   a failure that is not a refusal still rolls the whole job back;
// - Step 1g0: a day the session table does not cover (no table, the entry date or a day of the
//   expiry window outside it) is a recorded refusal CALENDAR_NOT_COVERED that holds the
//   account REDUCING with that code in the same transaction.
import { randomUUID } from 'node:crypto';
import { GranivanError, InMemoryMetrics, InMemoryTracer, canonicalJsonText, createLogger, parseJson, sessionTableFromDocument, systemClock, tradingStateOf, type Clock } from '@granivan/core';
import { Proposal } from '@granivan/core/schemas/analyzer.ts';
import { CycleRecord } from '@granivan/core/schemas/recorder.ts';
import { AccountRepository, ReconciledStateRepository, type AccountId, type DbClient } from '@granivan/db';
import { connectAs, dbClientAs } from '../../../../../tests/helpers/db/harness.ts';
import { IN_SESSION, SKELETON_PARAMETERS_FILE, devChain, devReconciledBody, devDay, devSessionTable, startQuant, stubMarketData, type QuantChild } from '../../../../../tests/helpers/cycle.ts';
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
  marketHours: () => Promise.reject(new Error('the cycle reads no market hours')),
  quant: (signal) => httpQuant({ host: '127.0.0.1', port: quant.port, deadlineMs: 10_000 }, signal),
  ...over,
});

interface Rig {
  readonly q: TestQueue;
  readonly db: DbClient;
  readonly deps: RunDeps;
}

async function rig(cycle: CycleServices, at: Clock = clock): Promise<Rig> {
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
    clock: at,
    processName: 'worker-paper',
    binding: 'paper',
    transactionTimeoutMs: 30_000,
    ledgerLockTimeoutMs: 5_000,
    signal: new AbortController().signal,
    cycle,
  };
  return { q, db, deps };
}

async function runCycle(cycle: CycleServices, at: Clock = clock): Promise<{ outcome: RunOutcome } | { error: string }> {
  const r = await rig(cycle, at);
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

const cyclesOn = (chain: string) =>
  sql<{ seq: string; payload: string; payload_refs: string }>(`SELECT seq::text AS seq, payload, payload_refs FROM public.ledger_record WHERE chain_id = $1 AND type = 'recorder.cycle' ORDER BY seq`, [chain]);
const cycleOf = (row: { payload: string } | undefined): CycleRecord => CycleRecord.parse(parseJson((row as { payload: string }).payload));

test('the cycle record follows its Proposal in the same transaction: PROPOSED, its inputs by hash, the reconciled records inline (Step 1f)', async () => {
  const account = await accountOf('record-01');
  await seedReconciled(account);
  expect(await runCycle(services('record-01'))).toEqual({ outcome: 'done' });
  const [proposal] = await sql<{ seq: string; record_hash: string; payload: string }>(
    `SELECT seq::text AS seq, record_hash, payload FROM public.ledger_record WHERE chain_id = $1 AND type = 'analyzer.proposal'`,
    [account],
  );
  const rows = await cyclesOn(account);
  expect(rows).toHaveLength(1);
  const c = cycleOf(rows[0]);
  expect(BigInt((rows[0] as { seq: string }).seq)).toBe(BigInt((proposal as { seq: string }).seq) + 1n);
  expect(c.outcome).toBe('PROPOSED');
  expect(c.refusal).toEqual({ status: 'ABSENT' });
  expect(c.origin).toBe('rules');
  expect(c.proposal).toEqual({ status: 'PRESENT', seq: (proposal as { seq: string }).seq, record_hash: (proposal as { record_hash: string }).record_hash });
  const p = Proposal.parse(parseJson((proposal as { payload: string }).payload));
  expect(c.cycle_id).toBe(p.cycle.job_id);
  expect(c.admitted_at).toBe(IN_SESSION.toString());
  expect(c.snapshot_id).toBe(p.references.snapshot_id);
  expect(c.candidate_set_id).toBe(p.references.candidate_set_id);
  expect(c.market_reads.map((r) => [r.tool, r.expiry])).toEqual([
    ['get_option_chain', '2026-12-18'],
    ['get_quotes', null],
  ]);
  expect(c.reconciled.status === 'PRESENT' ? c.reconciled.body : null).toEqual(devReconciledBody());
  expect(c.quant_answer.status === 'PRESENT' ? c.quant_answer.http_status : null).toBe(200);
  // Every byte string by hash: the session table PUBLIC, the rest ALPACA_MSA; none inline.
  const refs = parseJson((rows[0] as { payload_refs: string }).payload_refs) as { sha256: string; licence: string }[];
  expect(refs.filter((r) => r.licence === 'PUBLIC').map((r) => r.sha256)).toEqual([c.session_table.status === 'PRESENT' ? c.session_table.sha256 : null]);
  expect(refs.filter((r) => r.licence === 'ALPACA_MSA').map((r) => r.sha256).sort()).toEqual(
    [...c.market_reads.map((r) => r.sha256), c.snapshot_sha256, c.quant_answer.status === 'PRESENT' ? c.quant_answer.sha256 : null].sort(),
  );
  expect(refs.every((r) => r.licence === 'PUBLIC' || r.licence === 'ALPACA_MSA')).toBe(true);
});

test('a NO_TRADE cycle (every candidate DELTA_MISSING) seals its Proposal and a NO_TRADE cycle record (G26)', async () => {
  const account = await accountOf('record-02');
  await seedReconciled(account);
  const noDelta = stubMarketData({
    chain: (_u, expiry) => {
      const c = devChain(expiry);
      const v = { ...c, entries: c.entries.map((e) => ({ ...e, delta: null })) } as typeof c;
      return Promise.resolve({ value: v, bytes: new TextEncoder().encode(canonicalJsonText(v)) });
    },
  });
  expect(await runCycle(services('record-02', { marketData: () => Promise.resolve(noDelta.session) }))).toEqual({ outcome: 'done' });
  const p = Proposal.parse(parseJson(((await proposalsOn(account))[0] as { payload: string }).payload));
  expect(p.selected).toEqual({ candidate_id: null, no_trade_reason: 'NO_CANDIDATE' });
  const c = cycleOf((await cyclesOn(account))[0]);
  expect([c.outcome, c.origin, c.refusal]).toEqual(['NO_TRADE', 'rules', { status: 'ABSENT' }]);
  expect(c.proposal.status).toBe('PRESENT');
});

test('an account with no reconciled records is a recorded refusal: no Proposal, a REFUSED cycle record at RECORDS (G26)', async () => {
  const account = await accountOf('stale-1');
  expect(await runCycle(services('stale-1'))).toEqual({ outcome: 'refused_recorded' });
  expect(await proposalsOn(account)).toEqual([]);
  const c = cycleOf((await cyclesOn(account))[0]);
  expect([c.outcome, c.refusal, c.origin, c.proposal]).toEqual(['REFUSED', { status: 'PRESENT', code: 'SNAPSHOT_INPUT_MISSING', stage: 'RECORDS' }, null, { status: 'ABSENT' }]);
  expect(c.strategy.status).toBe('PRESENT');
  expect(c.session_table.status).toBe('PRESENT');
  expect([c.reconciled, c.snapshot_id, c.market_reads]).toEqual([{ status: 'ABSENT' }, null, []]);
  // Step 1g (§5.5): stale or unavailable decision data holds DATA_STALE, REDUCING.
  expect(await heldOn(account)).toEqual([{ code: 'DATA_STALE', scope: 'ACCOUNT', held_by: 'worker_paper' }]);
});

test('a missing chain is a recorded refusal at MARKET_DATA, with the records read before it', async () => {
  const account = await accountOf('stale-2');
  await seedReconciled(account);
  const missing = stubMarketData({ chain: () => Promise.reject(new GranivanError('SNAPSHOT_INPUT_MISSING', 'the 2026-12-18 chain: the service answered no entry')) });
  expect(await runCycle(services('stale-2', { marketData: () => Promise.resolve(missing.session) }))).toEqual({ outcome: 'refused_recorded' });
  expect(await proposalsOn(account)).toEqual([]);
  const c = cycleOf((await cyclesOn(account))[0]);
  expect(c.refusal).toEqual({ status: 'PRESENT', code: 'SNAPSHOT_INPUT_MISSING', stage: 'MARKET_DATA' });
  expect(c.reconciled.status === 'PRESENT' ? c.reconciled.body : null).toEqual(devReconciledBody());
  const held = await heldOn(account);
  expect(held).toEqual([{ code: 'DATA_STALE', scope: 'ACCOUNT', held_by: 'worker_paper' }]);
  expect(tradingStateOf({ ok: true, held: held.map((h) => ({ code: h.code, scope: 'ACCOUNT' as const, structureId: null })) }).state).toBe('REDUCING');
});

/** The account's held triggers, read as executor (the role that clears them). */
async function heldOn(accountId: AccountId): Promise<{ code: string; scope: string; held_by: string }[]> {
  const c = await connectAs('executor', 'paper');
  try {
    return await c.query('SELECT code, scope, held_by FROM public.trading_trigger WHERE account_id = $1 AND cleared_at IS NULL ORDER BY held_at', [accountId]);
  } finally {
    await c.close();
  }
}

test('no session table is a recorded refusal at SESSION, CALENDAR_NOT_COVERED, and holds the account REDUCING (Step 1g0 item 4)', async () => {
  const account = await accountOf('hold-1');
  await seedReconciled(account);
  expect(await heldOn(account)).toEqual([]);
  expect(await runCycle(services('hold-1', { sessionTable: () => null }))).toEqual({ outcome: 'refused_recorded' });
  expect(await proposalsOn(account)).toEqual([]);
  const c = cycleOf((await cyclesOn(account))[0]);
  expect([c.refusal, c.session_table]).toEqual([{ status: 'PRESENT', code: 'CALENDAR_NOT_COVERED', stage: 'SESSION' }, { status: 'ABSENT' }]);
  const held = await heldOn(account);
  expect(held).toEqual([{ code: 'CALENDAR_NOT_COVERED', scope: 'ACCOUNT', held_by: 'worker_paper' }]);
  expect(tradingStateOf({ ok: true, held: held.map((h) => ({ code: h.code, scope: 'ACCOUNT' as const, structureId: null })) }).state).toBe('REDUCING');
});

test('a table that ends inside the expiry window is CALENDAR_NOT_COVERED, never a guess that the days beyond it hold no expiry', async () => {
  const account = await accountOf('hold-2');
  await seedReconciled(account);
  // The dev day's table cut at 2026-12-18: the window (entry + 2 to entry + 7 days) runs to 2026-12-21.
  const doc = parseJson(canonicalJsonText(devDay()['session_table'] as never)) as { covered_to: string; sessions: { date: string }[]; ex_dividend: { covered_to: string; dates: { date: string }[] }[] };
  doc.covered_to = '2026-12-18';
  doc.sessions = doc.sessions.filter((r) => r.date <= '2026-12-18');
  for (const t of doc.ex_dividend) {
    t.covered_to = '2026-12-18';
    t.dates = t.dates.filter((d) => d.date <= '2026-12-18');
  }
  const cut = sessionTableFromDocument(doc);
  expect(await runCycle(services('hold-2', { sessionTable: () => cut }))).toEqual({ outcome: 'refused_recorded' });
  expect(await proposalsOn(account)).toEqual([]);
  const c = cycleOf((await cyclesOn(account))[0]);
  expect(c.refusal).toEqual({ status: 'PRESENT', code: 'CALENDAR_NOT_COVERED', stage: 'SESSION' });
  expect(await heldOn(account)).toEqual([{ code: 'CALENDAR_NOT_COVERED', scope: 'ACCOUNT', held_by: 'worker_paper' }]);
  // The next day's cycle is refused the same way and recorded, and the hold is not repeated
  // (the owner's ruling of 2026-12-22: the worker places a code only when none is held).
  const nextDay: Clock = { now: () => IN_SESSION.plusMicros(86_400_000_000n), monotonicNs: () => systemClock.monotonicNs() };
  expect(await runCycle(services('hold-2', { sessionTable: () => cut }), nextDay)).toEqual({ outcome: 'refused_recorded' });
  expect((await cyclesOn(account)).length).toBe(2);
  expect(await heldOn(account)).toEqual([{ code: 'CALENDAR_NOT_COVERED', scope: 'ACCOUNT', held_by: 'worker_paper' }]);
});

test('a closed day is SESSION_NOT_OPEN and holds nothing: only an uncovered day holds', async () => {
  const account = await accountOf('fixture-4');
  await seedReconciled(account);
  // 2026-12-19, a Saturday inside the dev day's table.
  const saturday: Clock = { now: () => IN_SESSION.plusMicros(5n * 86_400_000_000n), monotonicNs: () => systemClock.monotonicNs() };
  expect(await runCycle(services('fixture-4'), saturday)).toEqual({ outcome: 'refused_recorded' });
  const c = cycleOf((await cyclesOn(account))[0]);
  expect(c.refusal).toEqual({ status: 'PRESENT', code: 'SESSION_NOT_OPEN', stage: 'SESSION' });
  expect(await heldOn(account)).toEqual([]);
});

test('a parameter file that cannot be read is a recorded refusal at admission, STRATEGY_PARAMETERS_INVALID', async () => {
  const account = await accountOf('fixture-5');
  await seedReconciled(account);
  const other = SKELETON_PARAMETERS_FILE.replace('spy_skeleton.json', 'absent.json');
  expect(await runCycle(services('fixture-5', { parametersFile: other }))).toEqual({ outcome: 'refused_recorded' });
  expect(await proposalsOn(account)).toEqual([]);
  // Refused before the account was looked up: the binding's system chain carries it.
  const rows = await sql<{ payload: string }>(`SELECT payload FROM public.ledger_record WHERE chain_id = 'system' AND type = 'recorder.cycle' ORDER BY seq`);
  const mine = rows.map((r) => cycleOf(r)).filter((c) => c.account_alias === 'fixture-5');
  expect(mine).toHaveLength(1);
  expect([mine[0]?.refusal, mine[0]?.strategy]).toEqual([{ status: 'PRESENT', code: 'STRATEGY_PARAMETERS_INVALID', stage: 'ADMISSION' }, { status: 'ABSENT' }]);
});

test('a failure that is not a refusal of the cycle (an uncoded error) still fails the job and writes nothing', async () => {
  const account = await accountOf('record-03');
  await seedReconciled(account);
  const before = await blobCount();
  const broken = stubMarketData({ chain: () => Promise.reject(new Error('a bug')) });
  expect(await runCycle(services('record-03', { marketData: () => Promise.resolve(broken.session) }))).toEqual({ error: 'JOB_HANDLER_FAILED' });
  expect(await proposalsOn(account)).toEqual([]);
  expect(await cyclesOn(account)).toEqual([]);
  expect(await blobCount()).toBe(before);
});
