// Spec 2.3 and 3.2 (G37, F30): ledger_append runs as its owner and reads public.account,
// but no broker_account_number comes back through it: not in its rows, not in a
// refusal's message, DETAIL or HINT. The planted case shows the comparison can fail.
import { randomUUID } from 'node:crypto';
import { connectAs } from '../../../../tests/helpers/db/harness.ts';
import { accountId, withConn } from '../lib/ledger-db.ts';

jest.setTimeout(30_000);

/** Every place a number could surface: the returned columns, and a refusal's message, detail and hint. */
function leaks(number: string, outcome: { rows?: readonly Record<string, unknown>[]; error?: unknown }): string[] {
  const found: string[] = [];
  for (const [i, r] of (outcome.rows ?? []).entries()) {
    for (const [k, v] of Object.entries(r)) if (String(v).includes(number)) found.push(`row ${i}.${k}`);
  }
  const e = outcome.error as { message?: unknown; detail?: unknown; hint?: unknown } | undefined;
  for (const field of ['message', 'detail', 'hint'] as const) {
    if (e !== undefined && typeof e[field] === 'string' && (e[field] as string).includes(number)) found.push(`error.${field}`);
  }
  return found;
}

test('the comparison reports a planted number in a row and in a refusal\'s DETAIL (no database)', () => {
  expect(leaks('TESTPAPER01', { rows: [{ seq: '1', written_at: 'x TESTPAPER01' }], error: { message: 'x', detail: 'account TESTPAPER01' } })).toEqual([
    'row 0.written_at',
    'error.detail',
  ]);
  expect(leaks('TESTPAPER01', { rows: [{ seq: '1' }], error: { message: 'LEDGER_CHAIN_UNKNOWN' } })).toEqual([]);
});

test('worker\'s ledger_append on a seeded account and on an unknown chain returns and raises no account number', async () => {
  const chain = await accountId('fixture-7');
  const number = await withConn('validator', 'paper', async (c) => {
    const [r] = await c.query<{ n: string }>('SELECT a.broker_account_number AS n FROM public.account a WHERE a.account_id = $1', [chain]);
    return (r as { n: string }).n;
  });
  expect(number).toMatch(/^TESTPAPER/);
  const c = await connectAs('worker', 'paper');
  try {
    const sql = 'SELECT * FROM public.ledger_append($1, $2, 1, $3, $4, $5, 2000)';
    const rows = await c.query(sql, [chain, 'ledger-synthetic', '{"kind":"SYNTHETIC","note":"no-leak"}', '[]', randomUUID()]);
    expect(rows).toHaveLength(1);
    expect(leaks(number, { rows })).toEqual([]);
    let error: unknown;
    try {
      await c.query(sql, ['00000000-0000-4000-8000-0000000000ff', 'ledger-synthetic', '{}', '[]', randomUUID()]);
    } catch (e) {
      error = e;
    }
    expect((error as { message: string }).message).toBe('LEDGER_CHAIN_UNKNOWN');
    expect((error as { detail?: string }).detail).toBeUndefined();
    expect(leaks(number, { error })).toEqual([]);
  } finally {
    await c.close();
  }
});
