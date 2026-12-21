// The paper account command's pure parts (Step 1b0 item 12): paper only, the number from
// a secret file of mode 0400 and never from an argument, one transaction, a second run
// with the same alias and number a no-op, any other row a refusal. The run against a real
// paper database is tests/tamper/paper-account-row-inserted-by-the-migrator.test.ts.
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ArgsError } from './args.ts';
import { secretFileName } from '../../../packages/db/src/roles.ts';
import { PaperAccountRefusal, insertPaperAccount, parsePaperAccountArgs, readAccountNumber, type Queryable } from './paper-account.ts';

// Built by concatenation: a fake paper id, never a real one, and never a literal beside an
// account-like name (the secret scan's ibkr-account-number rule, MK-29).
const NUMBER = 'DU' + '1234567';
const OTHER = 'DU' + '7654321';
const BASE = ['--host', '127.0.0.1', '--port', '5432', '--secrets-dir', '/run/secrets', '--alias', 'paper-main'];

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'paper-account-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function secret(content: string, mode = 0o400): string {
  const f = join(dir, 'ibkr-account-id-paper');
  writeFileSync(f, content);
  chmodSync(f, mode);
  return f;
}

describe('arguments', () => {
  test('the paper database, the migrator file and the account secret come from the secrets directory', () => {
    expect(parsePaperAccountArgs(BASE)).toEqual({
      host: '127.0.0.1',
      port: 5432,
      secretsDir: '/run/secrets',
      database: 'granivan_paper',
      alias: 'paper-main',
      accountIdFile: '/run/secrets/ibkr-account-id-paper',
      migratorPasswordFile: join('/run/secrets', secretFileName('migrator', 'paper')),
    });
  });

  test.each([
    [['--database', 'granivan_live'], 'PAPER_ACCOUNT_DATABASE_REFUSED'],
    [['--database', 'postgres'], 'PAPER_ACCOUNT_DATABASE_REFUSED'],
    [['--binding', 'live'], 'PAPER_ACCOUNT_ARGS_INVALID'],
    [['--account-number', NUMBER], 'PAPER_ACCOUNT_ARGS_INVALID'],
    [['--password', 'x'], 'PAPER_ACCOUNT_ARGS_INVALID'],
    [['--url', 'postgres://x'], 'PAPER_ACCOUNT_ARGS_INVALID'],
  ])('%j is refused', (extra, code) => {
    let err: unknown;
    try {
      parsePaperAccountArgs([...BASE, ...extra]);
    } catch (e) {
      err = e;
    }
    expect(err instanceof ArgsError || err instanceof PaperAccountRefusal).toBe(true);
    expect((err as { code: string }).code).toBe(code);
  });

  test.each([['Paper'], [NUMBER.toLowerCase() + 'x'.repeat(30)], ['']])('the alias %j is refused', (alias) => {
    const args = [...BASE.slice(0, -1), alias];
    expect(() => parsePaperAccountArgs(args)).toThrow(/PAPER_ACCOUNT_ARGS_INVALID|needs a value/);
  });
});

describe('the account secret', () => {
  test('a 0400 file with one account number is read', () => {
    expect(readAccountNumber(secret(NUMBER))).toBe(NUMBER);
  });

  test.each([
    ['readable by others', NUMBER, 0o444],
    ['with a trailing newline', `${NUMBER}\n`, 0o400],
    ['empty', '', 0o400],
    ['not an account number', 'paper-main', 0o400],
  ])('a file %s is refused, and the refusal never quotes its content', (_label, content, mode) => {
    const f = secret(content, mode);
    let err: unknown;
    try {
      readAccountNumber(f);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(PaperAccountRefusal);
    expect((err as PaperAccountRefusal).code).toBe('PAPER_ACCOUNT_SECRET_INVALID');
    expect((err as Error).message).not.toContain(NUMBER);
  });

  test('a missing file is refused', () => {
    expect(() => readAccountNumber(join(dir, 'absent'))).toThrow(/PAPER_ACCOUNT_SECRET_INVALID/);
  });
});

/** A fake connection over one in-memory account table; records every statement. */
function fakeDb(rows: Record<string, unknown>[]): Queryable & { statements: string[] } {
  const statements: string[] = [];
  return {
    statements,
    async query(text, values) {
      statements.push(text.split(' ').slice(0, 2).join(' '));
      if (text.startsWith('SELECT')) return { rows: rows.map((r) => ({ ...r })) };
      if (text.startsWith('INSERT')) {
        rows.push({ account_id: 'generated', alias: values?.[0], broker_account_number: values?.[1] });
        return { rows: [{ account_id: 'generated' }] };
      }
      return { rows: [] };
    },
  };
}

describe('the insert', () => {
  test('an empty table gets the row, in one transaction, and the result names no number', async () => {
    const db = fakeDb([]);
    const r = await insertPaperAccount(db, 'paper-main', NUMBER);
    expect(r).toEqual({ account_id: 'generated', alias: 'paper-main', inserted: true });
    expect(JSON.stringify(r)).not.toContain(NUMBER);
    expect(db.statements).toEqual(['BEGIN', 'LOCK TABLE', 'SELECT account_id,', 'INSERT INTO', 'COMMIT']);
  });

  test('a second run with the same alias and number inserts nothing', async () => {
    const db = fakeDb([{ account_id: 'a1', alias: 'paper-main', broker_account_number: NUMBER }]);
    expect(await insertPaperAccount(db, 'paper-main', NUMBER)).toEqual({ account_id: 'a1', alias: 'paper-main', inserted: false });
    expect(db.statements).not.toContain('INSERT INTO');
  });

  test.each([
    ['another number under the alias', [{ account_id: 'a1', alias: 'paper-main', broker_account_number: OTHER }]],
    ['another alias for the number', [{ account_id: 'a1', alias: 'paper-old', broker_account_number: NUMBER }]],
    ['two rows', [{ account_id: 'a1', alias: 'paper-main', broker_account_number: NUMBER }, { account_id: 'a2', alias: 'b', broker_account_number: null }]],
  ])('%s is refused, rolled back, and the refusal names aliases only', async (_label, rows) => {
    const db = fakeDb(rows);
    const err = await insertPaperAccount(db, 'paper-main', NUMBER).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PaperAccountRefusal);
    expect((err as PaperAccountRefusal).code).toBe('PAPER_ACCOUNT_CONFLICT');
    expect((err as Error).message).not.toContain(NUMBER);
    expect((err as Error).message).not.toContain(OTHER);
    expect(db.statements.at(-1)).toBe('ROLLBACK');
    expect(db.statements).not.toContain('INSERT INTO');
  });
});
