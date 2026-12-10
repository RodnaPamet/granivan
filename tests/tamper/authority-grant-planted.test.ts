// §3.4, OD-88: the authority-grant guard passes a migration granting worker INSERT on
// trading_trigger and fails every other write grant to desk or worker on an authority
// table, through a column grant, a LOGIN role or a membership chain, and through a
// SECURITY DEFINER function a guarded role may execute. Each planted migration is
// applied after the real ones on a scratch clone of the paper template.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SECURITY_DEFINER_FUNCTIONS } from '../../packages/db/src/grants.ts';
import { listMigrations } from '../../packages/db/src/migrate/files.ts';
import { applyMigrations } from '../../packages/db/src/migrate/runner.ts';
import { REPO_ROOT } from '../helpers/repo-files.ts';
import { asQueryable } from '../helpers/db/harness.ts';
import { withSuperuserForTamperTest } from '../helpers/db/tamper.ts';
import { authorityGrantViolations, defaultGuardedRoles } from '../guards/lib/authority-grants.ts';

jest.setTimeout(120_000);

const PLANTED = join(REPO_ROOT, 'tests/fixtures/migrations-planted');
const REAL = listMigrations(join(REPO_ROOT, 'prisma/migrations'));

function planted(name: string) {
  const sql = readFileSync(join(PLANTED, `${name}.sql`), 'utf8');
  return { name: `99991231235959_${name}`, sha256: 'f'.repeat(64), sql };
}

const CASES: [string, { role: string; table: string; privilege: string }[]][] = [
  ['worker_insert_trading_trigger', []],
  ['worker_update_trading_trigger', [{ role: 'worker', table: 'trading_trigger', privilege: 'UPDATE' }, { role: 'worker_paper', table: 'trading_trigger', privilege: 'UPDATE' }]],
  ['worker_delete_trading_trigger', [{ role: 'worker', table: 'trading_trigger', privilege: 'DELETE' }, { role: 'worker_paper', table: 'trading_trigger', privilege: 'DELETE' }]],
  ['worker_truncate_trading_trigger', [{ role: 'worker', table: 'trading_trigger', privilege: 'TRUNCATE' }, { role: 'worker_paper', table: 'trading_trigger', privilege: 'TRUNCATE' }]],
  ['desk_insert_trading_trigger', [{ role: 'desk', table: 'trading_trigger', privilege: 'INSERT' }, { role: 'desk_paper', table: 'trading_trigger', privilege: 'INSERT' }]],
  ['desk_update_trading_trigger', [{ role: 'desk', table: 'trading_trigger', privilege: 'UPDATE' }, { role: 'desk_paper', table: 'trading_trigger', privilege: 'UPDATE' }]],
  ['desk_insert_mandate', [{ role: 'desk', table: 'mandate', privilege: 'INSERT' }, { role: 'desk_paper', table: 'mandate', privilege: 'INSERT' }]],
  ['worker_insert_mandate', [{ role: 'worker', table: 'mandate', privilege: 'INSERT' }, { role: 'worker_paper', table: 'mandate', privilege: 'INSERT' }]],
  ['desk_insert_mandate_column', [{ role: 'desk', table: 'mandate', privilege: 'INSERT' }, { role: 'desk_paper', table: 'mandate', privilege: 'INSERT' }]],
  ['desk_paper_insert_mandate', [{ role: 'desk_paper', table: 'mandate', privilege: 'INSERT' }]],
];

test.each(CASES)('planted %s: the guard reports exactly %j', async (name, expected) => {
  await withSuperuserForTamperTest(async (t) => {
    await t.scratchDatabase('paper', async (db) => {
      const m = await t.migrator('paper', db);
      const result = await applyMigrations(asQueryable(m), [...REAL, planted(name)]);
      expect(result.applied).toEqual([`99991231235959_${name}`]);
      expect(await authorityGrantViolations(m, defaultGuardedRoles('paper'))).toEqual(expected);
    });
  });
});

test('a grant through a membership chain counts; scratch roles touch no shared role', async () => {
  const hex = randomBytes(6).toString('hex');
  const a = `granivan_test_role_${hex}_a`;
  const b = `granivan_test_role_${hex}_b`;
  await withSuperuserForTamperTest(async (t) => {
    try {
      await t.superuser.query(`CREATE ROLE ${a} NOLOGIN`);
      await t.superuser.query(`CREATE ROLE ${b} NOLOGIN IN ROLE ${a}`);
      await t.scratchDatabase('paper', async (db) => {
        const m = await t.migrator('paper', db);
        await m.query(`GRANT INSERT ON mandate TO ${a}`);
        expect(await authorityGrantViolations(m, [b])).toEqual([{ role: b, table: 'mandate', privilege: 'INSERT' }]);
        expect(await authorityGrantViolations(m, defaultGuardedRoles('paper'))).toEqual([]);
        await m.query(`REVOKE ALL ON mandate FROM ${a}`);
      });
    } finally {
      await t.superuser.query(`DROP ROLE IF EXISTS ${b}`);
      await t.superuser.query(`DROP ROLE IF EXISTS ${a}`);
    }
  });
});

test('a SECURITY DEFINER function writing mandate, executable by worker, is caught unless declared', async () => {
  const entry = (writes: string[]) => ({
    schema: 'public',
    name: 'planted_write_mandate',
    identityArgs: '',
    reason: 'planted',
    executableBy: ['worker' as const],
    writesAuthorityTables: writes,
    readsBrokerAccountNumber: false as const,
  });
  await withSuperuserForTamperTest(async (t) => {
    await t.scratchDatabase('paper', async (db) => {
      const m = await t.migrator('paper', db);
      await applyMigrations(asQueryable(m), [...REAL, planted('security_definer_mandate')]);
      const roles = defaultGuardedRoles('paper');
      const fn = 'public.planted_write_mandate()';
      // The declared functions (Step 0d's ledger writers) stay on the list; the planted one is judged.
      expect(await authorityGrantViolations(m, roles, SECURITY_DEFINER_FUNCTIONS)).toEqual(
        ['worker', 'worker_paper'].map((role) => ({ role, table: '*', privilege: 'EXECUTE', fn })),
      );
      expect(await authorityGrantViolations(m, roles, [...SECURITY_DEFINER_FUNCTIONS, entry([])])).toEqual(
        ['worker', 'worker_paper'].map((role) => ({ role, table: 'mandate', privilege: 'EXECUTE', fn })),
      );
      expect(await authorityGrantViolations(m, roles, [...SECURITY_DEFINER_FUNCTIONS, entry(['mandate'])])).toEqual([]);
    });
  });
});
