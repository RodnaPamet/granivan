// Step 1c, item 1 (§3.4, §3.5): reconciled_state is the one interface the Observer reads the
// account's own records from. executor appends the three columns it supplies and reads
// nothing; worker reads and writes nothing else; no other role touches it. The database
// stamps reconciled_at and the body's content id; the table is append-only for every role.
import { randomUUID } from 'node:crypto';
import { canonicalJsonText, contentId } from '../../packages/core/src/index.ts';
import { PROMPT_ROLE_BASES, type Binding } from '../../packages/db/src/roles.ts';
import { AccountRepository } from '../../packages/db/src/repositories/account.ts';
import { ReconciledStateRepository } from '../../packages/db/src/repositories/reconciled-state.ts';
import type { AccountId } from '../../packages/db/src/account-id.ts';
import { connectAs, dbClientAs } from '../helpers/db/harness.ts';
import { refusalOf } from '../helpers/db/refusal.ts';

jest.setTimeout(30_000);

async function fixtureAccount(binding: Binding, alias: string): Promise<AccountId> {
  const db = dbClientAs('worker', binding);
  try {
    const found = (await db.transaction((tx) => AccountRepository.listVisible(tx))).find((a) => a.alias === alias);
    if (found === undefined) throw new Error(`no fixture account ${alias}`);
    return found.accountId;
  } finally {
    await db.close();
  }
}

const body = (cash: string) => ({
  schema_version: 1,
  broker: 'ibkr',
  broker_as_of: '2026-12-14T14:59:00.000000Z',
  account: {
    currency: 'USD',
    cash: { amount: cash, currency: 'USD' },
    net_liquidation: { amount: '25075.00', currency: 'USD' },
    options_buying_power: { amount: '12500.00', currency: 'USD' },
  },
  positions: [],
  open_orders: [],
});

// The fixture accounts are paper's; tests/db/role-grants.test.ts compares both bindings'
// grants with the manifest. The roles without USAGE on public are refused before the table.
describe.each(['paper'] as const)('reconciled_state in the %s clone', (binding) => {
  test('executor appends through the repository; worker reads the latest, with the database stamps', async () => {
    const accountId = await fixtureAccount(binding, 'fixture-3');
    const executor = dbClientAs('executor', binding);
    const worker = dbClientAs('worker', binding);
    try {
      // Keys out of order: the repository stores canonical text, so the hash is its content id.
      const first = Object.fromEntries(Object.entries(body('25000.00')).reverse());
      await executor.transaction((tx) => ReconciledStateRepository.append(tx, { stateId: randomUUID(), accountId, body: first }));
      const second = body('24900.00');
      await executor.transaction((tx) => ReconciledStateRepository.append(tx, { stateId: randomUUID(), accountId, body: second }));
      const latest = await worker.transaction((tx) => ReconciledStateRepository.latest(tx, accountId));
      expect(latest).not.toBeNull();
      expect(latest?.body).toBe(canonicalJsonText(second));
      expect(latest?.bodyHash).toBe(contentId('granivan.reconciled-state/1', second));
      expect(latest?.reconciledAt).toBeInstanceOf(Date);
      // Another account's rows are never served. The clone is shared by the files of one Jest
      // worker, and the skeleton-cycle test may have seeded fixture-4 first: whatever it holds
      // is its own, never this account's row.
      const other = await fixtureAccount(binding, 'fixture-4');
      const otherLatest = await worker.transaction((tx) => ReconciledStateRepository.latest(tx, other));
      expect(otherLatest === null || (otherLatest.accountId === other && otherLatest.body !== canonicalJsonText(second))).toBe(true);
    } finally {
      await executor.close();
      await worker.close();
    }
  });

  test('executor cannot read it, name a database-set column or ask for RETURNING (42501)', async () => {
    const accountId = await fixtureAccount(binding, 'fixture-3');
    const c = await connectAs('executor', binding);
    try {
      expect((await refusalOf(c.query('SELECT state_id FROM reconciled_state'))).sqlstate).toBe('42501');
      for (const sql of [
        `INSERT INTO reconciled_state (state_id, account_id, body, reconciled_at) VALUES ($1, $2, '{}', now())`,
        `INSERT INTO reconciled_state (state_id, account_id, body, body_hash) VALUES ($1, $2, '{}', repeat('0', 64))`,
        `INSERT INTO reconciled_state (state_id, account_id, body) VALUES ($1, $2, '{}') RETURNING state_id`,
      ]) {
        expect((await refusalOf(c.query(sql, [randomUUID(), accountId]))).sqlstate).toBe('42501');
      }
    } finally {
      await c.close();
    }
  });

  test.each(PROMPT_ROLE_BASES.filter((b) => b !== 'executor'))('%s cannot insert into it (42501)', async (base) => {
    const accountId = await fixtureAccount(binding, 'fixture-3');
    const c = await connectAs(base, binding);
    try {
      const r = await refusalOf(c.query(`INSERT INTO reconciled_state (state_id, account_id, body) VALUES ($1, $2, '{}')`, [randomUUID(), accountId]));
      expect(r.sqlstate).toBe('42501');
    } finally {
      await c.close();
    }
  });

  test.each(PROMPT_ROLE_BASES.filter((b) => b !== 'worker'))('%s cannot read it (42501)', async (base) => {
    const c = await connectAs(base, binding);
    try {
      expect((await refusalOf(c.query('SELECT body FROM reconciled_state'))).sqlstate).toBe('42501');
    } finally {
      await c.close();
    }
  });

  test('worker cannot update or delete a row (42501), and a body that is not an object fails its CHECK', async () => {
    const accountId = await fixtureAccount(binding, 'fixture-3');
    const w = await connectAs('worker', binding);
    const e = await connectAs('executor', binding);
    try {
      expect((await refusalOf(w.query(`UPDATE reconciled_state SET body = '{}'`))).sqlstate).toBe('42501');
      expect((await refusalOf(w.query('DELETE FROM reconciled_state'))).sqlstate).toBe('42501');
      const r = await refusalOf(e.query(`INSERT INTO reconciled_state (state_id, account_id, body) VALUES ($1, $2, '[1]')`, [randomUUID(), accountId]));
      expect(r.sqlstate).toBe('23514');
    } finally {
      await w.close();
      await e.close();
    }
  });
});
