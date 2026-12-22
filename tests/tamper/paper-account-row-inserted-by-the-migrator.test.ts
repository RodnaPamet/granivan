// Step 1b0 item 12 (owner's ruling of 2026-12-12, Step 1R; G37, OD-91): the one-off
// command scripts/db/insert-paper-account.ts inserts the paper account row as
// migrator_paper, on a fresh paper database just migrated by the migrate command (the
// order the owner runs them in, deploy/README.md); a second run changes nothing; another
// account is refused; the output never holds the account number. No application role
// gains write on `account` (tests/db/role-grants.test.ts holds that).
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lastJsonLine, runDbCli } from '../helpers/db/cli.ts';
import { withSuperuserForTamperTest } from '../helpers/db/tamper.ts';

jest.setTimeout(120_000);

// Fake paper ids, built by concatenation (the secret scan's ibkr-account-number rule).
const NUMBER = 'DU' + '1234567';
const OTHER = 'DU' + '7654321';

test('the paper account row is inserted once, as the migrator, and the number is never printed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'paper-account-'));
  const secretFile = (name: string, value: string): string => {
    const f = join(dir, name);
    writeFileSync(f, value);
    chmodSync(f, 0o400);
    return f;
  };
  const own = secretFile('own', NUMBER);
  const other = secretFile('other', OTHER);
  try {
    await withSuperuserForTamperTest(async (t) => {
      await t.scratchDatabase(
        'paper',
        async (db) => {
          const cli = t.dbCli();
          const migrated = runDbCli('migrate.ts', ['--binding', 'paper', ...cli.migrateArgs, '--database', db.name], cli.env);
          expect([migrated.status, migrated.stderr]).toEqual([0, '']);
          const run = (alias: string, file: string) =>
            runDbCli('insert-paper-account.ts', [...cli.migrateArgs, '--database', db.name, '--alias', alias, '--account-id-file', file], cli.env);

          const first = run('paper-main', own);
          expect([first.status, first.stderr]).toEqual([0, '']);
          const row = lastJsonLine<{ account_id: string; alias: string; inserted: boolean }>(first.stdout);
          expect(row).toMatchObject({ ok: true, alias: 'paper-main', inserted: true });

          const again = run('paper-main', own);
          expect(again.status).toBe(0);
          expect(lastJsonLine(again.stdout)).toMatchObject({ account_id: row.account_id, inserted: false });

          const refused = run('paper-main', other);
          expect(refused.status).toBe(2);
          expect(refused.stderr).toMatch(/^PAPER_ACCOUNT_CONFLICT/);

          for (const r of [first, again, refused]) {
            expect(r.stdout + r.stderr).not.toContain(NUMBER);
            expect(r.stdout + r.stderr).not.toContain(OTHER);
          }

          const m = await t.migrator('paper', db);
          const rows = await m.query('SELECT account_id, alias, broker_account_number, binding FROM account');
          expect(rows).toEqual([{ account_id: row.account_id, alias: 'paper-main', broker_account_number: NUMBER, binding: 'PAPER' }]);
        },
        { empty: true },
      );
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
