// The /api/v1 contract on real Postgres (Step 1h items 1 to 3; G1, G26, G37). One account,
// `view-1`, seeded as production writes it: two refused cycles sealed by the worker, an
// order in UNKNOWN and one acknowledged journalled by the Executor, two held triggers and a
// reconciliation. Every response is pinned by a committed snapshot (CI runs jest --ci, so a
// changed response fails until the snapshot is reviewed), carries no JSON number, and never
// carries the broker account reference planted in every order body and evidence.
import { DESK_VIEWS } from '@granivan/db';
import { connectAs, dbClientAs } from '../../../tests/helpers/db/harness.ts';
import { DEFAULT_PAGE, createDeskApi } from '../src/api/router.ts';
import { ACCOUNT_REF, accountOf, contract, deskDeps, hold, journalExit, normalized, numbersIn, owner, reconcile, request, sealRefusedCycle } from './fixture.ts';
import type { AccountId } from '@granivan/db';

jest.setTimeout(120_000);

const ALIAS = 'view-1';
let accountId: AccountId;
const h = deskDeps(ALIAS);
const api = createDeskApi(h.deps);

beforeAll(async () => {
  accountId = await accountOf(ALIAS);
  await sealRefusedCycle(ALIAS, accountId, '00000000-0000-4000-8000-00000000000a', 'SESSION_NOT_OPEN', '2026-12-21T14:00:00.000000Z');
  await sealRefusedCycle(ALIAS, accountId, '00000000-0000-4000-8000-00000000000b', 'CALENDAR_NOT_COVERED', '2026-12-22T14:00:00.000000Z');
  await journalExit(accountId, 'structure-a', '1.25', ['SEND_ATTEMPTED', 'UNKNOWN']);
  await journalExit(accountId, 'structure-b', '0.40', ['SEND_ATTEMPTED', 'ACKNOWLEDGED']);
  await hold(accountId, 'ORDER_OUTCOME_UNKNOWN', 'ACCOUNT', null);
  await hold(accountId, 'ORDER_OUTCOME_UNKNOWN', 'STRUCTURE', 'structure-a');
  await reconcile(accountId, [
    { structure_id: 'structure-b', status: 'OPEN', open_legs: [{ contract: contract('600.000'), side: 'SELL', ratio: 1 }, { contract: contract('595.000'), side: 'BUY', ratio: 1 }], open_quantity: '1', uneven_since: null, detail: null },
    { structure_id: 'structure-a', status: 'IN_FLIGHT', open_legs: [], open_quantity: null, uneven_since: null, detail: 'an order is UNKNOWN' },
  ]);
});
afterAll(async () => {
  await h.db.close();
});

const ENDPOINTS = ['/api/v1/cycles', '/api/v1/positions', '/api/v1/orders', '/api/v1/journal', '/api/v1/trading-state', '/api/v1/triggers'] as const;

describe.each(ENDPOINTS)('GET %s', (path) => {
  test('answers 200 with its contract, pinned by a snapshot; no JSON number; never the broker account', async () => {
    const r = await api.handle(request('GET', path, owner()));
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(r.headers['cache-control']).toBe('no-store');
    const body = JSON.parse(r.body) as unknown;
    expect(numbersIn(body)).toEqual([]);
    expect(r.body).not.toContain(ACCOUNT_REF);
    expect(r.body).not.toContain('TESTPAPER');
    expect(normalized(body, accountId)).toMatchSnapshot();
  });
});

test('cycles carry their refusal code and stage, newest first, and page by sequence', async () => {
  const all = JSON.parse((await api.handle(request('GET', '/api/v1/cycles', owner()))).body) as { cycles: { seq: string; refusal: unknown }[] };
  expect(all.cycles.map((c) => c.refusal)).toEqual([
    { code: 'CALENDAR_NOT_COVERED', stage: 'SESSION' },
    { code: 'SESSION_NOT_OPEN', stage: 'SESSION' },
  ]);
  const first = JSON.parse((await api.handle(request('GET', '/api/v1/cycles?limit=1', owner()))).body) as { cycles: { seq: string }[]; next_before: string };
  expect(first.cycles).toHaveLength(1);
  expect(first.next_before).toBe(first.cycles[0]?.seq);
  const second = JSON.parse((await api.handle(request('GET', `/api/v1/cycles?limit=1&before=${first.next_before}`, owner()))).body) as { cycles: { seq: string }[]; next_before: string | null };
  expect(second.cycles.map((c) => c.seq)).toEqual([all.cycles[1]?.seq]);
  expect(second.next_before).toBeNull();
});

test('the journal lists the UNKNOWN order in its own queue; the trading state reads REDUCING with the structure frozen', async () => {
  const j = JSON.parse((await api.handle(request('GET', '/api/v1/journal', owner()))).body) as { unknown: { state: string; structure_id: string }[] };
  expect(j.unknown.map((o) => [o.state, o.structure_id])).toEqual([['UNKNOWN', 'structure-a']]);
  const s = JSON.parse((await api.handle(request('GET', '/api/v1/trading-state', owner()))).body) as unknown;
  expect(s).toMatchObject({ state: 'REDUCING', read_failed: false, held: ['ORDER_OUTCOME_UNKNOWN'], frozen: ['structure-a'] });
});

test('a query out of shape is DESK_REQUEST_INVALID in the one error envelope', async () => {
  for (const q of ['/api/v1/cycles?limit=0', '/api/v1/cycles?limit=201', '/api/v1/cycles?before=-1', '/api/v1/orders?before=yesterday']) {
    const r = await api.handle(request('GET', q, owner()));
    expect([r.status, JSON.parse(r.body)]).toEqual([400, { error: { code: 'DESK_REQUEST_INVALID', message: expect.any(String), request_id: expect.stringMatching(/^[0-9a-f-]{36}$/) } }]);
  }
  expect(DEFAULT_PAGE).toBe(50);
});

test('an unknown path is DESK_NOT_FOUND; a wrong method is DESK_METHOD_NOT_ALLOWED', async () => {
  const nf = await api.handle(request('GET', '/api/v1/ledger', owner()));
  expect([nf.status, (JSON.parse(nf.body) as { error: { code: string } }).error.code]).toEqual([404, 'DESK_NOT_FOUND']);
  const proto = await api.handle(request('GET', '/api/v1/constructor', owner()));
  expect(proto.status).toBe(404);
  const m = await api.handle(request('POST', '/api/v1/cycles', owner()));
  expect([m.status, m.headers['allow'], (JSON.parse(m.body) as { error: { code: string } }).error.code]).toEqual([405, 'GET', 'DESK_METHOD_NOT_ALLOWED']);
});

test('an alias with no PAPER account row is DESK_ACCOUNT_UNKNOWN', async () => {
  const other = deskDeps('no-such-account', { db: h.db });
  const r = await createDeskApi(other.deps).handle(request('GET', '/api/v1/cycles', owner()));
  expect([r.status, (JSON.parse(r.body) as { error: { code: string } }).error.code]).toEqual([503, 'DESK_ACCOUNT_UNKNOWN']);
});

test('a database that does not answer is DESK_READ_FAILED, never an empty list', async () => {
  const closed = dbClientAs('desk', 'paper');
  await closed.close();
  const broken = deskDeps(ALIAS, { db: { ...closed, transaction: () => Promise.reject(new TypeError('connection refused')) } });
  const r = await createDeskApi(broken.deps).handle(request('GET', '/api/v1/orders', owner()));
  expect([r.status, (JSON.parse(r.body) as { error: { code: string } }).error.code]).toEqual([503, 'DESK_READ_FAILED']);
});

test('no desk view carries the broker account: not the account row’s number, not the order body’s reference, not evidence (G37)', async () => {
  const c = await connectAs('desk', 'paper');
  try {
    for (const view of DESK_VIEWS) {
      const key = view === 'desk_ledger_tail' ? 'chain_id' : 'account_id';
      const rows = await c.query<Record<string, unknown>>(`SELECT * FROM public.${view} WHERE ${key} = $1`, [accountId]);
      expect([view, rows.length > 0]).toEqual([view, true]);
      const text = JSON.stringify(rows);
      expect([view, text.includes(ACCOUNT_REF), text.includes('TESTPAPER')]).toEqual([view, false, false]);
    }
  } finally {
    await c.close();
  }
});
