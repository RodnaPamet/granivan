// OD-91: every LOGIN role authenticates with SCRAM-SHA-256 and a password the bootstrap
// generated; a wrong or missing password is refused. The client factory reads the
// password from a secret file and refuses an unsafe one before any socket opens.
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import net from 'node:net';
import { join } from 'node:path';
import { createDbClient } from '../../packages/db/src/client.ts';
import { sqlstateOf } from '../../packages/db/src/errors.ts';
import { BINDINGS, ROLE_BASES, loginRole, migratorRole } from '../../packages/db/src/roles.ts';
import { HARNESS_CLIENT_LIMITS, attemptLogin, dbClientAs, rolePasswordFile, runRecord, testDatabase } from '../helpers/db/harness.ts';
import { refusalOf } from '../helpers/db/refusal.ts';
import { startupProbe } from '../helpers/db/startup-probe.ts';

jest.setTimeout(30_000);

function passwordFile(content: string, mode = 0o600): string {
  const dir = mkdtempSync(join(tmpdir(), 'granivan-login-'));
  const file = join(dir, 'pw');
  writeFileSync(file, content);
  chmodSync(file, mode);
  return file;
}

function deskClient(file: string) {
  const run = runRecord();
  return createDbClient({
    host: run.host,
    port: run.port,
    database: testDatabase('paper').name,
    role: 'desk_paper',
    passwordFile: file,
    binding: 'paper',
    applicationName: 'granivan-test',
    ...HARNESS_CLIENT_LIMITS,
  });
}

async function firstTransaction(file: string): Promise<unknown> {
  const db = deskClient(file);
  try {
    return await db.transaction((tx) => tx.$queryRaw`SELECT current_user AS u`);
  } finally {
    await db.close().catch(() => undefined);
  }
}

test('the right file logs in as desk_paper', async () => {
  const db = dbClientAs('desk', 'paper');
  try {
    expect(await db.transaction((tx) => tx.$queryRaw`SELECT current_user::text AS u`)).toEqual([{ u: 'desk_paper' }]);
  } finally {
    await db.close();
  }
  expect(rolePasswordFile('desk', 'paper')).toMatch(/db-desk-paper$/);
});

test('a wrong password is refused by the server with 28P01', async () => {
  let err: unknown;
  try {
    await firstTransaction(passwordFile('not-the-password'));
  } catch (e) {
    err = e;
  }
  expect(sqlstateOf(err) ?? (err instanceof Error ? err.message : String(err))).toMatch(/28P01|password authentication failed/);
});

test('an empty or group-readable file is refused by the client before any socket (DB_PASSWORD_FILE_INVALID)', async () => {
  // A socket opened first would leave a half-open backend ('starting', until
  // authentication_timeout) that holds up every DROP DATABASE on the cluster
  // (packages/db/src/client.ts). The spy proves no connection is attempted.
  const connect = jest.spyOn(net.Socket.prototype, 'connect');
  try {
    for (const file of [passwordFile(''), passwordFile('x', 0o644), passwordFile('x\n')]) {
      const r = await refusalOf(firstTransaction(file));
      expect(r.message).toMatch(/DB_PASSWORD_FILE_INVALID/);
    }
    expect(connect).not.toHaveBeenCalled();
  } finally {
    connect.mockRestore();
  }
});

test('the server asks for SASL even when the client has no password', async () => {
  const r = await refusalOf(attemptLogin('desk_paper', undefined, testDatabase('paper')));
  expect(r.message).toMatch(/SASL: SCRAM-SERVER-FIRST-MESSAGE: client password must be a string/);
});

test('every LOGIN role, the migrators included, is offered SCRAM-SHA-256 and nothing else', async () => {
  const run = runRecord();
  const roles = [...BINDINGS.flatMap((b) => ROLE_BASES.map((base) => loginRole(base, b))), ...BINDINGS.map(migratorRole)];
  expect(roles).toHaveLength(28);
  for (const role of roles) {
    const binding = role.endsWith('_live') ? 'live' : 'paper';
    expect([role, await startupProbe(run.host, run.port, role, `granivan_${binding}`)]).toEqual([
      role,
      { type: 'R', code: 10, mechs: ['SCRAM-SHA-256'] },
    ]);
  }
});

test('the harness refuses a migrator or the superuser for a login attempt', async () => {
  for (const user of [migratorRole('paper'), 'postgres']) {
    const r = await refusalOf(attemptLogin(user, 'x', testDatabase('paper')));
    expect(r.message).toMatch(/^HARNESS_PRIVILEGED_ROLE_REFUSED/);
  }
});

test('a group role cannot log in: it has no password, so SCRAM fails (28P01)', async () => {
  const r = await refusalOf(attemptLogin('desk', 'anything', testDatabase('paper')));
  expect(r.sqlstate).toBe('28P01');
});
