// The Reconciler v0 on real Postgres and the fake broker (Step 1e2; architecture §4.8, §5.5,
// §6.4.6; G7, G8, G10, G11, G38). One account and one fake broker per test: a run compares the
// account's whole journal with everything the broker holds, so no two tests share either.
//
// - each fault of Step 1a: a late fill after a cancel, a leg skew of 8 s (and one past
//   leg_skew_s), an assignment (and AL-16's activity that posts after the position changed;
//   and on a service with no activity feed, as the IBKR order service, a held break that is never an event),
//   an auto-liquidation, a contract shared by two structures, and 404 for 20 s;
// - a missing profit-take placed exactly once, and recorded with its reason while Step 1b2's
//   facts are missing;
// - a break no structure can carry freezes every structure at the venue;
// - an untracked order is a break and is never cancelled;
// - a timer never settles an UNKNOWN;
// - the runs: on restart, on connect and on the timer; a broker it cannot read is not a
//   break; a journal it cannot read sets SEND_BLOCKED and never HALTED;
// - no code path adopts a position.
import { Instant, codeOf, type Clock } from '@granivan/core';
import { BrokerClient } from '@granivan/core/src/mcp/broker-client.ts';
import { JsonRpcConnection } from '@granivan/core/src/mcp/json-rpc.ts';
import { tcpTransport } from '@granivan/core/src/mcp/tcp.ts';
import { ExecutorRepository, type AccountId, type DbClient } from '@granivan/db';
import { connectAs, dbClientAs } from '../../../tests/helpers/db/harness.ts';
import type { ExecutorDeps } from '../src/deps.ts';
import { brokerToolPins, tcpOrderService, type OrderServiceConnector } from '../src/order-service.ts';
import { reconciledFromJournal } from '../src/reconciled.ts';
import { adoptPosition, reconcile, type ReconcileReason } from '../src/reconciler.ts';
import { createExecutor } from '../src/run.ts';
import { passSession } from '../src/session.ts';
import { FAKE_START, LONG, RECORDED_FACTS, SHORT, accountOf, depsFor, executorDb, fakeState, issueTicket, sealStandIn, seedDay, shiftedDbNow, startTcpFake, type TcpFake } from './fixture.ts';

jest.setTimeout(180_000);

type Json = Record<string, unknown>;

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

/** One test's account and fake broker. */
interface Ctx {
  readonly alias: string;
  readonly accountId: AccountId;
  readonly fake: TcpFake;
}

async function withCtx(alias: string, body: (c: Ctx) => Promise<void>): Promise<void> {
  const fake = await startTcpFake('ibkr');
  try {
    await seedDay(fake, alias);
    await body({ alias, accountId: await accountOf(alias), fake });
  } finally {
    await fake.stop();
  }
}

/** The deps of an Executor that reconciles (reconciler.runs), on the production reconciled port. */
const reconciling = (c: Ctx, over: Partial<ExecutorDeps> = {}, reconciler: Partial<ExecutorDeps['reconciler']> = {}) => {
  const h = depsFor(db, c.alias, c.fake.port);
  return depsFor(db, c.alias, c.fake.port, { reconciled: reconciledFromJournal(db), reconciler: { ...h.deps.reconciler, runs: true, ...reconciler }, ...over });
};

/** One Reconciler run, outside a pass (no lease: it can send nothing). */
async function runOnce(h: ReturnType<typeof depsFor>, c: Ctx, reason: ReconcileReason = 'TIMER') {
  const session = passSession(h.deps.orders);
  try {
    return await reconcile(h.deps, { epoch: null, sendBlocked: false }, session, c.accountId, reason);
  } finally {
    await session.close();
  }
}

/** One pass of a fresh Executor built on `h`, released after. */
async function passWith(h: ReturnType<typeof depsFor>) {
  const ex = createExecutor(h.deps);
  try {
    return await ex.pass();
  } finally {
    await ex.release();
  }
}

/** Sends one entry through an Executor that does not reconcile; fills it unless told not to. Its client order id is the structure id. */
async function enter(c: Ctx, o: { fill?: boolean; orders?: OrderServiceConnector } = {}): Promise<string> {
  const issued = await issueTicket(c.alias, c.accountId, await sealStandIn(c.accountId));
  const h = depsFor(db, c.alias, c.fake.port, o.orders === undefined ? {} : { orders: o.orders });
  const r = await passWith(h);
  const out = r.entries.find((e) => e.ticketId === issued.ticketId);
  if (out?.kind !== 'SENT') throw new Error(`entry not sent: ${JSON.stringify(out)}`);
  if (o.fill !== false && out.result.state !== 'FILLED' && out.result.state !== 'PARTIALLY_FILLED' && out.result.state !== 'UNKNOWN') {
    await c.fake.control('fake/emit', { kind: 'fill', client_order_id: out.clientOrderId });
  }
  return out.clientOrderId;
}

/** A broker client with every tool, for what a person or another program does at the broker. */
async function brokerCall(c: Ctx, tool: string, args: Json): Promise<unknown> {
  const conn = new JsonRpcConnection(await tcpTransport('127.0.0.1', c.fake.port, 2000));
  try {
    const client = await BrokerClient.connect(conn, { pins: brokerToolPins(), needed: [tool as never], timeoutMs: 5000, clientName: 'a-person' });
    const out = (await client.call(tool as never, args)) as { ok: boolean; value?: unknown; code?: string };
    if (!out.ok) throw new Error(`${tool} answered ${String(out.code)}`);
    return out.value;
  } finally {
    await conn.close().catch(() => undefined);
  }
}

const findings = async (c: Ctx) =>
  sql<{ finding_id: string; kind: string; subject: string; activity_id: string | null; explains_finding_id: string | null; structures: string; body: string }>(
    'SELECT finding_id, kind, subject, activity_id, explains_finding_id, structures, body FROM public.reconciler_finding WHERE account_id = $1 ORDER BY recorded_at, finding_id',
    [c.accountId],
  );
/** The findings but the missing profit-takes (a recorded reason, not a break). */
const breaks = async (c: Ctx) => (await findings(c)).filter((f) => f.kind !== 'PROFIT_TAKE_MISSING');
const held = async (c: Ctx) =>
  (await sql<{ code: string; scope: string; structure_id: string | null }>('SELECT code, scope, structure_id FROM public.trading_trigger WHERE account_id = $1 AND cleared_at IS NULL ORDER BY code, scope, structure_id', [c.accountId])).map(
    (r) => `${r.code}/${r.scope}/${r.structure_id ?? '-'}`,
  );
const runs = async (c: Ctx) => sql<{ reason: string; outcome: string; body: string }>('SELECT reason, outcome, body FROM public.reconciliation WHERE account_id = $1 ORDER BY reconciled_at', [c.accountId]);
const pages = (h: ReturnType<typeof depsFor>, code: string) => h.logged.filter((l) => l.level === 'page' && l.code === code).length;
const statusOf = (body: string, sid: string) => (JSON.parse(body) as { structures: { structure_id: string; status: string }[] }).structures.find((s) => s.structure_id === sid)?.status;
const stateOf = async (c: Ctx, id: string) => (await db.transaction((tx) => ExecutorRepository.journalRow(tx, c.accountId, id)))?.state;

describe('the runs: restart, connect, timer (item 9)', () => {
  test('a restart reconciles on the first pass; the timer when RECON_INTERVAL_S has passed on the database clock; a connect after a failed one', async () => {
    await withCtx('recon-13', async (c) => {
      // Restart: a new Executor's first pass, with nothing in the journal and nothing at the broker.
      const h = reconciling(c);
      const ex = createExecutor(h.deps);
      try {
        expect((await ex.pass()).reconciled).toMatchObject({ ran: true, outcome: 'MATCHED' });
        // The next pass: not due (the interval has not passed).
        expect((await ex.pass()).reconciled).toBeNull();
      } finally {
        await ex.release();
      }
      expect((await runs(c)).map((r) => `${r.reason}/${r.outcome}`)).toEqual(['RESTART/MATCHED']);
      // The records the Observer reads were written from the same reads.
      const worker = await connectAs('worker', 'paper');
      const state = await worker.query<{ body: string }>('SELECT body FROM public.reconciled_state WHERE account_id = $1', [c.accountId]).finally(() => worker.close());
      expect(state).toHaveLength(1);
      expect(JSON.parse(state[0]?.body ?? '{}')).toMatchObject({ broker: 'ibkr', positions: [], open_orders: [], account: { currency: 'USD' } });

      // Timer: an Executor that has run (restart done) on a database clock RECON_INTERVAL_S later.
      let now = FAKE_START.plusMicros(1_000_000n);
      const clock: Clock = { now: () => now, monotonicNs: () => 0n };
      let fail = false;
      const real = h.deps.orders;
      const flaky: OrderServiceConnector = { open: async () => (fail ? Promise.reject(new Error('refused')) : real.open()) };
      let shift = 0n;
      const t = reconciling(c, { clock, orders: flaky, dbNow: async (tx) => shiftedDbNow(shift)(tx) });
      const ex2 = createExecutor(t.deps);
      try {
        await ex2.pass(); // its own restart
        expect((await ex2.pass()).reconciled).toBeNull();
        shift = 61_000_000n;
        expect((await ex2.pass()).reconciled).toMatchObject({ ran: true });
        // A connect: the order service refuses, then opens again.
        shift = 200_000_000n;
        fail = true;
        const failed = await ex2.pass();
        expect(failed.reconciled).toMatchObject({ ran: false });
        expect(pages(t, 'BROKER_READ_FAILED')).toBe(1);
        // Not tried again within the interval by the process clock, so it pages once.
        expect((await ex2.pass()).reconciled).toBeNull();
        fail = false;
        now = now.plusMicros(61_000_000n);
        expect((await ex2.pass()).reconciled).toMatchObject({ ran: true });
      } finally {
        await ex2.release();
      }
      expect((await runs(c)).map((r) => r.reason)).toEqual(['RESTART', 'RESTART', 'TIMER', 'CONNECT']);
      // A broker it could not read is not a break: nothing was held.
      expect(await held(c)).toEqual([]);
    });
  });

  test('a journal it cannot read sets SEND_BLOCKED and pages; it never sets HALTED', async () => {
    await withCtx('recon-13', async (c) => {
      const h = reconciling(c);
      const broken = { ...h.deps, db: { ...h.deps.db, transaction: async () => Promise.reject(new Error('connection refused')) } as unknown as DbClient };
      const state = { epoch: null, sendBlocked: false };
      const session = passSession(h.deps.orders);
      try {
        const out = await reconcile(broken, state, session, c.accountId, 'TIMER');
        expect(out).toMatchObject({ ran: false });
      } finally {
        await session.close();
      }
      expect(state.sendBlocked).toBe(true);
      expect(pages(h, 'SEND_BLOCKED')).toBe(1);
      expect(await held(c)).not.toEqual(expect.arrayContaining([expect.stringMatching(/^HALT/)]));
    });
  });
});

describe('a missing profit-take (item 7; hardening 4, 5)', () => {
  test("while Step 1b2's facts are missing it is recorded with its reason, paged once, and nothing is sent", async () => {
    await withCtx('recon-01', async (c) => {
      const sid = await enter(c);
      const placed = (await fakeState(c.fake)).placed_count;
      const h = reconciling(c);
      expect((await passWith(h)).reconciled).toMatchObject({ ran: true, outcome: 'MATCHED' });
      // The structure is reconciled OPEN: the exit check's port reads it.
      const rec = await reconciledFromJournal(db).of(c.accountId, sid);
      expect(rec).toMatchObject({ openQuantity: '1', openLegs: [{ side: 'SELL', ratio: 1 }, { side: 'BUY', ratio: 1 }] });
      await runOnce(h, c);
      const missing = (await findings(c)).filter((f) => f.kind === 'PROFIT_TAKE_MISSING');
      expect(missing.map((f) => JSON.parse(f.body) as Json)).toEqual([{ reason: 'PROFIT_TAKE_FACTS_MISSING' }]);
      expect(pages(h, 'PROFIT_TAKE_MISSING')).toBe(1);
      expect((await fakeState(c.fake)).placed_count).toBe(placed);
      // A missing profit-take is no break: nothing is held.
      expect(await held(c)).toEqual([]);
    });
  });

  test('with the facts recorded: one GTC BAG closing every leg at a debit of half the credit, rounded down, through the exit path; once, however often it runs, and not again once cancelled', async () => {
    await withCtx('recon-02', async (c) => {
      const sid = await enter(c);
      const h = reconciling(c, {}, { profitTakeFacts: RECORDED_FACTS });
      const r = await passWith(h);
      expect(r.reconciled?.repairs).toEqual([expect.objectContaining({ kind: 'SENT' })]);
      const exits = (await db.transaction((tx) => ExecutorRepository.journalOfStructure(tx, c.accountId, sid))).filter((x) => x.intent === 'EXIT');
      expect(exits).toHaveLength(1);
      expect(exits[0]).toMatchObject({ origin: 'reconciler', state: 'ACKNOWLEDGED' });
      const order = (await fakeState(c.fake)).orders.find((o) => o.client_order_id === exits[0]?.clientOrderId);
      // The entry filled at a credit of 0.19; half is 0.095, rounded DOWN to the tick: 0.09 (MK-7).
      expect(order).toMatchObject({ quantity: '1', net_limit: { currency: 'USD', price: '0.09' }, price_effect: 'DEBIT', time_in_force: 'GTC' });
      expect(order?.legs).toEqual([
        expect.objectContaining({ side: 'BUY', ratio: 1, position_intent: 'CLOSE', contract: expect.objectContaining({ strike: SHORT()['strike'] }) }),
        expect.objectContaining({ side: 'SELL', ratio: 1, position_intent: 'CLOSE', contract: expect.objectContaining({ strike: LONG()['strike'] }) }),
      ]);
      // Sealed like every exit (G6, G25).
      expect((await sql<{ n: number }>("SELECT count(*)::int AS n FROM public.ledger_record WHERE type = 'executor.order' AND payload::jsonb->>'client_order_id' = $1", [exits[0]?.clientOrderId]))[0]?.n).toBe(1);
      // Twice more: the timer on the same Executor, and a restart. Still one.
      const placed = (await fakeState(c.fake)).placed_count;
      await runOnce(reconciling(c, { dbNow: shiftedDbNow(120_000_000n) }, { profitTakeFacts: RECORDED_FACTS }), c);
      await passWith(reconciling(c, {}, { profitTakeFacts: RECORDED_FACTS }));
      expect((await fakeState(c.fake)).placed_count).toBe(placed);
      expect((await db.transaction((tx) => ExecutorRepository.journalOfStructure(tx, c.accountId, sid))).filter((x) => x.intent === 'EXIT')).toHaveLength(1);
      // Cancelled at the broker (by hand): the repair is spent, recorded with its reason, and nothing more is placed.
      await brokerCall(c, 'cancel_order', { client_order_id: exits[0]?.clientOrderId ?? '' });
      const after = await passWith(reconciling(c, {}, { profitTakeFacts: RECORDED_FACTS }));
      expect(await stateOf(c, exits[0]?.clientOrderId ?? '')).toBe('CANCELLED');
      expect(after.reconciled).toMatchObject({ outcome: 'MATCHED', repairs: [] });
      expect(statusOf((await runs(c)).at(-1)?.body ?? '{}', sid)).toBe('OPEN');
      expect((await findings(c)).filter((f) => f.kind === 'PROFIT_TAKE_MISSING').map((f) => (JSON.parse(f.body) as Json)['reason'])).toEqual(['REPAIR_SPENT']);
      expect((await fakeState(c.fake)).placed_count).toBe(placed);
    });
  });
});

describe("Step 1a's faults (hardening 1, 2, 3, 8, 10)", () => {
  test('a leg skew of 8 s is IN_FLIGHT, not a break; the legs even again, the structure is OPEN', async () => {
    await withCtx('recon-03', async (c) => {
      await c.fake.control('fake/configure', { faults: { leg_fill_delay: { seconds: 8 } } });
      const sid = await enter(c, { fill: false });
      const h = reconciling(c);
      await c.fake.control('fake/advance_clock', { seconds: 7 });
      const first = await runOnce(h, c);
      expect(first).toMatchObject({ outcome: 'MATCHED' });
      expect(first.structures.find((s) => s.structureId === sid)).toMatchObject({ status: 'IN_FLIGHT' });
      await c.fake.control('fake/advance_clock', { seconds: 1 });
      const second = await runOnce(h, c);
      expect(second.structures.find((s) => s.structureId === sid)).toMatchObject({ status: 'OPEN', openQuantity: '1' });
      expect(await breaks(c)).toEqual([]);
      expect(await held(c)).toEqual([]);
    });
  });

  test('a leg skew past leg_skew_s is a break: REDUCING, its structure FROZEN, paged once', async () => {
    await withCtx('recon-04', async (c) => {
      await c.fake.control('fake/configure', { faults: { leg_fill_delay: { seconds: 30 } } });
      const sid = await enter(c, { fill: false });
      const h = reconciling(c);
      await c.fake.control('fake/advance_clock', { seconds: 11 });
      expect(await runOnce(h, c)).toMatchObject({ outcome: 'BREAK' });
      await runOnce(h, c);
      expect((await findings(c)).map((f) => f.kind)).toEqual(['LEG_SKEW']);
      expect(await held(c)).toEqual(['RECONCILIATION_BREAK/ACCOUNT/-', `RECONCILIATION_BREAK/STRUCTURE/${sid}`]);
      expect(pages(h, 'RECONCILIATION_BREAK')).toBe(1);
    });
  });

  test('an assignment is a typed broker event with its activity id: REDUCING, FROZEN, paged; recorded once', async () => {
    await withCtx('recon-05', async (c) => {
      const sid = await enter(c);
      await c.fake.control('fake/configure', { faults: { assignment: true } });
      const h = reconciling(c);
      const out = await runOnce(h, c);
      await runOnce(h, c);
      const f = await breaks(c);
      expect(f.map((x) => x.kind)).toEqual(['BROKER_EVENT']);
      const activity = ((await fakeState(c.fake)) as unknown as { activities: { activity_id: string }[] }).activities[0]?.activity_id;
      expect(f[0]).toMatchObject({ activity_id: activity, structures: JSON.stringify([sid]) });
      expect(JSON.parse(f[0]?.body ?? '{}')).toMatchObject({ type: 'ASSIGNMENT', effect: { quantity: '1' } });
      // The explained change leaves no position break; the structure is uneven, never guessed whole.
      expect(out.structures.find((s) => s.structureId === sid)).toMatchObject({ status: 'UNEVEN_AFTER_EVENT' });
      expect(await held(c)).toEqual(['BROKER_EVENT/ACCOUNT/-', `BROKER_EVENT/STRUCTURE/${sid}`]);
      expect(pages(h, 'BROKER_EVENT')).toBe(1);
    });
  });

  test('AL-16: a position change seen before its activity is a held break; the activity, when it posts, is recorded as its explanation and lifts nothing', async () => {
    await withCtx('recon-06', async (c) => {
      const sid = await enter(c);
      await c.fake.control('fake/configure', { faults: { assignment: { activity_after_seconds: 30 } } });
      const h = reconciling(c);
      expect(await runOnce(h, c)).toMatchObject({ outcome: 'BREAK' });
      const before = await breaks(c);
      expect(before.map((f) => f.kind)).toEqual(['POSITION_BREAK']);
      expect(await held(c)).toEqual(['RECONCILIATION_BREAK/ACCOUNT/-', `RECONCILIATION_BREAK/STRUCTURE/${sid}`]);
      await c.fake.control('fake/advance_clock', { seconds: 30 });
      await runOnce(h, c);
      const after = await breaks(c);
      expect(after.map((f) => f.kind)).toEqual(['POSITION_BREAK', 'BROKER_EVENT', 'EXPLANATION']);
      const explanation = after.find((f) => f.kind === 'EXPLANATION');
      expect(explanation).toMatchObject({ explains_finding_id: before[0]?.finding_id, activity_id: after[1]?.activity_id });
      expect(JSON.parse(explanation?.body ?? '{}')).toMatchObject({ activity_type: 'ASSIGNMENT', lifted: false });
      // The lift stays the owner's (a signed command): every trigger is still held.
      expect(await held(c)).toEqual(['BROKER_EVENT/ACCOUNT/-', `BROKER_EVENT/STRUCTURE/${sid}`, 'RECONCILIATION_BREAK/ACCOUNT/-', `RECONCILIATION_BREAK/STRUCTURE/${sid}`]);
      // No new break once explained.
      await runOnce(h, c);
      expect((await findings(c)).filter((f) => f.kind === 'POSITION_BREAK')).toHaveLength(1);
    });
  });

  test('on a service with no activity feed (the IBKR order service): an assignment stays a held break, never read as an event, and the account still reaches the Observer', async () => {
    // The owner's rulings of 2026-12-22: the IBKR order service serves get_account, and no get_activities
    // (IBKR's API has none). A position change no execution explains is then a break, never
    // guessed to be an assignment (G8), and the account, positions and open orders of the run
    // are the reconciled records the Observer reads (item 1).
    await withCtx('recon-14', async (c) => {
      const sid = await enter(c);
      await c.fake.control('fake/configure', { faults: { assignment: true } });
      const h = reconciling(c);
      const real = h.deps.orders;
      const asked: string[] = [];
      const ibkrOrders: OrderServiceConnector = {
        open: async () => {
          const s = await real.open();
          return {
            connection: s.connection,
            lists: (name) => name !== 'get_activities' && s.lists(name),
            call: (name, args) => {
              asked.push(name);
              return s.call(name, args);
            },
            close: () => s.close(),
          };
        },
      };
      const t = reconciling(c, { orders: ibkrOrders });
      expect(await runOnce(t, c)).toMatchObject({ ran: true, outcome: 'BREAK' });
      await c.fake.control('fake/advance_clock', { seconds: 30 });
      await runOnce(t, c);
      expect(asked).not.toContain('get_activities');
      expect(asked.filter((x) => x === 'get_account')).toHaveLength(2);
      // The fake posted the assignment's activity, but nothing read it: one held break, no event.
      expect((await breaks(c)).map((f) => f.kind)).toEqual(['POSITION_BREAK']);
      expect(await held(c)).toEqual(['RECONCILIATION_BREAK/ACCOUNT/-', `RECONCILIATION_BREAK/STRUCTURE/${sid}`]);
      expect(pages(t, 'BROKER_EVENT')).toBe(0);
      expect((await runs(c)).map((r) => JSON.parse(r.body) as { activities_read: boolean }).map((b) => b.activities_read)).toEqual([false, false]);
      const worker = await connectAs('worker', 'paper');
      const state = await worker.query<{ body: string }>('SELECT body FROM public.reconciled_state WHERE account_id = $1', [c.accountId]).finally(() => worker.close());
      expect(state).toHaveLength(2);
      for (const r of state) expect(JSON.parse(r.body)).toMatchObject({ broker: 'ibkr', account: { currency: 'USD' } });
    });
  });

  test("an auto-liquidation is a typed broker event per broker order; the structure it closed is CLOSED with no position break", async () => {
    await withCtx('recon-07', async (c) => {
      const sid = await enter(c);
      await c.fake.control('fake/configure', { faults: { auto_liquidation: true } });
      const h = reconciling(c);
      const out = await runOnce(h, c);
      const f = await breaks(c);
      const liq = (await fakeState(c.fake)).orders.filter((o) => (o as unknown as { source: string }).source === 'BROKER_LIQUIDATION');
      expect(liq).toHaveLength(2);
      expect(f.map((x) => x.kind)).toEqual(['BROKER_EVENT', 'BROKER_EVENT']);
      expect(f.map((x) => x.activity_id).sort()).toEqual(liq.map((o) => (o as unknown as { broker_order_id: string }).broker_order_id).sort());
      expect(f.map((x) => (JSON.parse(x.body) as Json)['type'])).toEqual(['AUTO_LIQUIDATION', 'AUTO_LIQUIDATION']);
      expect(out.structures.find((s) => s.structureId === sid)).toMatchObject({ status: 'CLOSED' });
      expect(await held(c)).toEqual(['BROKER_EVENT/ACCOUNT/-', `BROKER_EVENT/STRUCTURE/${sid}`]);
      expect(pages(h, 'BROKER_EVENT')).toBe(2);
    });
  });

  test('a late fill after a cancel is attributed to its order: no break, and the fill is recorded beside the order (a missing figure stays missing)', async () => {
    await withCtx('recon-08', async (c) => {
      await c.fake.control('fake/configure', { faults: { late_fill_after_cancel: { after_seconds: 5 } } });
      const sid = await enter(c, { fill: false });
      await brokerCall(c, 'cancel_order', { client_order_id: sid });
      const h = reconciling(c);
      await runOnce(h, c);
      const fill = async () => (await sql<{ body: string }>('SELECT body FROM public.order_fill WHERE account_id = $1 AND client_order_id = $2 ORDER BY recorded_at DESC, fill_id LIMIT 1', [c.accountId, sid])).map((r) => JSON.parse(r.body) as Json)[0];
      expect(await fill()).toMatchObject({ broker_status: 'PENDING_CANCEL', average_price: null, price_effect: null, executions: 0 });
      await c.fake.control('fake/advance_clock', { seconds: 5 });
      const out = await runOnce(h, c);
      expect(out).toMatchObject({ outcome: 'MATCHED' });
      expect(out.structures.find((s) => s.structureId === sid)).toMatchObject({ status: 'OPEN', openQuantity: '1' });
      expect(await fill()).toMatchObject({ broker_status: 'FILLED', filled_quantity: '1', average_price: { currency: 'USD', price: '0.19' }, price_effect: 'CREDIT', executions: 2 });
      expect(await breaks(c)).toEqual([]);
      expect(await held(c)).toEqual([]);
    });
  });

  test('two structures on one contract net at the broker: no false break; an unexplained position no structure holds freezes every structure at the venue', async () => {
    await withCtx('recon-11', async (c) => {
      const a = await enter(c);
      const b = await enter(c);
      const h = reconciling(c);
      const out = await runOnce(h, c);
      expect(out).toMatchObject({ outcome: 'MATCHED' });
      expect(out.structures.map((s) => `${s.structureId}/${s.status}/${s.openQuantity}`).sort()).toEqual([`${a}/OPEN/1`, `${b}/OPEN/1`].sort());
      expect(await held(c)).toEqual([]);
      // A position on a contract neither structure holds: attribution fails, the venue freezes (G10).
      const positions = ((await fakeState(c.fake)) as unknown as { positions: Json[] }).positions;
      const stranger = { ...SHORT(), strike: { currency: 'USD', price: '580.000' }, broker_ids: { ibkr: 'fake-contract-580' } };
      await c.fake.control('fake/seed', { positions: [...positions, { contract: stranger, quantity: '-1', average_price: { currency: 'USD', price: '1.00' } }] });
      const broken = await runOnce(h, c);
      expect(broken).toMatchObject({ outcome: 'BREAK' });
      expect(broken.structures.map((s) => s.status)).toEqual(['BREAK', 'BREAK']);
      const f = await breaks(c);
      expect(f.map((x) => x.kind)).toEqual(['POSITION_BREAK']);
      expect(JSON.parse(f[0]?.body ?? '{}')).toMatchObject({ attribution: 'FAILED_VENUE_FROZEN', broker: '-1', expected: '0' });
      expect(await held(c)).toEqual(['RECONCILIATION_BREAK/ACCOUNT/-', ...[a, b].sort().map((s) => `RECONCILIATION_BREAK/STRUCTURE/${s}`)]);
    });
  });

  test('404 for 20 s: an UNKNOWN the open orders carry is RECONCILED_PRESENT, then its state, on that one record; its triggers stay held', async () => {
    await withCtx('recon-09', async (c) => {
      await c.fake.control('fake/configure', { faults: { timeout_after_accept: true, order_not_found_window: { seconds: 20 } } });
      const slow = tcpOrderService({ host: '127.0.0.1', port: c.fake.port, connectTimeoutMs: 2000, callTimeoutMs: 1500 }, brokerToolPins(), 'executor-paper', async () => undefined);
      const id = await enter(c, { fill: false, orders: slow });
      await c.fake.control('fake/configure', { faults: { timeout_after_accept: false } });
      expect(await stateOf(c, id)).toBe('UNKNOWN');
      await runOnce(reconciling(c), c);
      expect(await stateOf(c, id)).toBe('ACKNOWLEDGED');
      const moves = (await db.transaction((tx) => ExecutorRepository.events(tx, c.accountId, id))).filter((e) => e.kind === 'TRANSITION');
      expect(moves.slice(-2).map((e) => e.toState)).toEqual(['RECONCILED_PRESENT', 'ACKNOWLEDGED']);
      expect(JSON.parse(moves.at(-2)?.evidence ?? '{}')).toMatchObject({ rule: 'present', source: 'reconciler' });
      expect(await held(c)).toEqual(['ORDER_OUTCOME_UNKNOWN/ACCOUNT/-', `ORDER_OUTCOME_UNKNOWN/STRUCTURE/${id}`]);
    });
  });

  test('a timer never settles an UNKNOWN: a week of runs with no broker record leaves it UNKNOWN (G7)', async () => {
    await withCtx('recon-10', async (c) => {
      await c.fake.control('fake/configure', { faults: { is_error_on_submit: { placed: false } } });
      const id = await enter(c, { fill: false });
      await c.fake.control('fake/configure', { faults: { is_error_on_submit: false } });
      expect(await stateOf(c, id)).toBe('UNKNOWN');
      for (const days of [1n, 3n, 7n, 8n]) await runOnce(reconciling(c, { dbNow: shiftedDbNow(days * 86_400_000_000n) }), c, 'TIMER');
      expect(await stateOf(c, id)).toBe('UNKNOWN');
      const byReconciler = (await db.transaction((tx) => ExecutorRepository.events(tx, c.accountId, id))).filter((e) => e.kind === 'TRANSITION' && /reconciler/.test(e.evidence));
      expect(byReconciler).toEqual([]);
    });
  });
});

describe('an untracked order (7a; hardening 11) and adoption (hardening 6)', () => {
  test('an order the journal does not know is a break on the structures it names, paged, and never cancelled', async () => {
    await withCtx('recon-12', async (c) => {
      const sid = await enter(c);
      await brokerCall(c, 'place_order', {
        order: {
          account_ref: c.alias,
          client_order_id: 'placed-by-hand-1',
          order_type: 'LIMIT',
          legs: [{ contract: SHORT(), side: 'BUY', ratio: 1, position_intent: 'CLOSE' }],
          quantity: '1',
          net_limit: { currency: 'USD', price: '0.05' },
          price_effect: 'DEBIT',
          time_in_force: 'GTC',
        },
      });
      const placedBefore = (await fakeState(c.fake)).placed_count;
      const h = reconciling(c, {}, { profitTakeFacts: RECORDED_FACTS });
      const out = await passWith(h);
      expect(out.reconciled).toMatchObject({ outcome: 'BREAK' });
      const f = await findings(c);
      expect(f.filter((x) => x.kind === 'UNTRACKED_ORDER')).toEqual([expect.objectContaining({ structures: JSON.stringify([sid]) })]);
      expect(await held(c)).toEqual(['RECONCILIATION_BREAK/ACCOUNT/-', `RECONCILIATION_BREAK/STRUCTURE/${sid}`]);
      expect(pages(h, 'RECONCILIATION_BREAK')).toBe(1);
      // Never cancelled; and the structure it touches is not reconciled OPEN, so nothing is placed for it.
      const state = (await fakeState(c.fake)) as unknown as { orders: { client_order_id: string; status: string }[]; calls: string[]; placed_count: number };
      expect(state.orders.find((o) => o.client_order_id === 'placed-by-hand-1')?.status).toBe('NEW');
      expect(state.calls.filter((x) => x === 'cancel_order')).toEqual([]);
      expect(state.placed_count).toBe(placedBefore);
      expect(out.reconciled?.structures.find((s) => s.structureId === sid)).toMatchObject({ status: 'BREAK' });
      // Run again while it works: still held, paged once, still not cancelled.
      await passWith(h);
      expect(pages(h, 'RECONCILIATION_BREAK')).toBe(1);
      expect(((await fakeState(c.fake)) as unknown as { calls: string[] }).calls.filter((x) => x === 'cancel_order')).toEqual([]);
    });
  });

  test('ADOPT_POSITION is refused with a clear message: no code path adopts a position', () => {
    let code: string | null = null;
    try {
      adoptPosition();
    } catch (err) {
      code = codeOf(err);
      expect(String((err as Error).message)).toMatch(/Step 1g/);
    }
    expect(code).toBe('ADOPT_POSITION_UNAVAILABLE');
    expect(Instant).toBeDefined();
    expect(dbClientAs).toBeDefined();
  });
});
