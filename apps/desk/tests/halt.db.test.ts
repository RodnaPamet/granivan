// HALT from the desk (Step 1h item 6; §9.3; G39, G40; OD-07). On real Postgres, account
// `view-3`: the desk's POST /api/v1/halt appends exactly one owner_command row, {"kind":
// "HALT"}, unsigned, for the account, and writes nothing else; the Executor's owner_command
// poll of Step 1g (unchanged) reads it and holds HALTED. An unsigned row that is not HALT,
// written with the desk's own grant (a lift, a ladder move), is recorded IGNORED_UNSIGNED and
// changes nothing. The desk role's write on trading_trigger, the store of trading state, is
// refused by the database, directly and through its view.
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { OwnerCommandRepository, sqlstateOf, type AccountId, type DbClient } from '@granivan/db';
import { connectAs } from '../../../tests/helpers/db/harness.ts';
import { depsFor, executorDb } from '../../../services/executor/tests/fixture.ts';
import { ownerControlStep } from '../../../services/executor/src/owner-control.ts';
import { createDeskApi } from '../src/api/router.ts';
import { SESSION_COOKIE } from '../src/api/session.ts';
import { accountOf, deskDeps, owner, request } from './fixture.ts';

jest.setTimeout(120_000);

const ALIAS = 'view-3';
let accountId: AccountId;
let executor: DbClient;
const h = deskDeps(ALIAS);
const api = createDeskApi(h.deps);

beforeAll(async () => {
  accountId = await accountOf(ALIAS);
  executor = executorDb();
});
afterAll(async () => {
  await h.db.close();
  await executor.close();
});

async function sql<T extends Record<string, unknown>>(base: 'executor' | 'desk', text: string, values: unknown[] = []): Promise<T[]> {
  const c = await connectAs(base, 'paper');
  try {
    return await c.query<T>(text, values);
  } finally {
    await c.close();
  }
}

const commands = () => sql<{ body: string; account_id: string | null; assertion: string | null }>('executor', 'SELECT body, account_id, assertion FROM public.owner_command WHERE account_id = $1 ORDER BY received_at', [accountId]);
/** What the Executor recorded for these owner_command rows. Its poll also takes binding-wide rows
 *  (account_id null) that other test files write, so a test reads only its own rows. */
const takenOf = async (ids: readonly string[]) =>
  (await sql<{ source_id: string; kind: string; outcome: string; code: string | null }>('executor', "SELECT source_id, kind, outcome, code FROM public.executor_owner_command WHERE account_id = $1 AND source = 'OWNER_COMMAND' AND source_id = ANY($2::text[])", [accountId, ids]))
    .sort((a, b) => ids.indexOf(a.source_id) - ids.indexOf(b.source_id))
    .map((r) => ({ kind: r.kind, outcome: r.outcome, code: r.code }));
const held = async () => (await sql<{ code: string }>('executor', 'SELECT code FROM public.trading_trigger WHERE account_id = $1 AND cleared_at IS NULL ORDER BY code', [accountId])).map((r) => r.code);

/** A browser that holds a session: its first read opened one, its write carries it from the desk's own origin. */
async function session(): Promise<string> {
  const r = await api.handle(request('GET', '/api/v1/trading-state', owner()));
  const cookie = r.headers['set-cookie'];
  if (cookie === undefined) throw new TypeError('no session cookie');
  return cookie.split(';')[0] as string;
}
const fromDesk = (cookie: string) => owner({ cookie, origin: 'https://desk.example.ts.net', host: 'desk.example.ts.net', 'sec-fetch-site': 'same-origin' });

const controlDir = (): string => {
  const dir = mkdtempSync(path.join(tmpdir(), 'granivan-desk-halt-'));
  mkdirSync(path.join(dir, 'commands'));
  return dir;
};

test('one HALT tap writes one owner_command row and nothing else; the Executor’s poll holds HALTED', async () => {
  expect(await held()).toEqual([]);
  const before = await sql<{ n: string }>('executor', 'SELECT count(*)::text AS n FROM public.trading_trigger WHERE account_id = $1', [accountId]);
  const cookie = await session();
  const r = await api.handle(request('POST', '/api/v1/halt', fromDesk(cookie)));
  expect(r.status).toBe(201);
  const body = JSON.parse(r.body) as { command_id: string };
  expect(body).toEqual({ binding: 'paper', account_alias: ALIAS, command_id: expect.stringMatching(/^[0-9a-f-]{36}$/), kind: 'HALT' });
  expect(await commands()).toEqual([{ body: '{"kind":"HALT"}', account_id: accountId, assertion: null }]);
  // The desk wrote no trigger: the state is still the Executor's to set.
  expect(await sql<{ n: string }>('executor', 'SELECT count(*)::text AS n FROM public.trading_trigger WHERE account_id = $1', [accountId])).toEqual(before);

  const x = depsFor(executor, ALIAS, 1);
  const out = await ownerControlStep(x.deps, { dir: controlDir(), widenDwellMicros: 3_600_000_000n, publicKey: async () => null }, accountId);
  expect(out.taken).toContainEqual({ source: 'OWNER_COMMAND', kind: 'HALT', outcome: 'APPLIED', code: null });
  expect(await takenOf([body.command_id])).toEqual([{ kind: 'HALT', outcome: 'APPLIED', code: null }]);
  expect(await held()).toEqual(['HALT']);
  const state = JSON.parse((await api.handle(request('GET', '/api/v1/trading-state', fromDesk(cookie)))).body) as { state: string };
  expect(state.state).toBe('HALTED');
});

test('an unsigned row that is not HALT, written with the desk’s grant, is recorded and ignored by the Executor', async () => {
  const heldBefore = await held();
  const ids: string[] = [];
  for (const body of [{ kind: 'LIFT', code: 'HALT' }, { kind: 'LADDER_MOVE', authority: 'AUTOMATIC' }]) {
    const commandId = randomUUID();
    ids.push(commandId);
    await h.db.transaction((tx) => OwnerCommandRepository.append(tx, { commandId, accountId, body, assertion: null }));
  }
  const x = depsFor(executor, ALIAS, 1);
  await ownerControlStep(x.deps, { dir: controlDir(), widenDwellMicros: 3_600_000_000n, publicKey: async () => null }, accountId);
  expect(await takenOf(ids)).toEqual([
    { kind: 'LIFT', outcome: 'IGNORED_UNSIGNED', code: 'OWNER_COMMAND_UNSIGNED' },
    { kind: 'LADDER_MOVE', outcome: 'IGNORED_UNSIGNED', code: 'OWNER_COMMAND_UNSIGNED' },
  ]);
  expect(await held()).toEqual(heldBefore);
});

test('a write without a held session, or from another origin, writes nothing', async () => {
  const n = (await commands()).length;
  // No cookie: a cross-site form carries no SameSite=Strict cookie.
  const noCookie = await api.handle(request('POST', '/api/v1/halt', owner({ origin: 'https://desk.example.ts.net', host: 'desk.example.ts.net' })));
  expect([noCookie.status, (JSON.parse(noCookie.body) as { error: { code: string } }).error.code]).toEqual([401, 'DESK_SESSION_REFUSED']);
  const cookie = await session();
  for (const headers of [
    owner({ cookie, origin: 'https://elsewhere.example', host: 'desk.example.ts.net' }),
    owner({ cookie, origin: 'https://desk.example.ts.net', host: 'desk.example.ts.net', 'sec-fetch-site': 'cross-site' }),
    owner({ cookie, host: 'desk.example.ts.net' }),
    owner({ cookie, origin: 'http://desk.example.ts.net', host: 'desk.example.ts.net' }),
  ]) {
    const r = await api.handle(request('POST', '/api/v1/halt', headers));
    expect([r.status, (JSON.parse(r.body) as { error: { code: string } }).error.code]).toEqual([403, 'DESK_ORIGIN_REFUSED']);
  }
  expect(cookie.startsWith(`${SESSION_COOKIE}=`)).toBe(true);
  expect((await commands()).length).toBe(n);
});

test('the desk role cannot write trading_trigger, directly or through its view (42501)', async () => {
  const c = await connectAs('desk', 'paper');
  try {
    // The view is not updatable (it joins account), so Postgres refuses a write through it
    // before it reads the grant (55000); the desk holds no write grant on it either.
    for (const [q, want] of [
      [`INSERT INTO public.trading_trigger (account_id, code, scope) VALUES ('${accountId}', 'HALT', 'ACCOUNT')`, ['42501']],
      ['UPDATE public.trading_trigger SET cleared_at = now()', ['42501']],
      ['DELETE FROM public.trading_trigger', ['42501']],
      ['TRUNCATE public.trading_trigger', ['42501']],
      ['UPDATE public.desk_trigger SET cleared_at = NULL', ['42501', '55000']],
      ['DELETE FROM public.desk_trigger', ['42501', '55000']],
    ] as const) {
      let state: string | null = null;
      await c.query('BEGIN');
      try {
        await c.query(q);
      } catch (err) {
        state = sqlstateOf(err);
      } finally {
        await c.query('ROLLBACK');
      }
      expect([q, (want as readonly (string | null)[]).includes(state)]).toEqual([q, true]);
    }
  } finally {
    await c.close();
  }
});
