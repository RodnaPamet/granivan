// Classification and the UNKNOWN outcome on real Postgres and the fake broker (Step 1e items
// 4 to 6, 13; §4.8; G7, G8; OD-06):
// - a send the broker answered with its record is may_have_written and takes its state; a
//   failed answer gets one lookup, whose record is the evidence (placed after all, rejected,
//   timed out after accepting, partly filled); a fill later moves the row on a read (G8);
// - a send with no broker record is UNKNOWN: OD-06's triggers are held in the same
//   transaction (the account REDUCING, its structure FROZEN), it pages, and it is never sent
//   again; it is still UNKNOWN after a week of simulated time without broker evidence;
// - RECONCILED_ABSENT only after two not-found lookups on distinct connections, the second at
//   least 60 s after the attempt, with the positions unchanged and no broker list carrying
//   the id; RECONCILED_PRESENT needs a broker record carrying the client order id.
import { Instant } from '@granivan/core';
import { ExecutorRepository, type AccountId, type DbClient } from '@granivan/db';
import { connectAs } from '../../../tests/helpers/db/harness.ts';
import { ABSENT_MIN_WAIT_S, absentRule } from '../src/recovery.ts';
import { createExecutor } from '../src/run.ts';
import { UNKNOWN_SCOPE } from '../src/send.ts';
import { CAPS, LONG, SHORT, accountOf, depsFor, executorDb, fakeState, issueTicket, sealStandIn, seedDay, shiftedDbNow, startTcpFake, type TcpFake } from './fixture.ts';

jest.setTimeout(120_000);

const ALIAS = 'sender-3';
let accountId: AccountId;
let db: DbClient;
let fake: TcpFake;

async function sql<T extends Record<string, unknown>>(text: string, values: unknown[] = []): Promise<T[]> {
  const c = await connectAs('executor', 'paper');
  try {
    return await c.query<T>(text, values);
  } finally {
    await c.close();
  }
}

const clearTriggers = () => sql('UPDATE public.trading_trigger SET cleared_at = clock_timestamp() WHERE account_id = $1 AND cleared_at IS NULL', [accountId]);
const held = async () =>
  (await sql<{ code: string; scope: string; structure_id: string | null }>('SELECT code, scope, structure_id FROM public.trading_trigger WHERE account_id = $1 AND cleared_at IS NULL ORDER BY scope', [accountId])).map(
    (r) => `${r.code}/${r.scope}/${r.structure_id ?? '-'}`,
  );
const stateOf = async (id: string) => (await db.transaction((tx) => ExecutorRepository.journalRow(tx, accountId, id)))?.state;

beforeAll(async () => {
  accountId = await accountOf(ALIAS);
  db = executorDb();
  fake = await startTcpFake('ibkr');
});
afterAll(async () => {
  await fake.stop();
  await db.close();
});
beforeEach(async () => {
  await fake.control('fake/configure', { faults: { is_error_on_submit: false, reject: false, timeout_after_accept: false, partial_fill: false } });
  await seedDay(fake, ALIAS);
  await clearTriggers();
});

/** One ticket sent by a fresh Executor under `faults`; its client order id and outcome. */
async function sendWith(faults: Record<string, unknown>, o: { quantity?: string; callTimeoutMs?: number } = {}) {
  await fake.control('fake/configure', { faults });
  const issued = await issueTicket(ALIAS, accountId, await sealStandIn(accountId), o.quantity === undefined ? {} : { edit: (b) => ({ ...b, quantity: o.quantity as string }) });
  const h = depsFor(db, ALIAS, fake.port, {}, CAPS(ALIAS, { max_loss_per_trade: { amount: '1000.00', currency: 'USD' } }));
  const deps = o.callTimeoutMs === undefined ? h.deps : { ...h.deps, orders: (await import('../src/order-service.ts')).tcpOrderService({ host: '127.0.0.1', port: fake.port, connectTimeoutMs: 2000, callTimeoutMs: o.callTimeoutMs }, (await import('../src/order-service.ts')).brokerToolPins(), 'executor-paper', async () => undefined) };
  const ex = createExecutor(deps);
  try {
    const r = await ex.pass();
    const out = r.entries.find((e) => e.ticketId === issued.ticketId);
    if (out?.kind !== 'SENT') throw new Error(`not sent: ${JSON.stringify(out)}`);
    return { id: out.clientOrderId, result: out.result, logged: h.logged, deps };
  } finally {
    await ex.release();
    await fake.control('fake/configure', { faults: Object.fromEntries(Object.keys(faults).map((k) => [k, false])) });
  }
}

describe('classification: broker evidence decides the state (G8)', () => {
  test('placed after all, though the answer failed: the lookup finds it (may_have_written)', async () => {
    const s = await sendWith({ is_error_on_submit: { placed: true } });
    expect(s.result).toEqual({ state: 'ACKNOWLEDGED', disposition: 'may_have_written' });
  });

  test('rejected: the lookup reads REJECTED', async () => {
    const s = await sendWith({ reject: true });
    expect(s.result.state).toBe('REJECTED');
  });

  test('a timeout after the broker accepted: the lookup on the same session finds it', async () => {
    const s = await sendWith({ timeout_after_accept: true }, { callTimeoutMs: 1500 });
    expect(s.result).toEqual({ state: 'ACKNOWLEDGED', disposition: 'may_have_written' });
    expect((await fakeState(fake)).orders.filter((o) => o.client_order_id === s.id)).toHaveLength(1);
  });

  test('a partial fill, then the rest on a later read', async () => {
    const s = await sendWith({ partial_fill: { quantity: '1' } }, { quantity: '2' });
    expect(s.result.state).toBe('PARTIALLY_FILLED');
    await fake.control('fake/emit', { kind: 'fill', client_order_id: s.id });
    const ex = createExecutor(s.deps);
    try {
      await ex.pass();
    } finally {
      await ex.release();
    }
    expect(await stateOf(s.id)).toBe('FILLED');
  });
});

describe('UNKNOWN (G7, OD-06)', () => {
  test('no broker record: UNKNOWN, triggers held in the same transaction, it pages, never sent again', async () => {
    const s = await sendWith({ is_error_on_submit: { placed: false } });
    expect(s.result).toEqual({ state: 'UNKNOWN', disposition: 'unknown' });
    expect(UNKNOWN_SCOPE).toBe('ACCOUNT_REDUCING_STRUCTURE_FROZEN');
    expect(await held()).toEqual([`ORDER_OUTCOME_UNKNOWN/ACCOUNT/-`, `ORDER_OUTCOME_UNKNOWN/STRUCTURE/${s.id}`]);
    // The UNKNOWN move and the triggers share one transaction id.
    const tx = await sql<{ same: boolean }>(
      `SELECT (SELECT xmin::text FROM public.order_journal WHERE client_order_id = $1) = ALL (SELECT xmin::text FROM public.trading_trigger WHERE account_id = $2 AND code = 'ORDER_OUTCOME_UNKNOWN' AND cleared_at IS NULL) AS same`,
      [s.id, accountId],
    );
    expect(tx[0]?.same).toBe(true);
    expect(s.logged.some((l) => l.level === 'page' && l.code === 'ORDER_OUTCOME_UNKNOWN')).toBe(true);
    const placedBefore = (await fakeState(fake)).placed_count;
    const ex = createExecutor(s.deps);
    try {
      await ex.pass();
      await ex.pass();
    } finally {
      await ex.release();
    }
    expect((await fakeState(fake)).placed_count).toBe(placedBefore);
    expect(await stateOf(s.id)).toBe('UNKNOWN');
  });

  test('still UNKNOWN after a week of simulated time without broker evidence; nothing resent', async () => {
    const s = await sendWith({ is_error_on_submit: { placed: false } });
    const placedBefore = (await fakeState(fake)).placed_count;
    // The broker unreachable for a week: no lookup can be made, so nothing moves the row.
    const week = 7n * 86_400_000_000n;
    for (const shift of [86_400_000_000n, 3n * 86_400_000_000n, week]) {
      const h = depsFor(db, ALIAS, 1, { dbNow: shiftedDbNow(shift) });
      const ex = createExecutor(h.deps);
      try {
        await ex.pass();
      } finally {
        await ex.release();
      }
    }
    expect(await stateOf(s.id)).toBe('UNKNOWN');
    expect((await fakeState(fake)).placed_count).toBe(placedBefore);
    expect(await held()).toContain('ORDER_OUTCOME_UNKNOWN/ACCOUNT/-');
  });

  test('RECONCILED_ABSENT never before 60 s and a second connection, nor while positions differ', async () => {
    const s = await sendWith({ is_error_on_submit: { placed: false } });
    const passAt = async (shiftS: bigint) => {
      const h = depsFor(db, ALIAS, fake.port, { dbNow: shiftedDbNow(shiftS * 1_000_000n) });
      const ex = createExecutor(h.deps);
      try {
        await ex.pass();
      } finally {
        await ex.release();
      }
    };
    // Lookups at +10 s and +30 s on two connections: under the wait.
    await passAt(10n);
    await passAt(30n);
    expect(await stateOf(s.id)).toBe('UNKNOWN');
    // At +61 s with a position the pre-send record did not have: still UNKNOWN.
    await seedDay(fake, ALIAS, { positions: [{ contract: SHORT(), quantity: '-1', average_price: { currency: 'USD', price: '0.68' } }] });
    await passAt(61n);
    expect(await stateOf(s.id)).toBe('UNKNOWN');
    // The positions back as they were before the send: RECONCILED_ABSENT.
    await seedDay(fake, ALIAS);
    await passAt(62n);
    expect(await stateOf(s.id)).toBe('RECONCILED_ABSENT');
    const lookups = (await db.transaction((tx) => ExecutorRepository.events(tx, accountId, s.id))).filter((e) => e.kind === 'LOOKUP');
    expect(new Set(lookups.map((l) => (JSON.parse(l.evidence) as { connection: string }).connection)).size).toBeGreaterThanOrEqual(3);
    // The trigger stays held: lifting it is a signed command (§5.5).
    expect(await held()).toContain('ORDER_OUTCOME_UNKNOWN/ACCOUNT/-');
    expect(LONG()).toBeDefined();
  });

  test('RECONCILED_PRESENT needs a broker record carrying the client order id; then its state', async () => {
    // Placed, its answer lost, and invisible to a lookup for 20 s of the fake's clock: UNKNOWN first.
    const s = await sendWith({ timeout_after_accept: true, order_not_found_window: { seconds: 20 } }, { callTimeoutMs: 1500 });
    expect(s.result.state).toBe('UNKNOWN');
    const ex = createExecutor(s.deps);
    try {
      await ex.pass();
      expect(await stateOf(s.id)).toBe('UNKNOWN');
      await fake.control('fake/advance_clock', { seconds: 21 });
      await ex.pass();
    } finally {
      await ex.release();
    }
    const moves = (await db.transaction((tx) => ExecutorRepository.events(tx, accountId, s.id))).filter((e) => e.kind === 'TRANSITION').map((e) => e.toState);
    // Step 1g item 6: the account is still REDUCING (the UNKNOWN trigger lifts only by a signed
    // command), so the same pass cancels the entry it found working, once.
    expect(moves.slice(-3)).toEqual(['RECONCILED_PRESENT', 'ACKNOWLEDGED', 'CANCEL_ATTEMPTED']);
  });
});

describe('the absent rule, part by part', () => {
  const at = (s: number) => Instant.parse('2026-12-22T15:00:00.000000Z').plusMicros(BigInt(s) * 1_000_000n);
  const base = {
    sendAttemptedAt: at(0),
    notFound: [
      { connection: 'a', at: at(5) },
      { connection: 'b', at: at(ABSENT_MIN_WAIT_S) },
    ],
    positionsUnchanged: true,
    brokerListsLackId: true,
  };
  test('every part holds: absent', () => {
    expect(absentRule(base)).toEqual([]);
  });
  test('each part alone keeps it UNKNOWN', () => {
    expect(absentRule({ ...base, notFound: [{ connection: 'a', at: at(5) }, { connection: 'a', at: at(70) }] })).toHaveLength(1);
    expect(absentRule({ ...base, notFound: [{ connection: 'a', at: at(70) }] })).toHaveLength(1);
    expect(absentRule({ ...base, notFound: [{ connection: 'a', at: at(5) }, { connection: 'b', at: at(ABSENT_MIN_WAIT_S - 1) }] })).toHaveLength(1);
    expect(absentRule({ ...base, positionsUnchanged: false })).toHaveLength(1);
    expect(absentRule({ ...base, brokerListsLackId: false })).toHaveLength(1);
    expect(absentRule({ ...base, brokerListsLackId: null })).toHaveLength(1);
    expect(absentRule({ ...base, notFound: [] })).toHaveLength(2);
  });
});
