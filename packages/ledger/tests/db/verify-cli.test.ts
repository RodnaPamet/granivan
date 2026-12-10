// Spec 2.7 and 3.2: granivan-ledger verify as a child process under plain node, as the
// worker role with its password file. --chain on a chain built by appends prints one OK
// line and exits 0; --all on the worker's clone exits 0 with one line per chain (no file
// outside tests/tamper/ breaks a chain, and tamper files use scratch databases).
import { spawnSync } from 'node:child_process';
import { dbClientAs } from '../../../../tests/helpers/db/harness.ts';
import { accountId, runVerifyCli, seal, synthetic, TEST_EXEC_ARGV, testDb, VERIFY_CLI } from '../lib/ledger-db.ts';

jest.setTimeout(60_000);

test('--chain on a chain built by appends: exit 0, one OK line', async () => {
  const chain = await accountId('fixture-1');
  const db = dbClientAs('worker', 'paper');
  try {
    for (let i = 0; i < 3; i++) await seal(db, synthetic(chain, `cli ${i}`));
  } finally {
    await db.close();
  }
  const r = runVerifyCli(testDb('paper').name, ['--chain', chain]);
  expect([r.status, r.stderr]).toEqual([0, '']);
  expect(r.lines).toHaveLength(1);
  expect(r.lines[0]).toMatchObject({ chain, result: 'OK' });
  expect(Number(r.lines[0]?.['records'])).toBeGreaterThanOrEqual(3);
});

test('--all on the worker\'s clone: exit 0 and one line per chain', async () => {
  const db = dbClientAs('worker', 'paper');
  try {
    await seal(db, synthetic('system', 'cli all'));
  } finally {
    await db.close();
  }
  const r = runVerifyCli(testDb('paper').name, ['--all']);
  expect([r.status, r.stderr]).toEqual([0, '']);
  const chains = r.lines.map((l) => l['chain']);
  expect(chains).toContain('system');
  expect(new Set(chains).size).toBe(chains.length);
  expect(r.lines.every((l) => l['result'] === 'OK')).toBe(true);
});

test('bad arguments exit 1 with LEDGER_VERIFY_ARGS_INVALID, and so does a run with no connection flags', () => {
  const r = runVerifyCli(testDb('paper').name, ['--chain', 'system', '--all']);
  expect(r.status).toBe(1);
  expect(r.stderr).toMatch(/^LEDGER_VERIFY_ARGS_INVALID/);
  const desk = spawnSync(process.execPath, [...TEST_EXEC_ARGV, VERIFY_CLI, 'verify', '--database', testDb('paper').name, '--all'], { encoding: 'utf8' });
  expect(desk.status).toBe(1);
});
