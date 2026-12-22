// The journal on real Postgres (Step 1e items 3, 12, 13; §4.8, §6.4.2; G6, G8, G38):
// - one transition table: every pair of states is walked against the database's trigger;
//   it accepts exactly the pairs JOURNAL_TRANSITIONS names (and refuses an UPDATE of any
//   other column), and `settle` refuses a pair outside it before it writes;
// - a settle that updates zero rows raises JOURNAL_STATE_CONFLICT, never only logs;
// - the restore epoch is read, never written: executor holds no UPDATE on it, and the client
//   order id carries the stored value;
// - at most one working exit per structure (G38), by the database's partial unique index.
import { randomBytes, randomUUID } from 'node:crypto';
import { canonicalJsonText, codeOf, systemClock } from '@granivan/core';
import { ExecutorRepository, JOURNAL_STATES, type AccountId, type DbClient, type JournalState } from '@granivan/db';
import { connectAs } from '../../../tests/helpers/db/harness.ts';
import { mintClientOrderId } from '../src/client-order-id.ts';
import { JOURNAL_TRANSITIONS, WORKING_STATES, isTransition, settle } from '../src/journal.ts';
import { accountOf, executorDb } from './fixture.ts';

jest.setTimeout(120_000);

let accountId: AccountId;
let db: DbClient;

beforeAll(async () => {
  accountId = await accountOf('sender-2');
  db = executorDb();
});
afterAll(async () => {
  await db.close();
});

/** A RESERVED exit row of its own structure (exits need no ticket). */
async function reserve(structureId: string = randomUUID()): Promise<string> {
  const id = mintClientOrderId('paper', 0, systemClock.now());
  await db.transaction((tx) =>
    ExecutorRepository.insertJournal(
      tx,
      {
        clientOrderId: id,
        accountId,
        binding: 'paper',
        venue: 'ibkr',
        intent: 'EXIT',
        ticketId: null,
        exitIntentHash: randomBytes(32).toString('hex'),
        structureId,
        origin: 'rules',
        orderBody: canonicalJsonText({ stand_in: true }),
        venueQuoteSha256: null,
        preSendPositions: canonicalJsonText({ positions: [] }),
        senderEpoch: 1n,
        restoreEpoch: 0,
      },
      canonicalJsonText({ disposition: 'definitely_unsent' }),
    ),
  );
  return id;
}

/** The shortest path of table pairs from RESERVED to each state. */
function pathsFromReserved(): Map<JournalState, JournalState[]> {
  const out = new Map<JournalState, JournalState[]>([['RESERVED', []]]);
  const queue: JournalState[] = ['RESERVED'];
  while (queue.length > 0) {
    const at = queue.shift() as JournalState;
    for (const next of JOURNAL_TRANSITIONS[at]) {
      if (out.has(next)) continue;
      out.set(next, [...(out.get(at) ?? []), next]);
      queue.push(next);
    }
  }
  return out;
}

test('every state is reachable from RESERVED, and the table names only known states', () => {
  const paths = pathsFromReserved();
  expect([...paths.keys()].sort()).toEqual([...JOURNAL_STATES].sort());
  for (const s of JOURNAL_STATES) for (const t of JOURNAL_TRANSITIONS[s]) expect(JOURNAL_STATES).toContain(t);
});

test('the database accepts exactly the pairs of JOURNAL_TRANSITIONS (every pair of states walked)', async () => {
  const paths = pathsFromReserved();
  const c = await connectAs('executor', 'paper');
  const disagree: string[] = [];
  try {
    for (const from of JOURNAL_STATES) {
      for (const to of JOURNAL_STATES) {
        if (from === to) continue;
        const id = await reserve();
        let at: JournalState = 'RESERVED';
        for (const next of paths.get(from) ?? []) {
          await db.transaction((tx) => settle(tx, accountId, id, at, next, { walk: true }));
          at = next;
        }
        let accepted = true;
        try {
          await c.query('UPDATE public.order_journal SET state = $1 WHERE client_order_id = $2', [to, id]);
        } catch (err) {
          accepted = false;
          expect((err as { code?: string }).code).toBe('23514');
        }
        if (accepted !== isTransition(from, to)) disagree.push(`${from}>${to}: database ${String(accepted)}`);
      }
    }
  } finally {
    await c.close();
  }
  expect(disagree).toEqual([]);
});

test('settle refuses a pair outside the table before it writes (JOURNAL_TRANSITION_INVALID)', async () => {
  const id = await reserve();
  await expect(db.transaction((tx) => settle(tx, accountId, id, 'RESERVED', 'FILLED', {}))).rejects.toMatchObject({ code: 'JOURNAL_TRANSITION_INVALID' });
  expect((await db.transaction((tx) => ExecutorRepository.journalRow(tx, accountId, id)))?.state).toBe('RESERVED');
});

test('a settle that updates zero rows raises JOURNAL_STATE_CONFLICT', async () => {
  const id = await reserve();
  let caught: unknown = null;
  try {
    await db.transaction((tx) => settle(tx, accountId, id, 'SEND_ATTEMPTED', 'ACKNOWLEDGED', { evidence: 'a stale settle' }));
  } catch (err) {
    caught = err;
  }
  expect(codeOf(caught)).toBe('JOURNAL_STATE_CONFLICT');
  // And of a row that does not exist at all.
  await expect(db.transaction((tx) => settle(tx, accountId, 'paper-0-00000000-0000-7000-8000-000000000000', 'RESERVED', 'NEVER_SENT', {}))).rejects.toMatchObject({
    code: 'JOURNAL_STATE_CONFLICT',
  });
});

test('no column but the state moves, and no row is deleted', async () => {
  const id = await reserve();
  const c = await connectAs('executor', 'paper');
  try {
    await expect(c.query("UPDATE public.order_journal SET order_body = '{}' WHERE client_order_id = $1", [id])).rejects.toMatchObject({ code: '42501' });
    await expect(c.query('DELETE FROM public.order_journal WHERE client_order_id = $1', [id])).rejects.toMatchObject({ code: '42501' });
  } finally {
    await c.close();
  }
});

test('the restore epoch is read, never written: executor holds no UPDATE, and the id carries the stored value', async () => {
  const c = await connectAs('executor', 'paper');
  try {
    await expect(c.query("UPDATE public.restore_epoch SET epoch = epoch + 1 WHERE binding = 'paper'")).rejects.toMatchObject({ code: '42501' });
    await expect(c.query("INSERT INTO public.restore_epoch (binding, epoch, set_at) VALUES ('live', 1, now())")).rejects.toMatchObject({ code: '42501' });
  } finally {
    await c.close();
  }
  const stored = await db.transaction((tx) => ExecutorRepository.restoreEpoch(tx, 'paper'));
  expect(stored).toBe(0);
  expect(mintClientOrderId('paper', stored, systemClock.now())).toMatch(/^paper-0-/);
});

test('at most one working exit per structure (G38): the database refuses a second', async () => {
  const structure = randomUUID();
  const first = await reserve(structure);
  await expect(reserve(structure)).rejects.toThrow(/order_journal_one_working_exit/);
  // Once the first is final, another may work.
  await db.transaction((tx) => settle(tx, accountId, first, 'RESERVED', 'NEVER_SENT', {}));
  await expect(reserve(structure)).resolves.toMatch(/^paper-0-/);
  expect(WORKING_STATES).not.toContain('NEVER_SENT');
});
