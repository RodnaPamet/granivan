// The Executor's entries on real Postgres and the fake broker over TCP, in both
// personalities (Step 1e items 1 to 4, 7 to 9, 11; G5, G6, G7, G8, G16, G25, G41, G48):
// - a ticketed SPY vertical is journalled RESERVED, then SEND_ATTEMPTED with its sealed
//   `executor.order` record, then sent once and settled on the broker's record; the order as
//   sent equals the ticket field by field, at the fresh mid rounded down to the tick;
// - every refusal code of the entry path sends nothing, and a final one is recorded once;
// - each hard cap breaks on its own mutation, pages and sets REDUCING;
// - two Executors on one database: the second reserves and sends nothing (LEASE_NOT_HELD).
import { Instant, canonicalJsonText, parseJson } from '@granivan/core';
import { ExecutorOrderRecord } from '@granivan/core/schemas/executor.ts';
import type { TicketBody } from '@granivan/core/schemas/validator.ts';
import { ExecutorRepository, type AccountId, type DbClient } from '@granivan/db';
import { connectAs, dbClientAs } from '../../../tests/helpers/db/harness.ts';
import { enterOne } from '../src/entry.ts';
import { createExecutor } from '../src/run.ts';
import { passSession } from '../src/session.ts';
import {
  CAPS,
  FAKE_START,
  LONG,
  SHORT,
  accountOf,
  depsFor,
  executorDb,
  fakeState,
  fixedClock,
  hardCapsFiles,
  issueTicket,
  quote,
  sealStandIn,
  seedDay,
  startTcpFake,
  type Personality,
  type TcpFake,
} from './fixture.ts';
import { hardCapsReader } from '../src/hard-caps.ts';
import { generateKeyPairPem, privateKeyFromPem } from '@granivan/core';

jest.setTimeout(120_000);

const ALIAS = 'sender-1';
let accountId: AccountId;
let db: DbClient;
const fakes: Partial<Record<Personality, TcpFake>> = {};

async function sql<T extends Record<string, unknown>>(text: string, values: unknown[] = []): Promise<T[]> {
  const c = await connectAs('executor', 'paper');
  try {
    return await c.query<T>(text, values);
  } finally {
    await c.close();
  }
}

/** Clears the account's held triggers, as the executor role may (§3.4): each case starts ACTIVE. */
async function clearTriggers(): Promise<void> {
  await sql('UPDATE public.trading_trigger SET cleared_at = clock_timestamp() WHERE account_id = $1 AND cleared_at IS NULL', [accountId]);
}

async function heldCodes(): Promise<string[]> {
  return (await sql<{ code: string; scope: string }>('SELECT code, scope FROM public.trading_trigger WHERE account_id = $1 AND cleared_at IS NULL ORDER BY code, scope', [accountId])).map((r) => `${r.code}/${r.scope}`);
}

async function refusalOf(ticketId: string): Promise<string | null> {
  return db.transaction((tx) => ExecutorRepository.refusalOf(tx, accountId, ticketId));
}

async function pendingRow(ticketId: string) {
  const rows = await db.transaction((tx) => ExecutorRepository.pendingTickets(tx, accountId, 100));
  const row = rows.find((r) => r.ticketId === ticketId);
  if (row === undefined) throw new Error('the ticket is not pending');
  return row;
}

beforeAll(async () => {
  accountId = await accountOf(ALIAS);
  db = executorDb();
  fakes.ibkr = await startTcpFake('ibkr');
  fakes.alpaca = await startTcpFake('alpaca');
});

afterAll(async () => {
  await fakes.ibkr?.stop();
  await fakes.alpaca?.stop();
  await db.close();
});

beforeEach(async () => {
  await clearTriggers();
});

const fake = (p: Personality): TcpFake => fakes[p] as TcpFake;

describe.each(['ibkr', 'alpaca'] as const)('the %s personality', (personality) => {
  test('a ticketed SPY vertical is journalled, sealed, sent once and settled on the broker record', async () => {
    const f = fake(personality);
    await seedDay(f, ALIAS);
    const before = (await fakeState(f)).placed_count;
    const proposal = await sealStandIn(accountId);
    const issued = await issueTicket(ALIAS, accountId, proposal);
    const h = depsFor(db, ALIAS, f.port);
    const ex = createExecutor(h.deps);
    try {
      const report = await ex.pass();
      expect(report.leaseHeld).toBe(true);
      const mine = report.entries.find((e) => e.ticketId === issued.ticketId);
      expect(mine?.kind).toBe('SENT');
      if (mine?.kind !== 'SENT') return;
      expect(mine.result).toEqual({ state: 'ACKNOWLEDGED', disposition: 'may_have_written' });
      const id = mine.clientOrderId;
      expect(id).toMatch(/^paper-0-[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

      // The journal walked RESERVED → SEND_ATTEMPTED → ACKNOWLEDGED, each with its evidence.
      const events = await db.transaction((tx) => ExecutorRepository.events(tx, accountId, id));
      expect(events.filter((e) => e.kind === 'TRANSITION').map((e) => `${e.fromState ?? '-'}>${e.toState ?? '-'}`)).toEqual(['->RESERVED', 'RESERVED>SEND_ATTEMPTED', 'SEND_ATTEMPTED>ACKNOWLEDGED']);
      const row = await db.transaction((tx) => ExecutorRepository.journalRow(tx, accountId, id));
      expect([row?.state, row?.ticketId, row?.structureId, row?.restoreEpoch, row?.intent]).toEqual(['ACKNOWLEDGED', issued.ticketId, id, 0, 'ENTRY']);
      expect(row?.sendAttemptedAt).not.toBeNull();

      // Sent once, and the order as sent equals the ticket field by field (G5).
      const st = await fakeState(f);
      expect(st.placed_count - before).toBe(1);
      const sent = st.orders.find((o) => o.client_order_id === id);
      const t = issued.body;
      expect(sent?.legs).toEqual(t.legs);
      expect([sent?.quantity, sent?.price_effect, sent?.time_in_force]).toEqual([t.quantity, t.price_effect, t.time_in_force]);
      // Fresh mid 0.19 rounded down to the tick, inside [worst 0.15, net limit 0.19].
      expect(sent?.net_limit).toEqual({ currency: 'USD', price: '0.19' });

      // The send record is sealed on the account's chain, naming the VenueQuote's bytes.
      const recs = await sql<{ payload: string; payload_refs: string }>("SELECT payload::text AS payload, payload_refs::text AS payload_refs FROM public.ledger_record WHERE chain_id = $1 AND type = 'executor.order'", [accountId]);
      const rec = recs.map((r) => ExecutorOrderRecord.parse(parseJson(r.payload))).find((r) => r.client_order_id === id);
      expect(rec?.order.legs).toEqual(t.legs);
      expect([rec?.ticket_id, rec?.intent, rec?.structure_id, rec?.order.order_type, rec?.order.account_ref]).toEqual([issued.ticketId, 'ENTRY', id, 'LIMIT', ALIAS]);
      expect(row?.venueQuoteSha256).toBe(rec?.venue_quote_sha256);
      const blob = await sql<{ n: number }>('SELECT count(*)::int AS n FROM public.vendor_blob_ibkr WHERE sha256 = $1', [rec?.venue_quote_sha256]);
      expect(blob[0]?.n).toBe(1);

      // The nonce is consumed; the ticket is not pending again; a second pass sends nothing.
      const again = await ex.pass();
      expect(again.entries).toEqual([]);
      expect((await fakeState(f)).placed_count - before).toBe(1);
    } finally {
      await ex.release();
    }
  });
});

test("the alpaca personality's own indicative quote never prices an order: QUOTE_STALE (G16)", async () => {
  const f = fake('alpaca');
  const tags = { src: 'alpaca', feed: 'alpaca_indicative', licence: 'ALPACA_MSA', quality: 'indicative', plumbing_only: true };
  await seedDay(f, ALIAS, { quotes: [quote(SHORT(), '0.68', '0.72', tags), quote(LONG(), '0.49', '0.53', tags)] });
  const issued = await issueTicket(ALIAS, accountId, await sealStandIn(accountId));
  const h = depsFor(db, ALIAS, f.port);
  const ex = createExecutor(h.deps);
  try {
    const r = await ex.pass();
    expect(r.entries.find((e) => e.ticketId === issued.ticketId)).toMatchObject({ code: 'QUOTE_STALE', final: true });
    expect(await refusalOf(issued.ticketId)).toBe('QUOTE_STALE');
  } finally {
    await ex.release();
  }
});

type IssueOpts = NonNullable<Parameters<typeof issueTicket>[3]>;
type Body = TicketBody;

/** Runs one ticket through a fresh Executor; returns the outcome and what the fake placed. */
async function runOne(o: {
  edit?: IssueOpts['edit'];
  tamper?: IssueOpts['tamper'];
  key?: Uint8Array;
  proposal?: string;
  ttlS?: number;
  over?: Parameters<typeof depsFor>[3];
  caps?: Parameters<typeof depsFor>[4];
  quotes?: Record<string, unknown>[];
}) {
  const f = fake('ibkr');
  await seedDay(f, ALIAS, o.quotes === undefined ? {} : { quotes: o.quotes });
  const before = (await fakeState(f)).placed_count;
  const issued = await issueTicket(ALIAS, accountId, o.proposal ?? (await sealStandIn(accountId)), {
    ...(o.edit === undefined ? {} : { edit: o.edit }),
    ...(o.tamper === undefined ? {} : { tamper: o.tamper }),
    ...(o.key === undefined ? {} : { key: o.key }),
    ...(o.ttlS === undefined ? {} : { ttlS: o.ttlS }),
  });
  const h = depsFor(db, ALIAS, f.port, o.over ?? {}, o.caps === undefined ? CAPS(ALIAS) : o.caps);
  const ex = createExecutor(h.deps);
  try {
    const r = await ex.pass();
    const out = r.entries.find((e) => e.ticketId === issued.ticketId);
    // What reached the broker from this ticket: its journal rows' orders at the fake.
    const ids = (await sql<{ client_order_id: string }>('SELECT client_order_id FROM public.order_journal WHERE ticket_id = $1', [issued.ticketId])).map((x) => x.client_order_id);
    const placed = (await fakeState(f)).orders.filter((x) => ids.includes(x.client_order_id)).length;
    void before;
    return { out, issued, placed, logged: h.logged, refusal: await refusalOf(issued.ticketId) };
  } finally {
    await ex.release();
  }
}

describe('each refusal of the entry path sends nothing', () => {
  test('TICKET_INVALID: a tampered body, another key, another account', async () => {
    const other = privateKeyFromPem(generateKeyPairPem().privatePem);
    for (const o of [
      { tamper: (s: Record<string, unknown>) => ({ ...s, body: { ...(s['body'] as object), quantity: '2' } }) },
      { key: other },
      { tamper: (s: Record<string, unknown>) => ({ ...s, signature: '0'.repeat(128) }) },
    ]) {
      const r = await runOne(o);
      expect([r.out?.kind, r.out?.kind === 'REFUSED' ? r.out.code : null, r.placed, r.refusal]).toEqual(['REFUSED', 'TICKET_INVALID', 0, 'TICKET_INVALID']);
    }
  });

  test('TICKET_EXPIRED on the database clock, whatever the process clock says', async () => {
    const r = await runOne({ ttlS: 1, over: { dbNow: async (tx) => (await (await import('../src/deps.ts')).dbClockOf(tx)).plusMicros(2_000_000n) } });
    expect([r.out?.kind === 'REFUSED' ? r.out.code : null, r.placed, r.refusal]).toEqual(['TICKET_EXPIRED', 0, 'TICKET_EXPIRED']);
  });

  test('NONCE_USED: a replayed ticket reserves and sends nothing', async () => {
    const f = fake('ibkr');
    await seedDay(f, ALIAS);
    const issued = await issueTicket(ALIAS, accountId, await sealStandIn(accountId));
    const h = depsFor(db, ALIAS, f.port);
    const ex = createExecutor(h.deps);
    try {
      const row = await pendingRow(issued.ticketId);
      await ex.pass();
      const before = (await fakeState(f)).placed_count;
      const session = passSession(h.deps.orders);
      try {
        const replay = await enterOne(h.deps, ex.state, session, accountId, row);
        expect(replay).toMatchObject({ kind: 'REFUSED', code: 'NONCE_USED', final: true });
      } finally {
        await session.close();
      }
      expect((await fakeState(f)).placed_count).toBe(before);
    } finally {
      await ex.release();
    }
  });

  test('DATA_NOT_DECISION_GRADE: a plumbing_only ticket at LIVE (G16)', async () => {
    // An Executor of binding live, asked directly (this paper clone has no LIVE account row).
    const f = fake('ibkr');
    await seedDay(f, ALIAS);
    const live = (b: Body): Body => ({ ...b, binding: 'live' as const });
    for (const [plumbing, refused] of [
      [true, true],
      [false, false],
    ] as const) {
      const issued = await issueTicket(ALIAS, accountId, await sealStandIn(accountId), { edit: (b: Body) => ({ ...live(b), plumbing_only: plumbing }) });
      const h = depsFor(db, ALIAS, f.port, { binding: 'live' });
      const ex = createExecutor(h.deps);
      const session = passSession(h.deps.orders);
      try {
        const out = await enterOne(h.deps, ex.state, session, accountId, await pendingRow(issued.ticketId));
        expect(out.kind).toBe('REFUSED');
        expect(out.kind === 'REFUSED' && out.code === 'DATA_NOT_DECISION_GRADE').toBe(refused);
      } finally {
        await session.close();
      }
    }
  });

  test('APPROVAL_SIGNATURE_MISSING: a ticket naming an approval v0 cannot verify', async () => {
    const r = await runOne({ edit: (b: Body) => ({ ...b, approval_request_hash: 'e'.repeat(64) }) });
    expect([r.out?.kind === 'REFUSED' ? r.out.code : null, r.placed]).toEqual(['APPROVAL_SIGNATURE_MISSING', 0]);
  });

  test('TRADING_STATE_FORBIDS: a held trigger reads REDUCING', async () => {
    await sql("INSERT INTO public.trading_trigger (account_id, code, scope, structure_id) VALUES ($1, 'CLOCK_SKEW', 'ACCOUNT', NULL)", [accountId]);
    const r = await runOne({});
    expect([r.out?.kind === 'REFUSED' ? r.out.code : null, r.placed]).toEqual(['TRADING_STATE_FORBIDS', 0]);
  });

  test('HARD_CAPS_UNVERIFIED: a missing file, a tampered file, a missing public key; it pages', async () => {
    for (const files of [
      hardCapsFiles(null),
      hardCapsFiles(CAPS(ALIAS), { text: canonicalJsonText({ schema_version: 1, body: CAPS(ALIAS, { max_contracts: 99 }), signature: 'a'.repeat(128) }) }),
      hardCapsFiles(CAPS(ALIAS), { publicPem: null }),
    ]) {
      const r = await runOne({ over: { hardCaps: hardCapsReader(files.file, files.secretsRoot, files.entry) } });
      expect([r.out?.kind === 'REFUSED' ? r.out.code : null, r.placed]).toEqual(['HARD_CAPS_UNVERIFIED', 0]);
      expect(r.logged.some((l) => l.level === 'page' && l.code === 'HARD_CAPS_UNVERIFIED')).toBe(true);
    }
  });

  test('LEDGER_UNWRITABLE: entries stop and the account is REDUCING (G25)', async () => {
    const r = await runOne({ over: { ledgerWritable: async () => false } });
    expect([r.out?.kind === 'REFUSED' ? r.out.code : null, r.placed]).toEqual(['LEDGER_UNWRITABLE', 0]);
    expect(await heldCodes()).toEqual(['LEDGER_UNWRITABLE/ACCOUNT']);
  });

  test("GATEWAY_RESTART_WINDOW: nothing is reserved inside the gateway's restart window", async () => {
    // 23:47 New York time on 2026-12-14 (EST, UTC−5).
    const r = await runOne({ over: { clock: fixedClock(Instant.parse('2026-12-15T04:47:00.000000Z')) } });
    expect([r.out?.kind === 'REFUSED' ? r.out.code : null, r.placed]).toEqual(['GATEWAY_RESTART_WINDOW', 0]);
  });

  test('QUOTE_STALE: a leg without a bid, a stale record, an old receipt', async () => {
    for (const o of [
      { quotes: [quote(SHORT(), null, '0.72'), quote(LONG(), '0.49', '0.53')] },
      { quotes: [quote(SHORT(), '0.68', '0.72', { src: 'ibkr', feed: 'ibkr_delayed', licence: 'IBKR', quality: 'stale', plumbing_only: false }), quote(LONG(), '0.49', '0.53')] },
      { over: { clock: fixedClock(FAKE_START.plusMicros(11_000_000n)) } },
    ]) {
      const r = await runOne(o);
      expect([r.out?.kind === 'REFUSED' ? r.out.code : null, r.placed]).toEqual(['QUOTE_STALE', 0]);
    }
  });

  test('LIMIT_OUTSIDE_BAND: the fresh mid below the ticket worst price', async () => {
    const r = await runOne({ quotes: [quote(SHORT(), '0.60', '0.64'), quote(LONG(), '0.49', '0.53')] });
    expect([r.out?.kind === 'REFUSED' ? r.out.code : null, r.placed]).toEqual(['LIMIT_OUTSIDE_BAND', 0]);
  });

  test('a fresh mid above the ticket net limit is held at the net limit', async () => {
    const r = await runOne({ quotes: [quote(SHORT(), '0.78', '0.82'), quote(LONG(), '0.49', '0.53')] });
    expect(r.out?.kind).toBe('SENT');
    const st = await fakeState(fake('ibkr'));
    const sent = st.orders.find((o) => r.out?.kind === 'SENT' && o.client_order_id === r.out.clientOrderId);
    expect(sent?.net_limit).toEqual({ currency: 'USD', price: '0.19' });
  });

  test('CYCLE_RECORD_NOT_SEALED: a ticket whose cycle record is not in the ledger reserves and sends nothing', async () => {
    const r = await runOne({ proposal: 'c'.repeat(64) });
    expect([r.out?.kind === 'REFUSED' ? r.out.code : null, r.placed, r.refusal]).toEqual(['CYCLE_RECORD_NOT_SEALED', 0, 'CYCLE_RECORD_NOT_SEALED']);
    const nonces = await sql<{ n: number }>('SELECT count(*)::int AS n FROM public.ticket_nonce WHERE nonce = $1', [r.issued.body.nonce]);
    expect(nonces[0]?.n).toBe(0);
  });

  test('a seal that cannot be read reserves and sends nothing, and the ticket stays pending', async () => {
    // The database answers every query but the ledger's: the lookup fails, as a lost grant would.
    const failing: typeof db = {
      ...db,
      transaction: (fn) =>
        db.transaction((tx) =>
          fn(
            new Proxy(tx, {
              get(t, k, r) {
                const v = Reflect.get(t, k, r) as unknown;
                if (k !== '$queryRaw' || typeof v !== 'function') return v;
                return (q: TemplateStringsArray, ...rest: unknown[]) => {
                  if (q.join('?').includes('ledger_record')) throw Object.assign(new Error('permission denied'), { code: '42501' });
                  return (v as (...a: unknown[]) => unknown).call(t, q, ...rest);
                };
              },
            }),
          ),
        ),
    };
    const r = await runOne({ over: { db: failing } });
    expect([r.out?.kind === 'REFUSED' ? [r.out.code, r.out.final] : null, r.placed, r.refusal]).toEqual([['CYCLE_RECORD_NOT_SEALED', false], 0, null]);
    const nonces = await sql<{ n: number }>('SELECT count(*)::int AS n FROM public.ticket_nonce WHERE nonce = $1', [r.issued.body.nonce]);
    expect(nonces[0]?.n).toBe(0);
  });

  test('BROKER_READ_FAILED: an order service that does not answer is transient; the ticket stays pending', async () => {
    const f = fake('ibkr');
    const issued = await issueTicket(ALIAS, accountId, await sealStandIn(accountId));
    const h = depsFor(db, ALIAS, 1); // nothing listens on port 1
    const ex = createExecutor(h.deps);
    try {
      const r = await ex.pass();
      expect(r.entries.find((e) => e.ticketId === issued.ticketId)).toMatchObject({ code: 'BROKER_READ_FAILED', final: false });
      expect(await refusalOf(issued.ticketId)).toBeNull();
    } finally {
      await ex.release();
    }
    // The next Executor sends it.
    await seedDay(f, ALIAS);
    const h2 = depsFor(db, ALIAS, f.port);
    const ex2 = createExecutor(h2.deps);
    try {
      expect((await ex2.pass()).entries.find((e) => e.ticketId === issued.ticketId)?.kind).toBe('SENT');
    } finally {
      await ex2.release();
    }
  });

  test('SEND_BLOCKED: a trading state that cannot be read sends nothing and sets SEND_BLOCKED', async () => {
    const f = fake('ibkr');
    await seedDay(f, ALIAS);
    const issued = await issueTicket(ALIAS, accountId, await sealStandIn(accountId));
    const row = await pendingRow(issued.ticketId);
    // A client whose role holds no grant on the trading state, the lease or the journal.
    const closed = dbClientAs('validator_review', 'paper');
    const h = depsFor(closed, ALIAS, f.port);
    const ex = createExecutor(h.deps);
    const session = passSession(h.deps.orders);
    try {
      const out = await enterOne(h.deps, ex.state, session, accountId, row);
      expect(out).toMatchObject({ kind: 'REFUSED', code: 'SEND_BLOCKED' });
      expect(ex.state.sendBlocked).toBe(true);
      expect(h.logged.some((l) => l.level === 'page' && l.code === 'SEND_BLOCKED')).toBe(true);
      // The journal unwritable: a pass that cannot write the lease is SEND_BLOCKED and sends nothing.
      expect((await ex.pass()).entries).toEqual([]);
      expect(ex.state.sendBlocked).toBe(true);
    } finally {
      await session.close();
      await closed.close();
    }
  });
});

describe('the hard caps (§6.4.4): each cap breaks on its own mutation, pages and sets REDUCING', () => {
  // Each case names the caps it breaks, and only those: a cap check that stopped firing
  // would leave its case sent or listing fewer caps.
  const cases: [string, Parameters<typeof runOne>[0], string[]][] = [
    ['DEFINED_RISK: the long leg removed (and so no loss can be recomputed)', { edit: (b: Body) => ({ ...b, legs: [b.legs[0] as Body['legs'][number]] }) }, ['DEFINED_RISK', 'MAX_LOSS']],
    ['DEFINED_RISK: an entry leg that closes', { edit: (b: Body) => ({ ...b, legs: b.legs.map((l, i) => (i === 1 ? { ...l, position_intent: 'CLOSE' as const } : l)) }) }, ['DEFINED_RISK']],
    [
      'MAX_LOSS: the recomputed loss one cent over the cap, though the ticket states less',
      { edit: (b: Body) => ({ ...b, max_loss: { amount: '400.00', currency: 'USD' } }), caps: CAPS(ALIAS, { max_loss_per_trade: { amount: '484.99', currency: 'USD' } }) },
      ['MAX_LOSS'],
    ],
    ['MAX_LOSS: the stated loss above the cap', { edit: (b: Body) => ({ ...b, max_loss: { amount: '500.01', currency: 'USD' } }) }, ['MAX_LOSS']],
    ['MAX_CONTRACTS: three against a cap of two', { edit: (b: Body) => ({ ...b, quantity: '3' }), caps: CAPS(ALIAS, { max_loss_per_trade: { amount: '2000.00', currency: 'USD' } }) }, ['MAX_CONTRACTS']],
    ['VENUE_ACCOUNT_BINDING: the file names another account', { caps: CAPS(ALIAS, { account_alias: 'sender-2' }) }, ['VENUE_ACCOUNT_BINDING']],
    ['VENUE_ACCOUNT_BINDING: the ticket names another binding', { edit: (b: Body) => ({ ...b, binding: 'live' as const, plumbing_only: false }) }, ['VENUE_ACCOUNT_BINDING']],
    ['UNIVERSE: SPY outside it', { caps: CAPS(ALIAS, { universe: ['QQQ'] }) }, ['UNIVERSE']],
  ];
  test.each(cases)('%s', async (_name, o, broken) => {
    const r = await runOne(o);
    expect([r.out?.kind === 'REFUSED' ? r.out.code : null, r.placed, r.refusal]).toEqual(['HARD_CAP_EXCEEDED', 0, 'HARD_CAP_EXCEEDED']);
    const caps = r.out?.kind === 'REFUSED' ? (r.out.detail.match(/\b(DEFINED_RISK|MAX_LOSS|MAX_CONTRACTS|VENUE_ACCOUNT_BINDING|UNIVERSE)(?=:)/g) ?? []) : [];
    expect(caps).toEqual(broken);
    expect(await heldCodes()).toEqual(['HARD_CAP_EXCEEDED/ACCOUNT']);
    expect(r.logged.some((l) => l.level === 'page' && l.code === 'HARD_CAP_EXCEEDED')).toBe(true);
  });

  test('two contracts against a cap of two keep every cap: sent', async () => {
    const r = await runOne({ edit: (b: Body) => ({ ...b, quantity: '2', max_loss: { amount: '970.00', currency: 'USD' } }), caps: CAPS(ALIAS, { max_loss_per_trade: { amount: '970.00', currency: 'USD' } }) });
    expect(r.out?.kind).toBe('SENT');
    expect(await heldCodes()).toEqual([]);
  });

  test('the baseline keeps every cap: at the cap exactly it is sent', async () => {
    const r = await runOne({ caps: CAPS(ALIAS, { max_loss_per_trade: { amount: '485.00', currency: 'USD' } }) });
    expect(r.out?.kind).toBe('SENT');
    expect(await heldCodes()).toEqual([]);
  });
});

test('two Executors on one database: the second reserves and sends nothing (LEASE_NOT_HELD)', async () => {
  const f = fake('ibkr');
  await seedDay(f, ALIAS);
  const a = createExecutor(depsFor(db, ALIAS, f.port).deps);
  const hb = depsFor(db, ALIAS, f.port);
  const b = createExecutor(hb.deps);
  try {
    expect((await a.pass()).leaseHeld).toBe(true);
    const issued = await issueTicket(ALIAS, accountId, await sealStandIn(accountId));
    const before = (await fakeState(f)).placed_count;
    const rb = await b.pass();
    expect(rb).toEqual({ leaseHeld: false, entries: [], exits: [], reconciled: null });
    // Asked directly, with no epoch or with the holder's epoch under its own name, it reserves nothing.
    const row = await pendingRow(issued.ticketId);
    for (const epoch of [null, a.state.epoch]) {
      b.state.epoch = epoch;
      const session = passSession(hb.deps.orders);
      try {
        expect(await enterOne(hb.deps, b.state, session, accountId, row)).toMatchObject({ kind: 'REFUSED', code: 'LEASE_NOT_HELD', final: false });
      } finally {
        await session.close();
      }
    }
    expect((await fakeState(f)).placed_count).toBe(before);
    const nonces = await sql<{ n: number }>('SELECT count(*)::int AS n FROM public.ticket_nonce WHERE nonce = $1', [issued.body.nonce]);
    expect(nonces[0]?.n).toBe(0);
    // The holder sends it.
    expect((await a.pass()).entries.find((e) => e.ticketId === issued.ticketId)?.kind).toBe('SENT');
  } finally {
    b.state.epoch = null;
    await a.release();
  }
});

