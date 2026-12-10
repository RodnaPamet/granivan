// Step 0c2: the generated client is what the schema generates, byte for byte. Runs the
// real check, with the real `prisma generate` and the hash-checked engine, against the
// repository's client and against planted schemas.
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REPO_ROOT } from '../../tests/helpers/repo-files.ts';
import { runDbCli } from '../../tests/helpers/db/cli.ts';

jest.setTimeout(180_000);

function plantedSchema(change: (account: string) => string): string {
  const dir = join(mkdtempSync(join(tmpdir(), 'granivan-schema-')), 'schema');
  cpSync(join(REPO_ROOT, 'prisma/schema'), dir, { recursive: true });
  const file = join(dir, 'account.prisma');
  writeFileSync(file, change(readFileSync(file, 'utf8')));
  return dir;
}

test('the repository\'s generated client is fresh', () => {
  expect(process.env['PRISMA_SCHEMA_ENGINE_BINARY']).toBeTruthy();
  const r = runDbCli('check-prisma-client-fresh.ts', []);
  expect([r.status, r.stdout]).toEqual([0, expect.stringMatching(/^client files=\d+/)]);
});

test('a field made optional, every name unchanged, makes the client stale', () => {
  const schema = plantedSchema((s) => s.replace('  alias               String         @unique', '  alias               String?        @unique'));
  const r = runDbCli('check-prisma-client-fresh.ts', ['--schema', schema]);
  expect(r.status).toBe(1);
  expect(r.stdout).toMatch(/PRISMA_CLIENT_STALE: differs models\/Account.ts/);
});

test('a missing client cannot be checked', () => {
  const r = runDbCli('check-prisma-client-fresh.ts', ['--client', join(tmpdir(), 'granivan-no-client')]);
  expect([r.status, r.stdout]).toEqual([2, expect.stringMatching(/^PRISMA_CLIENT_MISSING/)]);
});
