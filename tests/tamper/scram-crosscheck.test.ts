// OD-91: the client-side SCRAM code agrees with PostgreSQL. The server computes a
// verifier for a known password; scramVerifies accepts that password and no other.
import { randomBytes } from 'node:crypto';
import { scramVerifies } from '../../scripts/db/lib/scram.ts';
import { withSuperuserForTamperTest } from '../helpers/db/tamper.ts';

jest.setTimeout(30_000);

test('scramVerifies agrees with a verifier PostgreSQL computed', async () => {
  const role = `granivan_test_role_${randomBytes(6).toString('hex')}_s`;
  await withSuperuserForTamperTest(async (t) => {
    try {
      await t.superuser.query(`SET password_encryption = 'scram-sha-256'`);
      await t.superuser.query(`CREATE ROLE ${role} NOLOGIN PASSWORD 'known'`);
      const rows = await t.superuser.query<{ v: string }>('SELECT rolpassword AS v FROM pg_authid WHERE rolname = $1', [role]);
      const v = rows[0]?.v ?? '';
      expect(v).toMatch(/^SCRAM-SHA-256\$4096:/);
      expect(scramVerifies('known', v)).toBe(true);
      expect(scramVerifies('other', v)).toBe(false);
    } finally {
      await t.superuser.query(`DROP ROLE IF EXISTS ${role}`);
    }
  });
});
