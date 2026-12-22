// The Executor's Recorder step on real Postgres and the fake broker (Step 1f items 1 and 2;
// §4.13, §6.5; G25, G26, G11). One account and one fake broker per test:
// - a trade's journal events (every transition and lookup) and its fill are each sealed once,
//   as new records on the account's chain, in the order the database stamped them, after the
//   Proposal and the `executor.order` record; a second pass seals nothing again;
// - a ticket's final refusal is sealed as `executor.ticket-refusal` with its code;
// - a ledger that cannot be written leaves the rows unsealed and pages once, never blocks the
//   pass, and the next pass that can write seals them all.
import { FillRecord, JournalEventRecord, TicketRefusalRecord } from '@granivan/core/schemas/recorder.ts';
import { parseJson } from '@granivan/core';
import { type AccountId, type DbClient } from '@granivan/db';
import { connectAs } from '../../../tests/helpers/db/harness.ts';
import type { ExecutorDeps } from '../src/deps.ts';
import { reconciledFromJournal } from '../src/reconciled.ts';
import { FILL_RECORD_TYPE, JOURNAL_EVENT_RECORD_TYPE, TICKET_REFUSAL_RECORD_TYPE } from '../src/recorder.ts';
import { createExecutor } from '../src/run.ts';
import { accountOf, depsFor, executorDb, issueTicket, sealStandIn, seedDay, startTcpFake, type TcpFake } from './fixture.ts';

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

async function withCtx(alias: string, body: (c: Ctx) => Promise<void>): Promise<void> {
  const fake = await startTcpFake('ibkr');
  try {
    await seedDay(fake, alias);
    await body({ alias, accountId: await accountOf(alias), fake });
  } finally {
    await fake.stop();
  }
}

async function passWith(h: ReturnType<typeof depsFor>) {
  const ex = createExecutor(h.deps);
  try {
    return await ex.pass();
  } finally {
    await ex.release();
  }
}

const records = (c: Ctx) =>
  sql<{ seq: string; type: string; payload: string; payload_refs: string }>('SELECT seq::text AS seq, type, payload, payload_refs FROM public.ledger_record WHERE chain_id = $1 ORDER BY seq', [c.accountId]);
const journalRows = (c: Ctx) =>
  sql<{ event_id: string; kind: string; to_state: string | null }>('SELECT event_id::text AS event_id, kind, to_state FROM public.order_journal_event WHERE account_id = $1 ORDER BY recorded_at, event_id', [c.accountId]);

/** A database client whose writes to recorder_seal fail, as a lost grant would. */
function failingMarks(real: DbClient): DbClient {
  return {
    ...real,
    transaction: (fn) =>
      real.transaction((tx) =>
        fn(
          new Proxy(tx, {
            get(t, k, r) {
              const v = Reflect.get(t, k, r) as unknown;
              if (k !== '$executeRaw' || typeof v !== 'function') return v;
              return (q: TemplateStringsArray, ...rest: unknown[]) => {
                if (q.join('?').includes('recorder_seal')) throw Object.assign(new Error('permission denied'), { code: '42501' });
                return (v as (...a: unknown[]) => unknown).call(t, q, ...rest);
              };
            },
          }),
        ),
      ),
  };
}

test('a trade: every journal event and the fill are sealed once, in order, after the Proposal and the order record', async () => {
  await withCtx('record-04', async (c) => {
    const proposalHash = await sealStandIn(c.accountId);
    const issued = await issueTicket(c.alias, c.accountId, proposalHash);
    const h = depsFor(db, c.alias, c.fake.port);
    const first = await passWith(h);
    const out = first.entries.find((e) => e.ticketId === issued.ticketId);
    if (out?.kind !== 'SENT') throw new Error(`entry not sent: ${JSON.stringify(out)}`);
    const events = await journalRows(c);
    expect(events.length).toBeGreaterThanOrEqual(3);
    expect(first.recorded).toBe(events.length);

    let recs = await records(c);
    const sealedEvents = recs.filter((r) => r.type === JOURNAL_EVENT_RECORD_TYPE).map((r) => JournalEventRecord.parse(parseJson(r.payload)));
    // Each row once, in the database's order, whole (OWN: no payload ref).
    expect(sealedEvents.map((e) => e.event_id)).toEqual(events.map((e) => e.event_id));
    expect(recs.filter((r) => r.type === JOURNAL_EVENT_RECORD_TYPE).every((r) => r.payload_refs === '[]')).toBe(true);
    expect(sealedEvents.every((e) => e.ticket_id === issued.ticketId && e.client_order_id === out.clientOrderId)).toBe(true);
    expect(sealedEvents.map((e) => e.to_state)).toEqual(expect.arrayContaining(['RESERVED', 'SEND_ATTEMPTED']));
    // The Proposal (the cycle's record) comes before the order record, which comes before every outcome.
    const seqOf = (type: string) => recs.filter((r) => r.type === type).map((r) => Number(r.seq));
    const proposalSeq = recs.find((r) => r.type === 'analyzer.proposal')?.seq;
    const orderSeq = seqOf('executor.order')[0] ?? 0;
    expect(Number(proposalSeq)).toBeLessThan(orderSeq);
    expect(Math.min(...seqOf(JOURNAL_EVENT_RECORD_TYPE))).toBeGreaterThan(orderSeq);

    // A second pass seals nothing again.
    const again = await passWith(h);
    expect(again.recorded).toBe(0);
    expect((await records(c)).length).toBe(recs.length);

    // The fill: the broker fills, a reconciling pass writes order_fill, and its Recorder step seals it.
    await c.fake.control('fake/emit', { kind: 'fill', client_order_id: out.clientOrderId });
    const r = depsFor(db, c.alias, c.fake.port, { reconciled: reconciledFromJournal(db), reconciler: { ...h.deps.reconciler, runs: true } } as Partial<ExecutorDeps>);
    await passWith(r);
    recs = await records(c);
    const fills = recs.filter((x) => x.type === FILL_RECORD_TYPE).map((x) => FillRecord.parse(parseJson(x.payload)));
    const fillRows = await sql<{ fill_id: string }>('SELECT fill_id::text AS fill_id FROM public.order_fill WHERE account_id = $1', [c.accountId]);
    expect(fillRows.length).toBeGreaterThanOrEqual(1);
    expect(fills.map((f) => f.fill_id).sort()).toEqual(fillRows.map((f) => f.fill_id).sort());
    expect(fills.every((f) => f.client_order_id === out.clientOrderId)).toBe(true);
    // Every journal row now has its record (the fill moved the journal too), each once.
    const all = recs.filter((x) => x.type === JOURNAL_EVENT_RECORD_TYPE).map((x) => JournalEventRecord.parse(parseJson(x.payload)).event_id);
    expect([...all].sort()).toEqual((await journalRows(c)).map((e) => e.event_id).sort());
    expect(new Set(all).size).toBe(all.length);
  });
});

test("a ticket's final refusal is sealed with its code", async () => {
  await withCtx('record-05', async (c) => {
    const issued = await issueTicket(c.alias, c.accountId, 'c'.repeat(64));
    const r = await passWith(depsFor(db, c.alias, c.fake.port));
    expect(r.entries.find((e) => e.ticketId === issued.ticketId)).toMatchObject({ kind: 'REFUSED', code: 'CYCLE_RECORD_NOT_SEALED' });
    const sealed = (await records(c)).filter((x) => x.type === TICKET_REFUSAL_RECORD_TYPE).map((x) => TicketRefusalRecord.parse(parseJson(x.payload)));
    expect(sealed.map((s) => [s.ticket_id, s.code])).toEqual([[issued.ticketId, 'CYCLE_RECORD_NOT_SEALED']]);
    expect(r.recorded).toBe(1);
  });
});

test('a ledger it cannot write leaves the outcomes unsealed, pages once, blocks nothing, and the next pass seals them', async () => {
  await withCtx('record-06', async (c) => {
    const issued = await issueTicket(c.alias, c.accountId, await sealStandIn(c.accountId));
    const h = depsFor(db, c.alias, c.fake.port, { db: failingMarks(db) });
    const ex = createExecutor(h.deps);
    try {
      const first = await ex.pass();
      // The entry went out: the Recorder runs after the send, in its own transaction.
      expect(first.entries.find((e) => e.ticketId === issued.ticketId)?.kind).toBe('SENT');
      expect(first.recorded).toBeUndefined();
      await ex.pass();
    } finally {
      await ex.release();
    }
    const pages = h.logged.filter((l) => l.level === 'page' && l.code === 'OUTCOME_RECORD_NOT_SEALED');
    expect(pages).toHaveLength(1);
    expect((await records(c)).filter((x) => x.type === JOURNAL_EVENT_RECORD_TYPE)).toHaveLength(0);

    const healed = await passWith(depsFor(db, c.alias, c.fake.port));
    expect(healed.recorded).toBe((await journalRows(c)).length);
    expect((await records(c)).filter((x) => x.type === JOURNAL_EVENT_RECORD_TYPE)).toHaveLength((await journalRows(c)).length);
  });
});
