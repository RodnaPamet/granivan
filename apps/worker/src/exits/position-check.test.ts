// The worker's position check (Step 1g2 items 1, 3, 4; §6.4.5; G3, G38, G48) on real Postgres,
// as worker_paper. The structures come from the Executor's latest `reconciliation` row (written
// here as executor_paper); a due exit is one ExitIntent row per structure, rule and New York
// day, which executor_paper reads back and checks: its schema, its hash, the open legs
// reversed and CLOSE, the reconciled open quantity. Accounts toexit-w1 to toexit-w3.
//
// - BEFORE_EXPIRY from 15:30 ET on the trading day before the expiry, not before; once a day;
// - the generated table's 2026 SPY ex-dividend rows: BEFORE_EX_DIVIDEND before 2026-12-18; a
//   structure whose life reaches past 2026-12-31 (no 2027 row): RULE_NOT_COVERED, due now,
//   paged once;
// - a structure still open on its expiry day pages EXIT_OPEN_ON_EXPIRY_DAY at each check on a
//   half hour (every 30 minutes) and at no other; a CLOSED structure is never touched.
import path from 'node:path';
import { CalendarDate, InMemoryMetrics, Instant, canonicalJsonText, createLogger, exitIntentHash, parseJson, systemClock, type SessionTableReader } from '@granivan/core';
import { ExitIntent } from '@granivan/core/schemas/executor.ts';
import { ExitIntentRepository, ReconcilerRepository, type AccountId } from '@granivan/db';
import { dbClientAs } from '../../../../tests/helpers/db/harness.ts';
import { SKELETON_PARAMETERS_FILE } from '../../../../tests/helpers/cycle.ts';
import { REPO_ROOT } from '../../../../tests/helpers/repo-files.ts';
import { accountIdOf } from '../observer/reconciled.ts';
import { sessionTableFromFile } from '../observer/session-table-source.ts';
import type { JobContext } from '../queue/job-classes.ts';
import { EXPIRY_DAY_PAGE_MINUTES, positionCheck } from './position-check.ts';

jest.setTimeout(60_000);

const generated = sessionTableFromFile(path.join(REPO_ROOT, 'py/quant/calendar/session-table.json'));
/** The generated table with an SPY ex-dividend table that covers 2026 and 2027 and holds no date. */
const covered: SessionTableReader = {
  ...generated,
  session: (d) => generated.session(d),
  exDividendDates: (u, from, to) => (u === 'SPY' ? { kind: 'COVERED', coveredFrom: CalendarDate.parse('2026-01-01'), coveredTo: CalendarDate.parse('2027-12-31'), dates: [] } : generated.exDividendDates(u, from, to)),
};

const contract = (strike: string, expiry = '2026-12-18') => ({
  broker_ids: { ibkr: `c-${strike}-${expiry}` },
  expiry,
  multiplier: { amount: '100', currency: 'USD' },
  right: 'PUT',
  root: 'SPY',
  settlement: 'PHYSICAL',
  settlement_time: 'PM',
  strike: { currency: 'USD', price: strike },
  style: 'AMERICAN',
  tick_table: { effective_from: '2026-01-01', name: 'penny-pilot' },
  underlying: 'SPY',
});
const openLegs = (expiry = '2026-12-18') => [
  { contract: contract('575.000', expiry), side: 'SELL', ratio: 1 },
  { contract: contract('570.000', expiry), side: 'BUY', ratio: 1 },
];

interface Paged {
  readonly level: string;
  readonly code: string | null;
}

async function idOf(alias: string): Promise<AccountId> {
  const db = dbClientAs('worker', 'paper');
  try {
    return await db.transaction((tx) => accountIdOf(tx, alias, 'paper'));
  } finally {
    await db.close();
  }
}

/** The Executor's reconciliation: each structure as the Reconciler attributed it. */
async function reconciled(accountId: AccountId, structures: { id: string; status: string; quantity: string; expiry?: string }[]): Promise<void> {
  const db = dbClientAs('executor', 'paper');
  try {
    const body = canonicalJsonText({
      structures: structures.map((s) => ({ structure_id: s.id, status: s.status, open_legs: s.status === 'CLOSED' ? [] : openLegs(s.expiry), open_quantity: s.status === 'CLOSED' ? '0' : s.quantity })),
    });
    await db.transaction((tx) => ReconcilerRepository.recordReconciliation(tx, accountId, 'TIMER', 'MATCHED', body));
  } finally {
    await db.close();
  }
}

/** One position check at `at` on New York day `day`, in a worker_paper transaction, as market-tick runs it. */
async function check(alias: string, table: SessionTableReader, day: string, at: string, logged: Paged[]) {
  const db = dbClientAs('worker', 'paper');
  try {
    const lookup = table.session(CalendarDate.parse(day));
    if (lookup.kind !== 'OPEN') throw new Error(`${day} is not a session`);
    return await db.transaction(async (tx) => {
      const log = createLogger({
        clock: systemClock,
        sink: { write: (line: string) => logged.push(JSON.parse(line) as Paged) },
        process: 'worker-paper',
        binding: 'paper',
        level: 'debug',
        metrics: new InMemoryMetrics({}),
      });
      const ctx = { tx, log, cycle: { binding: 'paper', accountAlias: alias, parametersFile: SKELETON_PARAMETERS_FILE, sessionTable: () => table } } as unknown as JobContext;
      return positionCheck(ctx, lookup.day, Instant.parse(at));
    });
  } finally {
    await db.close();
  }
}

/** The intents as the Executor reads them. */
async function intents(accountId: AccountId) {
  const db = dbClientAs('executor', 'paper');
  try {
    return (await db.transaction((tx) => ExitIntentRepository.live(tx, accountId))).rows;
  } finally {
    await db.close();
  }
}

const pagesOf = (logged: Paged[], code: string) => logged.filter((l) => l.level === 'page' && l.code === code).length;

test('BEFORE_EXPIRY from 15:30 ET on the day before the expiry, once a day: the open legs reversed and CLOSE, the reconciled open quantity', async () => {
  const accountId = await idOf('toexit-w1');
  await reconciled(accountId, [
    { id: 'w1-open', status: 'OPEN', quantity: '2' },
    { id: 'w1-closed', status: 'CLOSED', quantity: '0' },
  ]);
  const logged: Paged[] = [];
  expect((await check('toexit-w1', covered, '2026-12-17', '2026-12-17T20:25:00.000000Z', logged)).emitted).toEqual([]);
  expect(await intents(accountId)).toEqual([]);
  const due = await check('toexit-w1', covered, '2026-12-17', '2026-12-17T20:30:00.000000Z', logged);
  expect(due.emitted).toEqual([{ structureId: 'w1-open', rule: 'BEFORE_EXPIRY', created: true }]);
  expect((await check('toexit-w1', covered, '2026-12-17', '2026-12-17T20:35:00.000000Z', logged)).emitted).toEqual([{ structureId: 'w1-open', rule: 'BEFORE_EXPIRY', created: false }]);
  const rows = await intents(accountId);
  expect(rows.map((r) => [r.structureId, r.rule, r.ruleDay])).toEqual([['w1-open', 'BEFORE_EXPIRY', '2026-12-17']]);
  const body = ExitIntent.parse(parseJson(rows[0]?.body ?? ''));
  expect(exitIntentHash(body)).toBe(rows[0]?.intentHash);
  expect(body).toMatchObject({ account_alias: 'toexit-w1', binding: 'paper', reason: 'TIME', quantity: '2', price_policy: 'EXIT_LADDER', origin: 'rules' });
  expect(body.legs.map((l) => [l.contract.strike.price, l.side, l.position_intent])).toEqual([
    ['575.000', 'BUY', 'CLOSE'],
    ['570.000', 'SELL', 'CLOSE'],
  ]);
  expect(pagesOf(logged, 'EXIT_RULE_NOT_COVERED')).toBe(0);
});

test("the generated table's 2026 SPY ex-dividend rows read COVERED; a life past 2026-12-31 reads RULE_NOT_COVERED, due at once, paged once", async () => {
  const accountId = await idOf('toexit-w2');
  await reconciled(accountId, [
    // Expires 2026-12-24: the ex-date 2026-12-18 lies in its life, covered by the 2026 rows.
    { id: 'w2-exdiv', status: 'OPEN', quantity: '1', expiry: '2026-12-24' },
    // Expires 2027-01-15: its life reaches 2027, which has no ex-dividend row yet.
    { id: 'w2-2027', status: 'OPEN', quantity: '1', expiry: '2027-01-15' },
  ]);
  const logged: Paged[] = [];
  const first = await check('toexit-w2', generated, '2026-12-17', '2026-12-17T20:25:00.000000Z', logged);
  expect(first.emitted).toEqual([{ structureId: 'w2-2027', rule: 'RULE_NOT_COVERED', created: true }]);
  const due = await check('toexit-w2', generated, '2026-12-17', '2026-12-17T20:30:00.000000Z', logged);
  expect(due.emitted).toEqual([
    { structureId: 'w2-exdiv', rule: 'BEFORE_EX_DIVIDEND', created: true },
    { structureId: 'w2-2027', rule: 'RULE_NOT_COVERED', created: false },
  ]);
  expect(pagesOf(logged, 'EXIT_RULE_NOT_COVERED')).toBe(1);
  expect((await intents(accountId)).map((r) => [r.structureId, r.rule]).sort()).toEqual([
    ['w2-2027', 'RULE_NOT_COVERED'],
    ['w2-exdiv', 'BEFORE_EX_DIVIDEND'],
  ]);
});

test('a structure still open on its expiry day pages every 30 minutes, at the checks on a half hour only; its EXPIRY_DAY intent is written once', async () => {
  const accountId = await idOf('toexit-w3');
  await reconciled(accountId, [
    { id: 'w3-open', status: 'OPEN', quantity: '1' },
    { id: 'w3-closed', status: 'CLOSED', quantity: '0' },
  ]);
  const logged: Paged[] = [];
  const at = ['14:30', '14:35', '14:40', '14:55', '15:00', '15:05', '15:30', '21:15'];
  const pages: string[] = [];
  for (const t of at) {
    const before = pagesOf(logged, 'EXIT_OPEN_ON_EXPIRY_DAY');
    await check('toexit-w3', covered, '2026-12-18', `2026-12-18T${t}:00.000000Z`, logged);
    if (pagesOf(logged, 'EXIT_OPEN_ON_EXPIRY_DAY') > before) pages.push(t);
  }
  expect(EXPIRY_DAY_PAGE_MINUTES).toBe(30);
  expect(pages).toEqual(['14:30', '15:00', '15:30']);
  expect((await intents(accountId)).map((r) => [r.structureId, r.rule])).toEqual([['w3-open', 'EXPIRY_DAY']]);
});
