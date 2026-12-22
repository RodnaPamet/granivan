// Exits on real Postgres and the fake broker (Step 1e items 10, 11; §4.7, §6.4.5; G5, G11,
// G25, G38). An exit needs no ticket. It goes while the account is REDUCING and without a
// hard-caps file; it is refused, with its EXIT_* code and a page, when its structure is
// FROZEN or UNKNOWN, unreconciled or reconciled too long ago, its legs or quantity differ
// from the reconciled ones, a working exit exists, there is no venue quote or the price is
// outside the policy, or the account is HALTED. While the ledger is unwritable the record is
// fsynced in the spool first and the account goes REDUCING; when the spool refuses too, the
// exit is held, nothing is sent, and it goes on a later pass once the spool accepts.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Instant } from '@granivan/core';
import type { ExitIntent } from '@granivan/core/schemas/executor.ts';
import { ExecutorRepository, TradingTriggerRepository, type AccountId, type DbClient } from '@granivan/db';
import { LEDGER_RECORD_TYPES, openSpool, type SpoolWriter } from '@granivan/ledger';
import { ioError, recordingFs } from '@granivan/ledger/src/testing/recording-fs.ts';
import { connectAs } from '../../../tests/helpers/db/harness.ts';
import { processName, testDb } from '../../../packages/ledger/tests/lib/ledger-db.ts';
import type { ExecutorDeps } from '../src/deps.ts';
import type { ReconciledStructure, ReconciledStructures } from '../src/reconciled.ts';
import { hardCapsReader } from '../src/hard-caps.ts';
import { createExecutor } from '../src/run.ts';
import { CAPS, LONG, SHORT, accountOf, hardCapsFiles, depsFor, executorDb, fakeState, issueTicket, quote, sealStandIn, seedDay, startTcpFake, type TcpFake } from './fixture.ts';

jest.setTimeout(120_000);

const ALIAS = 'sender-4';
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
const holdTrigger = (code: string, scope: 'ACCOUNT' | 'STRUCTURE', structureId: string | null) =>
  db.transaction((tx) => TradingTriggerRepository.hold(tx, accountId, { code, scope, structureId, once: false }));
const heldCodes = async () => (await sql<{ code: string }>('SELECT code FROM public.trading_trigger WHERE account_id = $1 AND cleared_at IS NULL', [accountId])).map((r) => r.code).sort();
const dbNow = async () => Instant.fromEpochMillis((await db.transaction((tx) => ExecutorRepository.databaseNow(tx))).getTime());

/** The reconciled port the tests give: the structure open as entered, reconciled now. */
function reconciledAs(structureId: string, o: Partial<ReconciledStructure> & { at?: Instant } = {}): ReconciledStructures {
  return {
    of: async (_a, id) => {
      if (id !== structureId) return null;
      return {
        reconciledAt: o.at ?? (await dbNow()),
        openLegs: o.openLegs ?? [
          { contract: SHORT() as never, side: 'SELL', ratio: 1 },
          { contract: LONG() as never, side: 'BUY', ratio: 1 },
        ],
        openQuantity: o.openQuantity ?? '1',
      };
    },
  };
}

function intentFor(structureId: string, over: Partial<ExitIntent> = {}): ExitIntent {
  return {
    schema_version: 1,
    binding: 'paper',
    account_alias: ALIAS,
    structure_id: structureId,
    reason: 'PROFIT_TAKE',
    legs: [
      { contract: SHORT() as never, side: 'BUY', ratio: 1, position_intent: 'CLOSE' },
      { contract: LONG() as never, side: 'SELL', ratio: 1, position_intent: 'CLOSE' },
    ],
    quantity: '1',
    price_policy: 'EXIT_LADDER',
    time_in_force: 'DAY',
    origin: 'rules',
    owner_command_hash: null,
    ...over,
  };
}

/** Sends one entry through a fresh Executor and fills it; its client order id is the structure id. */
async function enteredStructure(): Promise<string> {
  const issued = await issueTicket(ALIAS, accountId, await sealStandIn(accountId));
  const h = depsFor(db, ALIAS, fake.port);
  const ex = createExecutor(h.deps);
  try {
    const r = await ex.pass();
    const out = r.entries.find((e) => e.ticketId === issued.ticketId);
    if (out?.kind !== 'SENT') throw new Error(`entry not sent: ${JSON.stringify(out)}`);
    await fake.control('fake/emit', { kind: 'fill', client_order_id: out.clientOrderId });
    return out.clientOrderId;
  } finally {
    await ex.release();
  }
}

/** One exit through a fresh Executor (no hard-caps file unless given), and what it logged. */
async function exitWith(intent: unknown, over: Partial<ExecutorDeps> = {}) {
  const h = depsFor(db, ALIAS, fake.port, over, null);
  const ex = createExecutor(h.deps);
  try {
    const out = await ex.exit(intent);
    return { out, logged: h.logged, ex };
  } finally {
    await ex.release();
  }
}

const placedExits = async (structureId: string) => {
  const rows = await db.transaction((tx) => ExecutorRepository.journalOfStructure(tx, accountId, structureId));
  return rows.filter((r) => r.intent === 'EXIT');
};

let structure: string;

beforeAll(async () => {
  accountId = await accountOf(ALIAS);
  db = executorDb();
  fake = await startTcpFake('ibkr');
  await seedDay(fake, ALIAS);
  structure = await enteredStructure();
});
afterAll(async () => {
  await fake.stop();
  await db.close();
});
beforeEach(async () => {
  await seedDay(fake, ALIAS);
  await clearTriggers();
});

describe('an exit goes where an entry would not (G11)', () => {
  test('while REDUCING, without a hard-caps file: one limit combination at the policy price, sealed before the send', async () => {
    const s = await enteredStructure();
    await holdTrigger('ORDER_OUTCOME_UNKNOWN', 'ACCOUNT', null);
    const { out, logged } = await exitWith(intentFor(s), { reconciled: reconciledAs(s) });
    expect(out.kind).toBe('SENT');
    if (out.kind !== 'SENT') return;
    const order = (await fakeState(fake)).orders.find((o) => o.client_order_id === out.clientOrderId);
    // One BAG at a limit (G5): mid 0.19 debit, on the tick.
    expect(order).toMatchObject({ quantity: '1', net_limit: { currency: 'USD', price: '0.19' }, price_effect: 'DEBIT', time_in_force: 'DAY' });
    // The order as sent is the intent's checked legs, field by field, as one combination.
    expect(order?.legs).toEqual(intentFor(s).legs.map((l) => expect.objectContaining({ side: l.side, ratio: l.ratio, position_intent: 'CLOSE', contract: expect.objectContaining({ strike: l.contract.strike }) })));
    const row = await db.transaction((tx) => ExecutorRepository.journalRow(tx, accountId, out.clientOrderId));
    expect(row).toMatchObject({ intent: 'EXIT', ticketId: null, structureId: s, origin: 'rules' });
    expect(row?.exitIntentHash).toMatch(/^[0-9a-f]{64}$/);
    // The record was sealed with SEND_ATTEMPTED (G6, G25): the chain carries executor.order for it.
    const sealed = await sql<{ n: number }>("SELECT count(*)::int AS n FROM public.ledger_record WHERE type = 'executor.order' AND payload::jsonb->>'client_order_id' = $1", [out.clientOrderId]);
    expect(sealed[0]?.n).toBe(1);
    expect(logged.some((l) => l.event === 'executor.exit_sent')).toBe(true);
  });

  test('a tampered hard-caps file refuses entries but still lets a due exit go', async () => {
    const s = await enteredStructure();
    const files = hardCapsFiles(CAPS(ALIAS));
    const signed = JSON.parse(readFileSync(files.file, 'utf8')) as { body: { max_contracts: number } };
    signed.body.max_contracts = 50;
    writeFileSync(files.file, JSON.stringify(signed));
    const hardCaps = hardCapsReader(files.file, files.secretsRoot, files.entry);
    expect(await hardCaps()).toMatchObject({ ok: false });
    const { out } = await exitWith(intentFor(s), { reconciled: reconciledAs(s), hardCaps });
    expect(out.kind).toBe('SENT');
  });

  test('the account HALTED refuses the exit: TRADING_STATE_FORBIDS, paged', async () => {
    await holdTrigger('HALT', 'ACCOUNT', null);
    const before = (await fakeState(fake)).placed_count;
    const { out, logged } = await exitWith(intentFor(structure), { reconciled: reconciledAs(structure) });
    expect(out).toMatchObject({ kind: 'REFUSED', code: 'TRADING_STATE_FORBIDS' });
    expect(logged.some((l) => l.level === 'page' && l.code === 'TRADING_STATE_FORBIDS')).toBe(true);
    expect((await fakeState(fake)).placed_count).toBe(before);
  });
});

describe('§6.4.5: each failed check refuses with its code, pages, and sends nothing', () => {
  const cases: [string, () => Promise<{ intent: unknown; over: Partial<ExecutorDeps> }>, string][] = [
    ['a structure FROZEN', async () => {
      await holdTrigger('ORDER_OUTCOME_UNKNOWN', 'STRUCTURE', structure);
      return { intent: intentFor(structure), over: { reconciled: reconciledAs(structure) } };
    }, 'EXIT_STRUCTURE_FROZEN'],
    ['a structure the journal does not know', async () => ({ intent: intentFor('no-such-structure'), over: { reconciled: reconciledAs('no-such-structure') } }), 'EXIT_STRUCTURE_UNKNOWN'],
    ['no broker reconciliation (the production port before Step 1e2)', async () => ({ intent: intentFor(structure), over: {} }), 'EXIT_RECON_STALE'],
    ['a reconciliation older than exit_recon_max_age_s', async () => ({ intent: intentFor(structure), over: { reconciled: reconciledAs(structure, { at: (await dbNow()).plusMicros(-301_000_000n) }) } }), 'EXIT_RECON_STALE'],
    ['legs that are not the open legs reversed', async () => ({
      intent: intentFor(structure, { legs: [{ contract: SHORT() as never, side: 'SELL', ratio: 1, position_intent: 'CLOSE' }, { contract: LONG() as never, side: 'SELL', ratio: 1, position_intent: 'CLOSE' }] }),
      over: { reconciled: reconciledAs(structure) },
    }), 'EXIT_LEGS_MISMATCH'],
    ['a leg missing', async () => ({ intent: intentFor(structure, { legs: [{ contract: SHORT() as never, side: 'BUY', ratio: 1, position_intent: 'CLOSE' }] }), over: { reconciled: reconciledAs(structure) } }), 'EXIT_LEGS_MISMATCH'],
    ['a leg that opens', async () => ({
      intent: intentFor(structure, { legs: [{ contract: SHORT() as never, side: 'BUY', ratio: 1, position_intent: 'OPEN' }, { contract: LONG() as never, side: 'SELL', ratio: 1, position_intent: 'CLOSE' }] }),
      over: { reconciled: reconciledAs(structure) },
    }), 'EXIT_LEGS_MISMATCH'],
    ['more than the open quantity', async () => ({ intent: intentFor(structure, { quantity: '2' }), over: { reconciled: reconciledAs(structure) } }), 'EXIT_QUANTITY_EXCEEDS_OPEN'],
    ['no venue quote for a leg', async () => {
      await seedDay(fake, ALIAS, { quotes: [quote(SHORT(), '0.68', '0.72')] });
      return { intent: intentFor(structure), over: { reconciled: reconciledAs(structure) } };
    }, 'EXIT_NO_VENUE_QUOTE'],
    ['a quote that is not IBKR real time', async () => {
      await seedDay(fake, ALIAS, { quotes: [quote(SHORT(), '0.68', '0.72', { src: 'ibkr', feed: 'ibkr_delayed', licence: 'IBKR', quality: 'stale', plumbing_only: false }), quote(LONG(), '0.49', '0.53')] });
      return { intent: intentFor(structure), over: { reconciled: reconciledAs(structure) } };
    }, 'EXIT_NO_VENUE_QUOTE'],
    ['a price beyond the policy (a debit above the width)', async () => {
      await seedDay(fake, ALIAS, { quotes: [quote(SHORT(), '5.50', '5.60'), quote(LONG(), '0.01', '0.03')] });
      return { intent: intentFor(structure, { price_policy: 'FLATTEN' }), over: { reconciled: reconciledAs(structure) } };
    }, 'EXIT_PRICE_OUTSIDE_POLICY'],
    ['another account', async () => ({ intent: intentFor(structure, { account_alias: 'sender-5' }), over: { reconciled: reconciledAs(structure) } }), 'WRONG_ACCOUNT'],
    ['an intent out of schema', async () => ({ intent: { ...intentFor(structure), price_policy: 'MARKET' }, over: { reconciled: reconciledAs(structure) } }), 'SCHEMA_INVALID'],
  ];

  test.each(cases)('%s', async (_name, setup, code) => {
    const { intent, over } = await setup();
    const before = (await fakeState(fake)).placed_count;
    const exitsBefore = (await placedExits(structure)).length;
    const { out, logged } = await exitWith(intent, over);
    expect(out).toMatchObject({ kind: 'REFUSED', code });
    expect(logged.some((l) => l.level === 'page' && l.code === code)).toBe(true);
    expect((await fakeState(fake)).placed_count).toBe(before);
    expect((await placedExits(structure)).length).toBe(exitsBefore);
  });

  test('a structure with an UNKNOWN order is refused EXIT_STRUCTURE_UNKNOWN', async () => {
    const s = await enteredStructure();
    // An exit the broker never answered and has no record of: UNKNOWN (G7).
    await fake.control('fake/configure', { faults: { is_error_on_submit: { placed: false } } });
    let first;
    try {
      first = await exitWith(intentFor(s), { reconciled: reconciledAs(s) });
    } finally {
      await fake.control('fake/configure', { faults: { is_error_on_submit: false } });
    }
    expect(first.out).toMatchObject({ kind: 'SENT', result: { state: 'UNKNOWN' } });
    const before = (await fakeState(fake)).placed_count;
    const { out, logged } = await exitWith(intentFor(s), { reconciled: reconciledAs(s) });
    expect(out).toMatchObject({ kind: 'REFUSED', code: 'EXIT_STRUCTURE_UNKNOWN' });
    expect(logged.some((l) => l.level === 'page' && l.code === 'EXIT_STRUCTURE_UNKNOWN')).toBe(true);
    expect((await fakeState(fake)).placed_count).toBe(before);
  });
});

describe('entering REDUCING or HALTED (Step 1g item 6, §5.4)', () => {
  test.each(['RECONCILIATION_BREAK', 'HALT'])('%s cancels every working entry once and leaves the resting profit-take', async (code) => {
    // A filled structure with its profit-take resting at the broker, and a second entry working.
    const s = await enteredStructure();
    const { out: exitOut } = await exitWith(intentFor(s), { reconciled: reconciledAs(s) });
    expect(exitOut.kind).toBe('SENT');
    const issued = await issueTicket(ALIAS, accountId, await sealStandIn(accountId));
    const h = depsFor(db, ALIAS, fake.port);
    const ex = createExecutor(h.deps);
    try {
      const sent = (await ex.pass()).entries.find((e) => e.ticketId === issued.ticketId);
      if (sent?.kind !== 'SENT') throw new Error('the second entry was not sent');
      const working = sent.clientOrderId;
      const cancels = async () => (await fakeState(fake)).calls.filter((c) => c === 'cancel_order').length;
      const before = await cancels();
      await db.transaction((tx) => TradingTriggerRepository.hold(tx, accountId, { code, scope: 'ACCOUNT', structureId: null, once: false }));

      const report = await ex.pass();
      expect(report.cancelled?.map((c) => c.clientOrderId)).toEqual([working]);
      const row = await db.transaction((tx) => ExecutorRepository.journalRow(tx, accountId, working));
      expect(row?.state).toBe('CANCEL_ATTEMPTED');
      const st = await fakeState(fake);
      expect(st.orders.find((o) => o.client_order_id === working)?.status).toBe('CANCELED');
      // The profit-take rests untouched: still working at the broker, no cancel named it.
      const exits = await placedExits(s);
      expect(exits.map((e) => e.state)).toEqual(['ACKNOWLEDGED']);
      expect(st.orders.find((o) => o.client_order_id === exits[0]?.clientOrderId)?.status).not.toBe('CANCELED');
      expect((await cancels()) - before).toBe(1);

      // Never resent: the next pass settles it on the broker's record and cancels nothing.
      const again = await ex.pass();
      expect(again.cancelled).toEqual([]);
      expect((await cancels()) - before).toBe(1);
    } finally {
      await ex.release();
    }
  });
});

describe('at most one working exit per structure (G38)', () => {
  test('a second exit while the first works is refused EXIT_WORKING_EXIT_EXISTS', async () => {
    const s = await enteredStructure();
    const first = await exitWith(intentFor(s), { reconciled: reconciledAs(s) });
    expect(first.out.kind).toBe('SENT');
    const second = await exitWith(intentFor(s), { reconciled: reconciledAs(s) });
    expect(second.out).toMatchObject({ kind: 'REFUSED', code: 'EXIT_WORKING_EXIT_EXISTS' });
    expect((await placedExits(s)).length).toBe(1);
  });
});

describe('the ledger unwritable (G25)', () => {
  let spoolRoot: string;
  let writer: SpoolWriter | null = null;
  const fs = recordingFs();
  afterEach(async () => {
    fs.hooks = {};
    await writer?.close();
    writer = null;
  });
  const open = async () => {
    spoolRoot = mkdtempSync(path.join(tmpdir(), 'granivan-executor-spool-'));
    writer = await openSpool({ spoolRoot, binding: 'paper', database: testDb('paper').name, processName: processName(), registry: LEDGER_RECORD_TYPES, fs });
    return writer;
  };

  test('the record fsynced in the spool first, the exit sent, the account REDUCING with a page', async () => {
    const s = await enteredStructure();
    const spool = await open();
    const opened = fs.calls.length;
    let atAttempt: string[] = [];
    const { out, logged } = await exitWith(intentFor(s), {
      reconciled: reconciledAs(s),
      ledgerWritable: async () => false,
      spool,
      hooks: { afterCommit: (st) => void (st === 'SEND_ATTEMPTED' && (atAttempt = fs.calls.slice(opened))) },
    });
    expect(out.kind).toBe('SENT');
    if (out.kind !== 'SENT') return;
    expect(await heldCodes()).toContain('LEDGER_UNWRITABLE');
    expect(logged.some((l) => l.level === 'page' && l.code === 'LEDGER_UNWRITABLE')).toBe(true);
    const events = await db.transaction((tx) => ExecutorRepository.events(tx, accountId, out.clientOrderId));
    const attempted = events.find((e) => e.toState === 'SEND_ATTEMPTED');
    expect(JSON.parse(attempted?.evidence ?? '{}')).toMatchObject({ record: 'spool' });
    // The spool holds the record, not the ledger (its sealer seals it later).
    const sealed = await sql<{ n: number }>("SELECT count(*)::int AS n FROM public.ledger_record WHERE type = 'executor.order' AND payload::jsonb->>'client_order_id' = $1", [out.clientOrderId]);
    expect(sealed[0]?.n).toBe(0);
    // The record's line was written and fsynced before SEND_ATTEMPTED committed, so before the send.
    expect(atAttempt.some((c) => c.startsWith('write '))).toBe(true);
    expect(atAttempt.some((c) => c.startsWith('fsync '))).toBe(true);
  });

  test('the spool refusing too: held, nothing sent, NEVER_SENT, paged; sent on the pass after the spool accepts', async () => {
    const s = await enteredStructure();
    const spool = await open();
    fs.hooks.beforeWrite = () => {
      throw ioError('ENOSPC');
    };
    const before = (await fakeState(fake)).placed_count;
    const h = depsFor(db, ALIAS, fake.port, { reconciled: reconciledAs(s), ledgerWritable: async () => false, spool }, null);
    const ex = createExecutor(h.deps);
    try {
      const out = await ex.exit(intentFor(s));
      expect(out).toMatchObject({ kind: 'HELD', code: 'LEDGER_SPOOL_UNWRITABLE' });
      expect((await fakeState(fake)).placed_count).toBe(before);
      const exits = await placedExits(s);
      expect(exits.map((r) => r.state)).toEqual(['NEVER_SENT']);
      expect(h.logged.some((l) => l.level === 'page' && l.code === 'LEDGER_SPOOL_UNWRITABLE')).toBe(true);
      // Still refusing: held again on the next pass.
      const again = await ex.pass();
      expect(again.exits).toEqual([expect.objectContaining({ kind: 'HELD' })]);
      fs.hooks = {};
      const after = await ex.pass();
      expect(after.exits).toEqual([expect.objectContaining({ kind: 'SENT' })]);
      expect((await fakeState(fake)).placed_count).toBe(before + 1);
      // One working exit at the end; the held attempts are NEVER_SENT.
      const states = (await placedExits(s)).map((r) => r.state).sort();
      expect(states.filter((x) => x === 'NEVER_SENT')).toHaveLength(2);
      expect(states.filter((x) => x !== 'NEVER_SENT')).toHaveLength(1);
    } finally {
      await ex.release();
    }
  });
});
