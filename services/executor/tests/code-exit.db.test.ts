// The code exits on real Postgres and the fake broker (Step 1g2 items 2 and 5 to 9; §4.7,
// §5.4, §6.4.5; G5, G6, G8, G11, G38, G48). One account and one fake broker per test, as the
// Reconciler's tests: a run compares the account's whole journal with everything the broker
// holds. The worker's ExitIntent is written as worker_paper does (core closingExitIntent into
// exit_intent); the Executor polls it on each pass.
//
// - the profit-take: placed once after the fill is reconciled, and placed again after the
//   Executor dies between reserving it and sending it;
// - a code exit cancels the resting profit-take, waits for the broker's cancel confirmation
//   and a reconciliation after it, then sends one combination at the mid;
// - a profit-take filled during its cancel ends the exit flat, with nothing more sent;
// - a profit-take partly filled before its cancel: the exit is the exact remaining quantity;
// - the ladder steps toward the natural, one order at a time, and never pays past the width;
// - no fresh VenueQuote: nothing is sent, EXIT_NO_VENUE_QUOTE pages, the profit-take stays;
// - sent while REDUCING; refused while HALTED or FROZEN; nothing at all while SEND_BLOCKED;
// - the Order Efficiency Ratio's actions per day (IB-17);
// - after every test: at most one working exit per structure, and an OPEN structure with none
//   carries a recorded reason (G38).
import { closingExitIntent, canonicalJsonText, exitIntentHash } from '@granivan/core';
import type { ExitIntent } from '@granivan/core/schemas/executor.ts';
import { ExecutorRepository, ExitIntentRepository, TradingTriggerRepository, type AccountId, type DbClient, type ExitRule, type Tx } from '@granivan/db';
import { connectAs, dbClientAs } from '../../../tests/helpers/db/harness.ts';
import { codeExits, exitOrderEfficiencyCost } from '../src/code-exit.ts';
import { dbClockOf, type ExecutorDeps } from '../src/deps.ts';
import { reconciledFromJournal } from '../src/reconciled.ts';
import { createExecutor, type Executor } from '../src/run.ts';
import { passSession } from '../src/session.ts';
import { CAPS, LONG, RECORDED_FACTS, SHORT, accountOf, depsFor, executorDb, fakeState, issueTicket, quote, sealStandIn, seedDay, startTcpFake, type Harness, type TcpFake } from './fixture.ts';

jest.setTimeout(180_000);

let db: DbClient;
beforeAll(() => {
  db = executorDb();
});
afterAll(async () => {
  await db.close();
});

async function sql<T extends Record<string, unknown>>(text: string, values: unknown[] = []): Promise<T[]> {
  const c = await connectAs('executor', 'paper');
  try {
    return await c.query<T>(text, values);
  } finally {
    await c.close();
  }
}

interface Ctx {
  readonly alias: string;
  readonly accountId: AccountId;
  readonly fake: TcpFake;
}

/** The accounts the tests used: the invariant runs over each after every test. */
const used: AccountId[] = [];
/** Every Executor a test built: each releases the sender lease after the test, whatever happened. */
const executors: Executor[] = [];

async function withCtx(alias: string, body: (c: Ctx) => Promise<void>): Promise<void> {
  const fake = await startTcpFake('ibkr');
  try {
    await seedDay(fake, alias);
    const accountId = await accountOf(alias);
    used.push(accountId);
    await body({ alias, accountId, fake });
  } finally {
    await fake.stop();
  }
}

/** Sends one entry through an Executor that does not reconcile, and fills it. Its client order id is the structure id. */
async function enter(c: Ctx, quantity = '1'): Promise<string> {
  const two = quantity !== '1';
  const issued = await issueTicket(c.alias, c.accountId, await sealStandIn(c.accountId), two ? { edit: (b) => ({ ...b, quantity, max_loss: { amount: '970.00', currency: 'USD' } }) } : {});
  const h = depsFor(db, c.alias, c.fake.port, {}, CAPS(c.alias, two ? { max_loss_per_trade: { amount: '970.00', currency: 'USD' } } : {}));
  const ex = createExecutor(h.deps);
  try {
    const out = (await ex.pass()).entries.find((e) => e.ticketId === issued.ticketId);
    if (out?.kind !== 'SENT') throw new Error(`entry not sent: ${JSON.stringify(out)}`);
    await c.fake.control('fake/emit', { kind: 'fill', client_order_id: out.clientOrderId });
    return out.clientOrderId;
  } finally {
    await ex.release();
  }
}

/** A long-lived Executor that reconciles, with the profit-take facts recorded and a database clock the test moves. */
interface Running {
  readonly h: Harness;
  readonly ex: Executor;
  /** Moves the database clock this Executor reads (the ladder's step and the timer). */
  shift(micros: bigint): void;
  pass(): ReturnType<Executor['pass']>;
}

async function running(c: Ctx, over: Partial<ExecutorDeps> = {}): Promise<Running> {
  let shift = 0n;
  const base = depsFor(db, c.alias, c.fake.port);
  const h = depsFor(db, c.alias, c.fake.port, {
    reconciled: reconciledFromJournal(db),
    reconciler: { ...base.deps.reconciler, runs: true, profitTakeFacts: RECORDED_FACTS },
    dbNow: async (tx: Tx) => (await dbClockOf(tx)).plusMicros(shift),
    ...over,
  });
  const ex = createExecutor(h.deps);
  executors.push(ex);
  return {
    h,
    ex,
    shift: (m) => {
      shift += m;
    },
    pass: () => ex.pass(),
  };
}

/** Writes the worker's ExitIntent for the structure as the position check does (worker_paper). */
async function emit(c: Ctx, sid: string, o: { rule?: ExitRule; quantity?: string; reason?: ExitIntent['reason']; ruleDay?: string } = {}): Promise<ExitIntent> {
  const intent = closingExitIntent({
    binding: 'paper',
    accountAlias: c.alias,
    structureId: sid,
    openLegs: [
      { contract: SHORT() as never, side: 'SELL', ratio: 1 },
      { contract: LONG() as never, side: 'BUY', ratio: 1 },
    ],
    openQuantity: o.quantity ?? '1',
    reason: (o.reason ?? 'TIME') as 'TIME',
  });
  const worker = dbClientAs('worker', 'paper');
  try {
    const created = await worker.transaction((tx) =>
      ExitIntentRepository.emit(tx, c.accountId, { structureId: sid, rule: o.rule ?? 'BEFORE_EXPIRY', ruleDay: o.ruleDay ?? '2026-12-14', intentHash: exitIntentHash(intent), body: canonicalJsonText(intent) }),
    );
    if (!created) throw new Error('the intent was there already');
  } finally {
    await worker.close();
  }
  return intent;
}

const exitsOf = async (c: Ctx, sid: string) => (await db.transaction((tx) => ExecutorRepository.journalOfStructure(tx, c.accountId, sid))).filter((r) => r.intent === 'EXIT');
const brokerOrder = async (c: Ctx, id: string) => (await fakeState(c.fake)).orders.find((o) => o.client_order_id === id);
const events = async (c: Ctx) =>
  sql<{ kind: string; subject: string; oer_actions: number; body: string }>(
    'SELECT e.kind, e.subject, e.oer_actions, e.body FROM public.exit_intent_event e WHERE e.account_id = $1 ORDER BY e.recorded_at, e.event_id',
    [c.accountId],
  );
const kinds = async (c: Ctx) => (await events(c)).map((e) => (e.kind === 'REFUSED' ? `REFUSED ${e.subject}` : e.kind));
const pages = (r: Running, code: string) => r.h.logged.filter((l) => l.level === 'page' && l.code === code).length;
const latestStatus = async (c: Ctx, sid: string) => {
  const row = (await sql<{ body: string }>('SELECT body FROM public.reconciliation WHERE account_id = $1 ORDER BY reconciled_at DESC LIMIT 1', [c.accountId]))[0];
  return (JSON.parse(row?.body ?? '{"structures":[]}') as { structures: { structure_id: string; status: string; open_quantity: string }[] }).structures.find((s) => s.structure_id === sid);
};
const hold = (c: Ctx, code: string, scope: 'ACCOUNT' | 'STRUCTURE', structureId: string | null) =>
  db.transaction((tx) => TradingTriggerRepository.hold(tx, c.accountId, { code, scope, structureId, once: false }));

/** One entry filled, and its profit-take placed by the Reconciler on the Executor's first pass. */
async function enteredWithProfitTake(c: Ctx, r: Running, quantity = '1'): Promise<{ sid: string; profitTake: string }> {
  const sid = await enter(c, quantity);
  const first = await r.pass();
  expect(first.reconciled?.repairs).toEqual([expect.objectContaining({ kind: 'SENT' })]);
  const exits = await exitsOf(c, sid);
  expect(exits).toEqual([expect.objectContaining({ origin: 'reconciler', state: 'ACKNOWLEDGED' })]);
  return { sid, profitTake: exits[0]?.clientOrderId ?? '' };
}

// G38 after every test: at most one working exit per structure; an OPEN structure without one
// carries a recorded reason (a PROFIT_TAKE_MISSING finding, or an event of its live intent).
afterEach(async () => {
  for (const ex of executors.splice(0)) await ex.release().catch(() => undefined);
  for (const accountId of used.splice(0)) {
    const working = await sql<{ structure_id: string; n: number }>(
      "SELECT structure_id, count(*)::int AS n FROM public.order_journal WHERE account_id = $1 AND intent = 'EXIT' AND state IN ('RESERVED','SEND_ATTEMPTED','ACKNOWLEDGED','PARTIALLY_FILLED','MODIFY_ATTEMPTED','MODIFIED','CANCEL_ATTEMPTED','UNKNOWN') GROUP BY structure_id",
      [accountId],
    );
    for (const w of working) expect({ structure: w.structure_id, working: w.n }).toEqual({ structure: w.structure_id, working: 1 });
    const latest = (await sql<{ body: string }>('SELECT body FROM public.reconciliation WHERE account_id = $1 ORDER BY reconciled_at DESC LIMIT 1', [accountId]))[0];
    const open = latest === undefined ? [] : (JSON.parse(latest.body) as { structures: { structure_id: string; status: string }[] }).structures.filter((s) => s.status === 'OPEN');
    for (const s of open) {
      if (working.some((w) => w.structure_id === s.structure_id)) continue;
      const reasons = await sql<{ n: number }>(
        `SELECT (SELECT count(*) FROM public.reconciler_finding f WHERE f.account_id = $1 AND f.kind = 'PROFIT_TAKE_MISSING' AND f.subject = $2)
              + (SELECT count(*) FROM public.exit_intent_event e JOIN public.exit_intent i ON i.account_id = e.account_id AND i.intent_id = e.intent_id WHERE e.account_id = $1 AND i.structure_id = $2) AS n`,
        [accountId, s.structure_id],
      );
      expect({ structure: s.structure_id, recordedReason: Number(reasons[0]?.n ?? 0) > 0 }).toEqual({ structure: s.structure_id, recordedReason: true });
    }
  }
});

describe('the profit-take (items 2, 9)', () => {
  test('placed once after the fill is reconciled: half the credit rounded down, a GTC debit closing every leg; again after a kill between reserving it and sending it', async () => {
    await withCtx('toexit-01', async (c) => {
      const sid = await enter(c);
      // The first Executor dies once the profit-take is reserved, before anything is sent.
      const dying = await running(c, {
        hooks: {
          afterCommit: (state, id) => {
            if (state === 'RESERVED' && id !== sid) throw new Error('killed after RESERVED');
          },
        },
      });
      await expect(dying.pass()).rejects.toThrow('killed after RESERVED');
      await dying.ex.release();
      expect(await exitsOf(c, sid)).toEqual([expect.objectContaining({ origin: 'reconciler', state: 'RESERVED' })]);
      expect((await fakeState(c.fake)).orders.filter((o) => o.client_order_id !== sid)).toEqual([]);
      // A new Executor: the reserved row closes NEVER_SENT, the restart's run places it, once.
      const r = await running(c);
      await r.pass();
      const exits = await exitsOf(c, sid);
      expect(exits.map((e) => e.state)).toEqual(['NEVER_SENT', 'ACKNOWLEDGED']);
      const order = await brokerOrder(c, exits[1]?.clientOrderId ?? '');
      expect(order).toMatchObject({ quantity: '1', net_limit: { currency: 'USD', price: '0.09' }, price_effect: 'DEBIT', time_in_force: 'GTC' });
      expect(order?.legs.map((l) => [l['side'], l['position_intent']])).toEqual([
        ['BUY', 'CLOSE'],
        ['SELL', 'CLOSE'],
      ]);
      r.shift(61_000_000n);
      await r.pass();
      await r.pass();
      expect((await exitsOf(c, sid)).filter((e) => e.state === 'ACKNOWLEDGED')).toHaveLength(1);
      await r.ex.release();
    });
  });
});

describe('a code exit and the resting profit-take (items 6 to 8)', () => {
  test('cancels the profit-take, sends nothing until the broker confirms it and a reconciliation follows, then one combination at the mid; a fill ends it', async () => {
    await withCtx('toexit-02', async (c) => {
      const r = await running(c);
      const { sid, profitTake } = await enteredWithProfitTake(c, r);
      const placed = (await fakeState(c.fake)).placed_count;
      await emit(c, sid);
      // Pass 1: the cancel, journalled first; nothing new sent.
      const p1 = await r.pass();
      expect(p1.codeExits).toEqual([expect.objectContaining({ action: 'CANCEL_REQUESTED' })]);
      expect((await exitsOf(c, sid)).map((e) => e.state)).toEqual(['CANCEL_ATTEMPTED']);
      expect((await fakeState(c.fake)).placed_count).toBe(placed);
      // Pass 2: the cancel confirmed (CANCELLED from the broker's record); it waits for a reconciliation.
      const p2 = await r.pass();
      expect((await exitsOf(c, sid)).map((e) => e.state)).toEqual(['CANCELLED']);
      expect(p2.codeExits).toEqual([expect.objectContaining({ action: 'WAITING' })]);
      expect((await fakeState(c.fake)).placed_count).toBe(placed);
      // Pass 3: reconciled (the Reconciler places no profit-take beside a live code exit), then sent.
      const p3 = await r.pass();
      expect(p3.reconciled).toMatchObject({ ran: true, repairs: [] });
      expect(p3.codeExits).toEqual([expect.objectContaining({ action: 'SENT' })]);
      const exits = await exitsOf(c, sid);
      expect(exits.map((e) => [e.origin, e.state])).toEqual([
        ['reconciler', 'CANCELLED'],
        ['rules', 'ACKNOWLEDGED'],
      ]);
      const order = await brokerOrder(c, exits[1]?.clientOrderId ?? '');
      expect(order).toMatchObject({ quantity: '1', net_limit: { currency: 'USD', price: '0.19' }, price_effect: 'DEBIT', time_in_force: 'DAY' });
      expect(profitTake).not.toBe(exits[1]?.clientOrderId);
      // Filled: once reconciled CLOSED, the intent ends; nothing more is sent.
      await c.fake.control('fake/emit', { kind: 'fill', client_order_id: exits[1]?.clientOrderId ?? '' });
      await r.pass();
      await r.pass();
      expect(await latestStatus(c, sid)).toMatchObject({ status: 'CLOSED' });
      expect(await kinds(c)).toEqual(['CANCEL_REQUESTED', 'SENT', 'ENDED']);
      expect((await fakeState(c.fake)).placed_count).toBe(placed + 1);
      const live = await db.transaction((tx) => ExitIntentRepository.live(tx, c.accountId));
      expect(live.rows).toEqual([]);
      await r.ex.release();
    });
  });

  test('a profit-take filled during its cancel ends the exit flat: nothing more is sent', async () => {
    await withCtx('toexit-03', async (c) => {
      const r = await running(c);
      const { sid } = await enteredWithProfitTake(c, r);
      const placed = (await fakeState(c.fake)).placed_count;
      await c.fake.control('fake/configure', { faults: { late_fill_after_cancel: { after_seconds: 30 } } });
      await emit(c, sid);
      expect((await r.pass()).codeExits).toEqual([expect.objectContaining({ action: 'CANCEL_REQUESTED' })]);
      // The broker answered PENDING_CANCEL: no confirmation, so nothing is sent, however many passes.
      for (let i = 0; i < 3; i++) expect((await r.pass()).codeExits).toEqual([expect.objectContaining({ action: 'WAITING' })]);
      expect((await exitsOf(c, sid)).map((e) => e.state)).toEqual(['CANCEL_ATTEMPTED']);
      expect((await fakeState(c.fake)).placed_count).toBe(placed);
      // The order fills during its cancel.
      await c.fake.control('fake/advance_clock', { seconds: 31 });
      for (let i = 0; i < 3; i++) await r.pass();
      expect((await exitsOf(c, sid)).map((e) => e.state)).toEqual(['FILLED']);
      expect(await latestStatus(c, sid)).toMatchObject({ status: 'CLOSED' });
      expect(await kinds(c)).toEqual(['CANCEL_REQUESTED', 'ENDED']);
      expect((await fakeState(c.fake)).placed_count).toBe(placed);
      await r.ex.release();
    });
  });

  test('a profit-take partly filled before its cancel: the exit closes exactly the remaining quantity', async () => {
    await withCtx('toexit-04', async (c) => {
      const r = await running(c);
      const { sid, profitTake } = await enteredWithProfitTake(c, r, '2');
      expect(await brokerOrder(c, profitTake)).toMatchObject({ quantity: '2' });
      await c.fake.control('fake/emit', { kind: 'fill', client_order_id: profitTake, quantity: '1' });
      // The worker wrote the intent from a reconciliation before the partial fill: quantity 2.
      await emit(c, sid, { quantity: '2' });
      for (let i = 0; i < 4; i++) await r.pass();
      const exits = await exitsOf(c, sid);
      expect(exits.map((e) => [e.origin, e.state])).toEqual([
        ['reconciler', 'CANCELLED'],
        ['rules', 'ACKNOWLEDGED'],
      ]);
      expect(await latestStatus(c, sid)).toMatchObject({ status: 'OPEN', open_quantity: '1' });
      expect(await brokerOrder(c, exits[1]?.clientOrderId ?? '')).toMatchObject({ quantity: '1' });
      expect((await events(c)).find((e) => e.kind === 'SENT')?.body).toContain('"quantity":"1"');
      await r.ex.release();
    });
  });

  test('no fresh VenueQuote: nothing is sent, EXIT_NO_VENUE_QUOTE pages once, the profit-take stays', async () => {
    await withCtx('toexit-05', async (c) => {
      const r = await running(c);
      const { sid } = await enteredWithProfitTake(c, r);
      const placed = (await fakeState(c.fake)).placed_count;
      await c.fake.control('fake/seed', { quotes: { option_quotes: [quote(SHORT(), '0.68', '0.72')], underlying_quotes: [] } });
      await emit(c, sid);
      for (let i = 0; i < 3; i++) await r.pass();
      expect((await exitsOf(c, sid)).map((e) => [e.origin, e.state])).toEqual([['reconciler', 'ACKNOWLEDGED']]);
      expect((await fakeState(c.fake)).placed_count).toBe(placed);
      expect((await fakeState(c.fake)).calls.filter((x) => x === 'cancel_order')).toEqual([]);
      expect(await kinds(c)).toEqual(['REFUSED EXIT_NO_VENUE_QUOTE']);
      expect(pages(r, 'EXIT_NO_VENUE_QUOTE')).toBe(1);
      await r.ex.release();
    });
  });
});

describe('the exit ladder (item 5)', () => {
  test('a rung each exit_step_s toward the natural, one order at a time (cancel, confirm, send); the Order Efficiency Ratio counts every action of the day', async () => {
    await withCtx('toexit-06', async (c) => {
      const r = await running(c);
      // No profit-take: the intent is live before the first run, so the Reconciler places none.
      const sid = await enter(c);
      await emit(c, sid);
      const p1 = await r.pass();
      expect(p1.reconciled).toMatchObject({ ran: true, repairs: [] });
      expect(p1.codeExits).toEqual([expect.objectContaining({ action: 'SENT' })]);
      const limits = async () => {
        const rows = await exitsOf(c, sid);
        const out: string[] = [];
        for (const e of rows) out.push(`${e.state} ${String((await brokerOrder(c, e.clientOrderId))?.net_limit['price'])}`);
        return out;
      };
      expect(await limits()).toEqual(['ACKNOWLEDGED 0.19']);
      // Before exit_step_s nothing moves.
      expect((await r.pass()).codeExits).toEqual([expect.objectContaining({ action: 'WAITING' })]);
      // After it: the order is cancelled; the next rung is sent only once that is confirmed and reconciled.
      r.shift(31_000_000n);
      expect((await r.pass()).codeExits).toEqual([expect.objectContaining({ action: 'CANCEL_REQUESTED' })]);
      await r.pass();
      const p5 = await r.pass();
      expect(p5.codeExits).toEqual([expect.objectContaining({ action: 'SENT' })]);
      expect(await limits()).toEqual(['CANCELLED 0.19', 'ACKNOWLEDGED 0.20']);
      // Each later step one tick more, to the natural (0.23 to close), never past it. (The
      // time share of exit_max_min is the pure test's: moving the database clock ten minutes
      // here would age the reconciliation past exit_recon_max_age_s.)
      for (let i = 0; i < 3; i++) {
        r.shift(31_000_000n);
        for (let p = 0; p < 3; p++) await r.pass();
      }
      expect(await limits()).toEqual(['CANCELLED 0.19', 'CANCELLED 0.20', 'CANCELLED 0.21', 'CANCELLED 0.22', 'ACKNOWLEDGED 0.23']);
      r.shift(31_000_000n);
      for (let i = 0; i < 3; i++) await r.pass();
      // At the natural a rung is the working limit: nothing is cancelled or sent.
      expect((await limits()).at(-1)).toBe('ACKNOWLEDGED 0.23');
      expect(await limits()).toHaveLength(5);
      // IB-17: five orders, four of them after a cancel.
      const sent = (await events(c)).filter((e) => e.kind === 'SENT');
      expect(sent.map((e) => e.oer_actions)).toEqual([1, 2, 2, 2, 2]);
      const day = { from: new Date('2026-01-01T00:00:00Z'), to: new Date('2100-01-01T00:00:00Z') };
      expect(await exitOrderEfficiencyCost(r.h.deps, c.accountId, day.from, day.to)).toBe(9);
      expect(await exitOrderEfficiencyCost(r.h.deps, c.accountId, new Date('2000-01-01T00:00:00Z'), new Date('2000-01-02T00:00:00Z'))).toBe(0);
      await r.ex.release();
    });
  });

  test('a width narrower than the natural: the rung stops at the width, never past it', async () => {
    await withCtx('toexit-07', async (c) => {
      // 575/570 at 0.68/0.72 and 0.49/0.53 is a natural of 0.23 to close; quotes far out make it 5.40.
      const r = await running(c);
      const sid = await enter(c);
      await emit(c, sid);
      await r.pass();
      await c.fake.control('fake/seed', { quotes: { option_quotes: [quote(SHORT(), '5.40', '5.80'), quote(LONG(), '0.40', '0.42')], underlying_quotes: [] } });
      r.shift(31_000_000n);
      for (let i = 0; i < 4; i++) await r.pass();
      const rows = await exitsOf(c, sid);
      const prices: string[] = [];
      for (const e of rows) prices.push(String((await brokerOrder(c, e.clientOrderId))?.net_limit['price']));
      // The natural is 5.40 to close; the width is 5.00: held at 5.00.
      expect(prices).toEqual(['0.19', '5.00']);
      for (const e of rows) expect((await brokerOrder(c, e.clientOrderId))?.net_limit).toBeDefined();
      await r.ex.release();
    });
  });
});

describe('the trading state (G11, §5.4)', () => {
  test('sent while REDUCING: the profit-take cancelled, the exit sent, the ladder repriced', async () => {
    await withCtx('toexit-08', async (c) => {
      const r = await running(c);
      const { sid } = await enteredWithProfitTake(c, r);
      await hold(c, 'ORDER_OUTCOME_UNKNOWN', 'ACCOUNT', null);
      await emit(c, sid);
      expect((await r.pass()).codeExits).toEqual([expect.objectContaining({ action: 'CANCEL_REQUESTED' })]);
      await r.pass();
      expect((await r.pass()).codeExits).toEqual([expect.objectContaining({ action: 'SENT' })]);
      r.shift(31_000_000n);
      expect((await r.pass()).codeExits).toEqual([expect.objectContaining({ action: 'CANCEL_REQUESTED' })]);
      await r.pass();
      expect((await r.pass()).codeExits).toEqual([expect.objectContaining({ action: 'SENT' })]);
      expect((await exitsOf(c, sid)).map((e) => [e.origin, e.state])).toEqual([
        ['reconciler', 'CANCELLED'],
        ['rules', 'CANCELLED'],
        ['rules', 'ACKNOWLEDGED'],
      ]);
      await r.ex.release();
    });
  });

  test('refused while HALTED and while its structure is FROZEN, the profit-take left resting; nothing at all while SEND_BLOCKED', async () => {
    await withCtx('toexit-09', async (c) => {
      const r = await running(c);
      const { sid } = await enteredWithProfitTake(c, r);
      const placed = (await fakeState(c.fake)).placed_count;
      await emit(c, sid);
      // SEND_BLOCKED: the step does nothing and records nothing.
      const session = passSession(r.h.deps.orders);
      try {
        expect(await codeExits(r.h.deps, { epoch: null, sendBlocked: true }, session, c.accountId)).toEqual({ reports: [], wantsReconcile: false });
      } finally {
        await session.close();
      }
      expect(await kinds(c)).toEqual([]);
      await hold(c, 'RECONCILIATION_BREAK', 'STRUCTURE', sid);
      expect((await r.pass()).codeExits).toEqual([expect.objectContaining({ action: 'REFUSED', code: 'EXIT_STRUCTURE_FROZEN' })]);
      await sql('UPDATE public.trading_trigger SET cleared_at = clock_timestamp() WHERE account_id = $1 AND cleared_at IS NULL', [c.accountId]);
      await hold(c, 'HALT', 'ACCOUNT', null);
      expect((await r.pass()).codeExits).toEqual([expect.objectContaining({ action: 'REFUSED', code: 'TRADING_STATE_FORBIDS' })]);
      await r.pass();
      expect(await kinds(c)).toEqual(['REFUSED EXIT_STRUCTURE_FROZEN', 'REFUSED TRADING_STATE_FORBIDS']);
      expect((await exitsOf(c, sid)).map((e) => [e.origin, e.state])).toEqual([['reconciler', 'ACKNOWLEDGED']]);
      expect((await fakeState(c.fake)).placed_count).toBe(placed);
      expect(pages(r, 'TRADING_STATE_FORBIDS')).toBe(1);
      await r.ex.release();
    });
  });
});

describe('an intent the Executor checks itself (§6.4.5)', () => {
  test('one of another account ends WRONG_ACCOUNT; one whose stored hash differs ends SCHEMA_INVALID; a LOSS intent of its own is sent', async () => {
    await withCtx('toexit-10', async (c) => {
      const r = await running(c);
      const sid = await enter(c);
      const raw = async (rule: ExitRule, intent: ExitIntent, hash = exitIntentHash(intent)) => {
        const worker = dbClientAs('worker', 'paper');
        try {
          await worker.transaction((tx) => ExitIntentRepository.emit(tx, c.accountId, { structureId: sid, rule, ruleDay: '2026-12-14', intentHash: hash, body: canonicalJsonText(intent) }));
        } finally {
          await worker.close();
        }
      };
      const legs = [
        { contract: SHORT() as never, side: 'SELL' as const, ratio: 1 },
        { contract: LONG() as never, side: 'BUY' as const, ratio: 1 },
      ];
      await raw('LOSS', closingExitIntent({ binding: 'paper', accountAlias: 'toexit-01', structureId: sid, openLegs: legs, openQuantity: '1', reason: 'LOSS' }));
      await r.pass();
      expect(await kinds(c)).toEqual(['REFUSED WRONG_ACCOUNT', 'ENDED']);
      await raw('RULE_NOT_COVERED', closingExitIntent({ binding: 'paper', accountAlias: c.alias, structureId: sid, openLegs: legs, openQuantity: '1', reason: 'TIME' }), '0'.repeat(64));
      await r.pass();
      expect((await kinds(c)).slice(2)).toEqual(['REFUSED SCHEMA_INVALID', 'ENDED']);
      expect(await exitsOf(c, sid)).toEqual([]);
      await emit(c, sid, { rule: 'LOSS', reason: 'LOSS', ruleDay: '2026-12-15' });
      await r.pass();
      expect((await kinds(c)).slice(4)).toEqual(['SENT']);
      expect((await exitsOf(c, sid)).map((e) => [e.origin, e.state])).toEqual([['rules', 'ACKNOWLEDGED']]);
      expect(pages(r, 'WRONG_ACCOUNT') + pages(r, 'SCHEMA_INVALID')).toBe(2);
      await r.ex.release();
    });
  });
});
