// Crash tests (Step 1e item 13; §13.6; G6, G7, G8, G25; OD-06): a real Executor process is
// SIGKILLed at each journal state of a send, then a fresh Executor (the restart) takes the
// lease once the dead one's lapses and runs its recovery pass. Each case asserts the state
// the restart recorded, that the broker holds the order at most once, and that nothing is
// sent twice:
//
//   killed at RESERVED        nothing was sent: NEVER_SENT, the broker holds nothing;
//   killed at SEND_ATTEMPTED  nothing was sent, but the restart cannot know that: the lookup
//                             finds no record, so UNKNOWN, the account REDUCING and the
//                             structure FROZEN (OD-06); never sent again;
//   killed after the send     the lookup finds the broker's record: ACKNOWLEDGED, once;
//   killed after classifying  the state stands; the restart sends nothing;
//   an UNKNOWN outcome        stays UNKNOWN across the restart, never resent (G7).
import { fork } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { ExecutorRepository, type AccountId, type DbClient } from '@granivan/db';
import { TEST_EXEC_ARGV } from '../../../packages/ledger/tests/lib/ledger-db.ts';
import { connectAs, reserveConnections } from '../../../tests/helpers/db/harness.ts';
import { REPO_ROOT } from '../../../tests/helpers/repo-files.ts';
import { createExecutor } from '../src/run.ts';
import { KEYS, accountOf, depsFor, executorDb, fakeState, issueTicket, sealStandIn, seedDay, startTcpFake, type TcpFake } from './fixture.ts';

jest.setTimeout(180_000);

const ALIAS = 'sender-5';
const LEASE_TTL_MS = 1500;
const CHILD = path.join(REPO_ROOT, 'services/executor/tests/crash-child.ts');

let accountId: AccountId;
let db: DbClient;
let fake: TcpFake;

type Point = 'RESERVED' | 'SEND_ATTEMPTED' | 'SENT' | 'CLASSIFIED';
interface ChildRun {
  readonly killedAt: Point | null;
  readonly clientOrderId: string | null;
  readonly signal: string | null;
}

/** Runs the crash child to its death (or end) and reports where it died. */
function runChild(killAt: Point): Promise<ChildRun> {
  // The child's pool: the executor client's connections count against this worker's budget.
  const release = reserveConnections(3);
  return new Promise((resolve, reject) => {
    const child = fork(CHILD, [], { execArgv: [...TEST_EXEC_ARGV], serialization: 'json', stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    let killedAt: Point | null = null;
    let clientOrderId: string | null = null;
    child.on('message', (raw: unknown) => {
      const m = raw as { type: string; point?: Point; clientOrderId?: string | null; message?: string };
      if (m.type === 'killing') {
        killedAt = m.point ?? null;
        clientOrderId = m.clientOrderId ?? null;
      }
      if (m.type === 'error') reject(new Error(`crash child failed: ${m.message ?? ''}`));
    });
    child.on('error', reject);
    child.on('exit', (_code, signal) => {
      release();
      resolve({ killedAt, clientOrderId, signal });
    });
    child.send({ alias: ALIAS, port: fake.port, killAt, publicPem: KEYS.publicPem, holder: `crash-child:${randomBytes(4).toString('hex')}`, leaseTtlMs: LEASE_TTL_MS });
  });
}

async function sql<T extends Record<string, unknown>>(text: string, values: unknown[] = []): Promise<T[]> {
  const c = await connectAs('executor', 'paper');
  try {
    return await c.query<T>(text, values);
  } finally {
    await c.close();
  }
}

const heldCodes = async () => (await sql<{ code: string; scope: string }>('SELECT code, scope FROM public.trading_trigger WHERE account_id = $1 AND cleared_at IS NULL', [accountId])).map((r) => `${r.code}/${r.scope}`).sort();
const stateOf = async (id: string) => (await db.transaction((tx) => ExecutorRepository.journalRow(tx, accountId, id)))?.state;
const placedOf = async (id: string) => (await fakeState(fake)).orders.filter((o) => o.client_order_id === id).length;

/** The restart: a fresh Executor that waits out the dead one's lease, then runs passes. */
async function restart(passes = 1) {
  const h = depsFor(db, ALIAS, fake.port, { leaseTtlMs: LEASE_TTL_MS });
  const ex = createExecutor(h.deps);
  try {
    let report = await ex.pass();
    for (let i = 0; i < 40 && !report.leaseHeld; i++) {
      await new Promise((r) => setTimeout(r, 250));
      report = await ex.pass();
    }
    expect(report.leaseHeld).toBe(true);
    for (let i = 1; i < passes; i++) report = await ex.pass();
    return { report, logged: h.logged };
  } finally {
    await ex.release();
  }
}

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
  await fake.control('fake/configure', { faults: { is_error_on_submit: false } });
  await seedDay(fake, ALIAS);
  await sql('UPDATE public.trading_trigger SET cleared_at = clock_timestamp() WHERE account_id = $1 AND cleared_at IS NULL', [accountId]);
  await issueTicket(ALIAS, accountId, await sealStandIn(accountId));
});

test('killed at RESERVED: the restart closes it NEVER_SENT and the broker holds nothing', async () => {
  const run = await runChild('RESERVED');
  expect([run.killedAt, run.signal]).toEqual(['RESERVED', 'SIGKILL']);
  const id = run.clientOrderId as string;
  expect(await stateOf(id)).toBe('RESERVED');
  await restart();
  expect(await stateOf(id)).toBe('NEVER_SENT');
  expect(await placedOf(id)).toBe(0);
  // The ticket's nonce was consumed with the reservation: the restart does not send it again.
  const rows = await sql<{ n: number }>('SELECT count(*)::int AS n FROM public.order_journal WHERE account_id = $1 AND ticket_id = (SELECT ticket_id FROM public.order_journal WHERE client_order_id = $2)', [accountId, id]);
  expect(rows[0]?.n).toBe(1);
});

test('killed at SEND_ATTEMPTED: no broker record, so UNKNOWN with REDUCING and FROZEN; never sent', async () => {
  const run = await runChild('SEND_ATTEMPTED');
  expect([run.killedAt, run.signal]).toEqual(['SEND_ATTEMPTED', 'SIGKILL']);
  const id = run.clientOrderId as string;
  expect(await stateOf(id)).toBe('SEND_ATTEMPTED');
  const { logged } = await restart(2);
  expect(await stateOf(id)).toBe('UNKNOWN');
  expect(await heldCodes()).toEqual(['ORDER_OUTCOME_UNKNOWN/ACCOUNT', 'ORDER_OUTCOME_UNKNOWN/STRUCTURE']);
  expect(logged.some((l) => l.level === 'page' && l.code === 'ORDER_OUTCOME_UNKNOWN')).toBe(true);
  expect(await placedOf(id)).toBe(0);
});

test('killed after the send: the restart finds the broker record (ACKNOWLEDGED), placed once', async () => {
  const run = await runChild('SENT');
  expect([run.killedAt, run.signal]).toEqual(['SENT', 'SIGKILL']);
  const id = run.clientOrderId as string;
  expect(await stateOf(id)).toBe('SEND_ATTEMPTED');
  await restart(2);
  expect(await stateOf(id)).toBe('ACKNOWLEDGED');
  expect(await placedOf(id)).toBe(1);
  expect(await heldCodes()).toEqual([]);
});

test('killed after classifying: the state stands and the restart sends nothing', async () => {
  const run = await runChild('CLASSIFIED');
  expect([run.killedAt, run.signal]).toEqual(['CLASSIFIED', 'SIGKILL']);
  const id = run.clientOrderId as string;
  expect(await stateOf(id)).toBe('ACKNOWLEDGED');
  const before = (await fakeState(fake)).placed_count;
  await restart(2);
  expect(await stateOf(id)).toBe('ACKNOWLEDGED');
  expect((await fakeState(fake)).placed_count).toBe(before);
  expect(await placedOf(id)).toBe(1);
});

test('killed after an UNKNOWN outcome: still UNKNOWN after the restart, never resent (G7)', async () => {
  await fake.control('fake/configure', { faults: { is_error_on_submit: { placed: false } } });
  const run = await runChild('CLASSIFIED');
  await fake.control('fake/configure', { faults: { is_error_on_submit: false } });
  expect([run.killedAt, run.signal]).toEqual(['CLASSIFIED', 'SIGKILL']);
  const id = run.clientOrderId as string;
  expect(await stateOf(id)).toBe('UNKNOWN');
  const before = (await fakeState(fake)).placed_count;
  await restart(3);
  expect(await stateOf(id)).toBe('UNKNOWN');
  expect((await fakeState(fake)).placed_count).toBe(before);
  expect(await placedOf(id)).toBe(0);
});
