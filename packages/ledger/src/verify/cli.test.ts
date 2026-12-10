// Spec 2.7: the CLI's arguments, and its output and exit code over an in-memory source.
import { buildChain, editPayload, memoryChainSource } from '../testing/chain-fixtures.ts';
import { parseVerifyArgs, runVerify } from './cli-lib.ts';

const CONN = ['--host', '127.0.0.1', '--port', '5432', '--role', 'worker', '--password-file', '/run/secrets/db-worker-paper'];

test('a full argument list parses; the binding comes from the database name', () => {
  expect(parseVerifyArgs(['verify', '--database', 'granivan_paper', '--chain', 'system', ...CONN])).toEqual({
    database: 'granivan_paper',
    binding: 'paper',
    target: { chain: 'system' },
    host: '127.0.0.1',
    port: 5432,
    role: 'worker',
    passwordFile: '/run/secrets/db-worker-paper',
  });
  expect(parseVerifyArgs(['verify', '--database', 'granivan_live', '--all', ...CONN]).binding).toBe('live');
});

test.each([
  ['missing --database', ['verify', '--chain', 'system', ...CONN]],
  ['both --chain and --all', ['verify', '--database', 'granivan_paper', '--chain', 'system', '--all', ...CONN]],
  ['neither --chain nor --all', ['verify', '--database', 'granivan_paper', ...CONN]],
  ['an unknown role', ['verify', '--database', 'granivan_paper', '--all', ...CONN.slice(0, 4), '--role', 'desk', ...CONN.slice(6)]],
  ['a database of no binding', ['verify', '--database', 'postgres', '--all', ...CONN]],
  ['a password on the command line', ['verify', '--database', 'granivan_paper', '--all', ...CONN, '--password', 'x']],
  ['no connection flags', ['verify', '--database', 'granivan_paper', '--all']],
  ['another command', ['seal', '--database', 'granivan_paper', '--all', ...CONN]],
])('%s is LEDGER_VERIFY_ARGS_INVALID', (_name, argv) => {
  expect(() => parseVerifyArgs(argv)).toThrow(/^LEDGER_VERIFY_ARGS_INVALID/);
});

test('--all prints one line per chain and exits 2 on a break, 0 when every chain verifies', async () => {
  const acct = '6f1c2a3b-4d5e-4f60-8a71-92b3c4d5e6f7';
  const good = buildChain({ chainId: 'system', count: 4, seed: 'cli' });
  const other = buildChain({ chainId: acct, count: 3, seed: 'cli' });
  const lines: string[] = [];
  const none = { maxSealedSeq: async () => null };
  expect(await runVerify({ all: true }, memoryChainSource({ system: good, [acct]: other }).source, none, (l) => lines.push(l))).toBe(0);
  expect(lines.map((l) => JSON.parse(l))).toEqual([
    { chain: acct, result: 'OK', records: '3' },
    { chain: 'system', result: 'OK', records: '4' },
  ]);
  lines.length = 0;
  const broken = editPayload('system', good, 2).rows;
  expect(await runVerify({ all: true }, memoryChainSource({ system: broken, [acct]: other }).source, none, (l) => lines.push(l))).toBe(2);
  expect(JSON.parse(lines[1] as string)).toMatchObject({ chain: 'system', result: 'BREAK', seq: '2', code: 'LEDGER_HASH_MISMATCH' });
});
