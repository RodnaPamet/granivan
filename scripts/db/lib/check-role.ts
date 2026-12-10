// The ephemeral read-only role a database check reads through (Step 0c2). Prisma's diff
// needs a connection URL, and it puts the URL, password included, on its schema engine's
// command line. So no OD-91 role's password ever goes there: each check creates a role
// with a random password, from a SCRAM verifier computed here (the plaintext never
// reaches the server or its log), valid ten minutes by the server's clock, two
// connections at most, CONNECT on one database and pg_read_all_data, and drops it when
// the check ends. Only on throwaway clusters (check-target.ts). A role the check could not
// drop is a finding, never silent.
import { randomBytes } from 'node:crypto';
import { generatePassword, scramVerifier } from './scram.ts';
import { quoteIdent, quoteLiteral } from './sql.ts';
import { CheckError, type Queryable } from './check-target.ts';

export const CHECK_ROLE_RE = /^granivan_check_[0-9a-f]{12}$/;

export interface CheckRole {
  readonly name: string;
  /** Held in memory only; for the one connection or URL the check makes. */
  readonly password: string;
}

export async function withCheckRole<T>(su: Queryable, database: string, fn: (role: CheckRole) => Promise<T>): Promise<T> {
  const name = `granivan_check_${randomBytes(6).toString('hex')}`;
  const password = generatePassword();
  const until = (await su.query<{ t: string }>(`SELECT (now() + interval '10 minutes')::text AS t`)).rows[0]?.t ?? '';
  await su.query(
    `CREATE ROLE ${quoteIdent(name)} LOGIN PASSWORD ${quoteLiteral(scramVerifier(password))} VALID UNTIL ${quoteLiteral(until)} ` +
      'CONNECTION LIMIT 2 NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT',
  );
  let outcome: { ok: true; value: T } | { ok: false; error: unknown };
  try {
    await su.query(`GRANT CONNECT ON DATABASE ${quoteIdent(database)} TO ${quoteIdent(name)}`);
    await su.query(`GRANT pg_read_all_data TO ${quoteIdent(name)}`);
    outcome = { ok: true, value: await fn({ name, password }) };
  } catch (error) {
    outcome = { ok: false, error };
  }
  const left: string[] = [];
  await su.query(`REVOKE CONNECT ON DATABASE ${quoteIdent(database)} FROM ${quoteIdent(name)}`).catch(() => left.push('REVOKE'));
  await su.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = $1', [name]).catch(() => undefined);
  await su.query(`DROP ROLE ${quoteIdent(name)}`).catch(() => left.push('DROP ROLE'));
  if (left.length > 0) throw new CheckError('MIGRATION_CHECK_ROLE_LEFT', `${name} (${left.join(', ')} failed)`);
  if (!outcome.ok) throw outcome.error;
  return outcome.value;
}
