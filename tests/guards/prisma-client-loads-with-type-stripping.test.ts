// Step 0c: a granivan process is started with `node file.ts` (Node's type stripping, no
// build step), so packages/db and the generated Prisma client must load that way, under
// the network guard. Jest's swc transform would hide a file that only loads through a
// compiler; a planted enum shows the child does fail on one.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REPO_ROOT } from '../helpers/repo-files.ts';

jest.setTimeout(60_000);

function load(file: string, expression: string): { status: number | null; stderr: string; stdout: string } {
  const r = spawnSync(
    process.execPath,
    [
      '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',
      '--import', join(REPO_ROOT, 'tests/setup/network-guard.setup.ts'),
      '--input-type=module',
      '-e', `const m = await import(${JSON.stringify(file)}); console.log(${expression});`,
    ],
    { cwd: REPO_ROOT, encoding: 'utf8', env: { PATH: process.env['PATH'] ?? '' } },
  );
  return { status: r.status, stderr: r.stderr, stdout: r.stdout };
}

test('packages/db, with the generated client, loads under plain node', () => {
  const r = load(join(REPO_ROOT, 'packages/db/src/index.ts'), 'typeof m.createDbClient');
  expect([r.status, r.stdout.trim(), r.stderr]).toEqual([0, 'function', '']);
});

test('a planted file that needs a compiler (an enum) fails the same command', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'granivan-strip-')), 'planted.mts');
  writeFileSync(file, 'export enum E { A }\n');
  const r = load(file, 'm.E');
  expect(r.status).not.toBe(0);
  expect(r.stderr).toContain('planted.mts');
});
