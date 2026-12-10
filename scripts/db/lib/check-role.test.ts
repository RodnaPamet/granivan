// The check role is made from a SCRAM verifier (the plaintext never reaches the server),
// expires by the server's clock, and is dropped even when the check throws; a role the
// check cannot drop is a finding.
import { withCheckRole, CHECK_ROLE_RE } from './check-role.ts';

function fake(failOn?: RegExp) {
  const statements: string[] = [];
  return {
    statements,
    async query<R extends Record<string, unknown>>(sql: string): Promise<{ rows: R[] }> {
      statements.push(sql);
      if (failOn !== undefined && failOn.test(sql)) throw new Error('refused');
      if (sql.includes('now() + interval')) return { rows: [{ t: '2026-12-10 19:10:00+00' } as unknown as R] };
      return { rows: [] };
    },
  };
}

test('the role is created, used and dropped; its password never reaches a statement', async () => {
  const conn = fake();
  let seen = { name: '', password: '' };
  await withCheckRole(conn, 'granivan_paper', async (r) => {
    seen = r;
  });
  expect(seen.name).toMatch(CHECK_ROLE_RE);
  expect(seen.password).toMatch(/^[A-Za-z0-9_-]{43}$/);
  const create = conn.statements.find((s) => s.startsWith('CREATE ROLE')) ?? '';
  expect(create).toMatch(/PASSWORD 'SCRAM-SHA-256\$4096:[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+'/);
  expect(create).toContain("VALID UNTIL '2026-12-10 19:10:00+00'");
  expect(create).toContain('CONNECTION LIMIT 2');
  expect(conn.statements.some((s) => s.includes(seen.password))).toBe(false);
  expect(conn.statements.at(-1)).toBe(`DROP ROLE "${seen.name}"`);
});

test('the role is dropped when the check throws', async () => {
  const conn = fake();
  await expect(withCheckRole(conn, 'granivan_paper', () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
  expect(conn.statements.at(-1)).toMatch(/^DROP ROLE "granivan_check_[0-9a-f]{12}"$/);
});

test.each([/^DROP ROLE/, /^REVOKE CONNECT/])('a failed %s is MIGRATION_CHECK_ROLE_LEFT', async (failOn) => {
  await expect(withCheckRole(fake(failOn), 'granivan_paper', async () => 1)).rejects.toThrow(/^MIGRATION_CHECK_ROLE_LEFT: granivan_check_/);
});
