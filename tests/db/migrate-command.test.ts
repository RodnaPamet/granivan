// Step 0c, items 1 and 2: the migrate command refuses a live run without the explicit
// flag before it reads a secret or opens a socket, refuses a password or URL argument,
// and refuses a database name outside its binding. The success paths are in
// tests/tamper/migrate-command-applies.test.ts and CI's migrate steps.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { REPO_ROOT } from '../helpers/repo-files.ts';

function migrate(...args: string[]): { status: number | null; stderr: string } {
  const r = spawnSync(
    process.execPath,
    ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--import', join(REPO_ROOT, 'tests/setup/network-guard.setup.ts'), join(REPO_ROOT, 'scripts/db/migrate.ts'), ...args],
    { cwd: REPO_ROOT, encoding: 'utf8', env: { PATH: process.env['PATH'] ?? '' } },
  );
  return { status: r.status, stderr: r.stderr };
}

const BASE = ['--host', '127.0.0.1', '--port', '1', '--secrets-dir', '/nonexistent'];

test('--binding live without the flag exits 2 with LIVE_MIGRATION_NOT_ALLOWED, before the secrets are read', () => {
  const r = migrate('--binding', 'live', ...BASE);
  expect(r.status).toBe(2);
  expect(r.stderr).toMatch(/^LIVE_MIGRATION_NOT_ALLOWED/);
  expect(r.stderr).not.toMatch(/DB_PASSWORD_FILE_INVALID|ECONNREFUSED/);
});

test.each([
  [['--binding', 'paper', '--password-file', 'x', ...BASE], /^MIGRATE_ARGS_INVALID: unknown flag --password-file/],
  [['--binding', 'paper', '--password', 'x', ...BASE], /^MIGRATE_ARGS_INVALID: --password/],
  [['--binding', 'paper', '--url', 'postgres://x', ...BASE], /^MIGRATE_ARGS_INVALID: --url/],
  [['--binding', 'paper', '--i-am-applying-a-promoted-manifest', ...BASE], /^MIGRATE_ARGS_INVALID: --i-am-applying/],
  [['--binding', 'paper', '--database', 'granivan_live', ...BASE], /^MIGRATE_DATABASE_NAME_REFUSED/],
  [['--binding', 'paper', '--database', 'postgres', ...BASE], /^MIGRATE_DATABASE_NAME_REFUSED/],
])('%j is refused', (args, message) => {
  const r = migrate(...args);
  expect(r.status).toBe(2);
  expect(r.stderr).toMatch(message);
});

test('with valid arguments it reaches the secrets directory (and fails there, here)', () => {
  const r = migrate('--binding', 'paper', ...BASE);
  expect(r.status).toBe(1);
  expect(r.stderr).toMatch(/^DB_PASSWORD_FILE_INVALID/);
});
