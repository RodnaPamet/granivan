// OD-91, Step 0c item 3: a second bootstrap run with the same secrets directory changes
// nothing, its secret files and every password included; it refuses a missing file, a
// file whose password does not match, an unsafe directory, and a caller that is not the
// superuser. Every LOGIN role's password is a SCRAM-SHA-256 verifier; a group role has
// none. The snapshot reads only what the bootstrap owns, so another worker's scratch
// roles and databases cannot change it.
import { chmodSync, cpSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { BINDINGS, ROLE_BASES, loginRole, migratorRole } from '../../packages/db/src/roles.ts';
import { applyBootstrap, planBootstrap, type ExpectedRole } from '../../scripts/db/lib/bootstrap.ts';
import { asQueryable, connectAs, testDatabase, type RoleConnection } from '../helpers/db/harness.ts';
import { lastJsonLine, runDbCli } from '../helpers/db/cli.ts';
import { withSuperuserForTamperTest } from '../helpers/db/tamper.ts';

jest.setTimeout(120_000);

const EXPECTED = [...ROLE_BASES, ...BINDINGS.flatMap((b) => [...ROLE_BASES.map((base) => loginRole(base, b)), migratorRole(b)])];

async function snapshot(su: RoleConnection, secretsDir: string): Promise<unknown> {
  const roles = await su.query(
    `SELECT rolname, rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolcanlogin, rolreplication, rolbypassrls, rolpassword
       FROM pg_authid WHERE rolname = ANY($1) ORDER BY rolname`,
    [EXPECTED],
  );
  const members = await su.query(
    `SELECT m.rolname AS member, g.rolname AS grp FROM pg_auth_members am
       JOIN pg_roles m ON m.oid = am.member JOIN pg_roles g ON g.oid = am.roleid
      WHERE m.rolname = ANY($1) OR g.rolname = ANY($1) ORDER BY 1, 2`,
    [EXPECTED],
  );
  const dbs = await su.query(
    `SELECT datname, pg_get_userbyid(datdba) AS owner, datacl::text AS acl FROM pg_database
      WHERE datname IN ('granivan_paper', 'granivan_live', 'postgres', 'template1') ORDER BY 1`,
  );
  const files = readdirSync(secretsDir)
    .sort()
    .map((f) => {
      const st = lstatSync(join(secretsDir, f));
      return { f, bytes: readFileSync(join(secretsDir, f), 'hex'), mode: st.mode, size: st.size, mtime: st.mtimeMs, ino: st.ino };
    });
  return { roles, members, dbs, files };
}

function copyDir(from: string): string {
  const to = join(mkdtempSync(join(tmpdir(), 'granivan-boot-')), 'secrets');
  cpSync(from, to, { recursive: true });
  chmodSync(to, 0o700);
  return to;
}

test('a second run plans nothing and changes nothing, secret files included', async () => {
  await withSuperuserForTamperTest(async (t) => {
    const { args, secretsDir } = t.dbCli();
    const before = await snapshot(t.superuser, secretsDir);
    const r = runDbCli('bootstrap-roles.ts', ['--binding', 'both', ...args, '--secrets-dir', secretsDir]);
    expect([r.status, r.stderr]).toEqual([0, '']);
    expect(lastJsonLine(r.stdout)).toEqual({ ok: true, rolesCreated: [], filesWritten: [], databasesCreated: [] });
    expect(await snapshot(t.superuser, secretsDir)).toEqual(before);

    const verifiers = await t.superuser.query<{ rolname: string; rolpassword: string | null }>(
      'SELECT rolname, rolpassword FROM pg_authid WHERE rolname = ANY($1)',
      [EXPECTED],
    );
    for (const v of verifiers) {
      if ((ROLE_BASES as readonly string[]).includes(v.rolname)) expect([v.rolname, v.rolpassword]).toEqual([v.rolname, null]);
      else expect(v.rolpassword).toMatch(/^SCRAM-SHA-256\$4096:[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/);
    }
    // What the image ships is recorded on each run (shape only: no row carries a secret).
    const hba = await t.superuser.query('SELECT type, database, user_name, address, auth_method FROM pg_hba_file_rules');
    process.stdout.write(`pg_hba_file_rules: ${JSON.stringify(hba)}\n`);
    expect(hba.every((h) => h['auth_method'] === 'scram-sha-256')).toBe(true);
  });
});

test.each([
  ['a missing file', (d: string) => rmSync(join(d, 'db-worker-paper')), /BOOTSTRAP_SECRET_FILE_MISSING: db-worker-paper/],
  [
    'a changed password',
    (d: string) => {
      chmodSync(join(d, 'db-desk-live'), 0o600);
      writeFileSync(join(d, 'db-desk-live'), 'not-the-password');
      chmodSync(join(d, 'db-desk-live'), 0o400);
    },
    /BOOTSTRAP_PASSWORD_MISMATCH: db-desk-live/,
  ],
  ['a directory of mode 0755', (d: string) => chmodSync(d, 0o755), /BOOTSTRAP_SECRETS_DIR_UNSAFE/],
])('%s is refused and nothing changes', async (_label, damage, message) => {
  await withSuperuserForTamperTest(async (t) => {
    const { args, secretsDir } = t.dbCli();
    const dir = copyDir(secretsDir);
    damage(dir);
    const before = await snapshot(t.superuser, secretsDir);
    const r = runDbCli('bootstrap-roles.ts', ['--binding', 'both', ...args, '--secrets-dir', dir]);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(message);
    expect(await snapshot(t.superuser, secretsDir)).toEqual(before);
  });
});

test('a caller that is not the superuser is refused', async () => {
  const c = await connectAs('desk', 'paper', testDatabase('paper'));
  try {
    const plan = await planBootstrap(asQueryable(c), ['paper'], '/nonexistent', { uid: 0 });
    expect(plan.problems.map((p) => p.code)).toEqual(['BOOTSTRAP_REQUIRES_SUPERUSER']);
  } finally {
    await c.close();
  }
});

test('a new LOGIN role gets a 0400 file of 43 characters and a SCRAM verifier; a file-only role is created from its file', async () => {
  const hex = randomBytes(6).toString('hex');
  const fresh: ExpectedRole = { name: `granivan_test_role_${hex}_n`, login: true, memberOf: null, secretFile: `db-test-${hex}-n` };
  const fromFile: ExpectedRole = { name: `granivan_test_role_${hex}_f`, login: true, memberOf: null, secretFile: `db-test-${hex}-f` };
  const dir = join(mkdtempSync(join(tmpdir(), 'granivan-fresh-')), 'secrets');
  cpSync(mkdtempSync(join(tmpdir(), 'granivan-empty-')), dir, { recursive: true });
  chmodSync(dir, 0o700);
  writeFileSync(join(dir, fromFile.secretFile as string), 'Known_password-0123456789abcdefghijklmnopqr', { mode: 0o400 });
  await withSuperuserForTamperTest(async (t) => {
    try {
      const plan = {
        problems: [],
        roles: [
          { kind: 'create' as const, role: fresh, passwordFrom: 'new' as const },
          { kind: 'create' as const, role: fromFile, passwordFrom: 'file' as const },
        ],
        createDatabases: [],
        databases: [],
      };
      const summary = await applyBootstrap(asQueryable(t.superuser), plan, dir);
      expect(summary).toEqual({ rolesCreated: [fresh.name, fromFile.name], filesWritten: [fresh.secretFile], databasesCreated: [] });
      const st = lstatSync(join(dir, fresh.secretFile as string));
      expect(st.mode & 0o777).toBe(0o400);
      const pw = readFileSync(join(dir, fresh.secretFile as string), 'utf8');
      expect(pw).toMatch(/^[A-Za-z0-9_-]{43}$/);
      await t.scratchDatabase('paper', async (db) => {
        const su = await t.superuserOn(db);
        await su.query(`GRANT CONNECT ON DATABASE ${db.name} TO ${fresh.name}, ${fromFile.name}`);
        const a = await t.connectWithPassword(fresh.name, pw, db);
        expect(await a.query('SELECT current_user::text AS u')).toEqual([{ u: fresh.name }]);
        const b = await t.connectWithPassword(fromFile.name, 'Known_password-0123456789abcdefghijklmnopqr', db);
        expect(await b.query('SELECT current_user::text AS u')).toEqual([{ u: fromFile.name }]);
        await a.close();
        await b.close();
        await su.query(`REVOKE CONNECT ON DATABASE ${db.name} FROM ${fresh.name}, ${fromFile.name}`);
      });
    } finally {
      await t.superuser.query(`DROP ROLE IF EXISTS ${fresh.name}`);
      await t.superuser.query(`DROP ROLE IF EXISTS ${fromFile.name}`);
    }
  });
});
