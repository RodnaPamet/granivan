// A merged migration is never edited: checked on throwaway git repositories, in a merge
// history and a squash history, through the same git reads the CI job makes.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classifyMigrationChanges, readMigrationChanges } from './migration-changes.ts';

// The work tree at cwd decides, even when a git hook has set these for another one.
const ENV = {
  ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE'].includes(k))),
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.invalid',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.invalid',
};

function repo(): { dir: string; git: (...a: string[]) => string; write: (p: string, t: string) => void } {
  const dir = mkdtempSync(join(tmpdir(), 'granivan-mig-git-'));
  const git = (...a: string[]) => execFileSync('git', a, { cwd: dir, env: ENV, encoding: 'utf8' }).trim();
  const write = (p: string, t: string) => {
    mkdirSync(join(dir, p, '..'), { recursive: true });
    writeFileSync(join(dir, p), t);
  };
  git('init', '-q', '-b', 'main');
  write('prisma/migrations/migration_lock.toml', 'provider = "postgresql"\n');
  write('prisma/migrations/20260101000000_a/migration.sql', 'SELECT 1;\n');
  write('prisma/migrations/20260101000001_b/migration.sql', 'SELECT 2;\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  return { dir, git, write };
}

function check(dir: string, base: string, head: string) {
  const { changes, baseDirs } = readMigrationChanges(dir, base, head);
  return classifyMigrationChanges(changes, baseDirs).map((f) => f.code);
}

test('a new migration after the merged ones passes, merged or squashed', () => {
  const r = repo();
  const base = r.git('rev-parse', 'HEAD');
  r.git('checkout', '-q', '-b', 'feature');
  r.write('prisma/migrations/20260101000002_c/migration.sql', 'SELECT 3;\n');
  r.git('add', '-A');
  r.git('commit', '-q', '-m', 'c');
  r.git('checkout', '-q', 'main');
  r.git('merge', '-q', '--no-ff', '-m', 'merge', 'feature');
  expect(check(r.dir, base, 'HEAD')).toEqual([]);
  r.git('reset', '-q', '--hard', base);
  r.git('merge', '-q', '--squash', 'feature');
  r.git('commit', '-q', '-m', 'squash');
  expect(check(r.dir, base, 'HEAD')).toEqual([]);
});

test.each([
  ['an edited merged file', (r: ReturnType<typeof repo>) => r.write('prisma/migrations/20260101000000_a/migration.sql', 'SELECT 9;\n'), 'MIGRATION_MERGED_EDITED'],
  ['a deleted merged directory', (r: ReturnType<typeof repo>) => rmSync(join(r.dir, 'prisma/migrations/20260101000001_b'), { recursive: true }), 'MIGRATION_MERGED_EDITED'],
  [
    'a renamed merged directory',
    (r: ReturnType<typeof repo>) => renameSync(join(r.dir, 'prisma/migrations/20260101000001_b'), join(r.dir, 'prisma/migrations/20260101000009_b')),
    'MIGRATION_MERGED_EDITED',
  ],
  ['a file added to a merged directory', (r: ReturnType<typeof repo>) => r.write('prisma/migrations/20260101000000_a/notes.md', 'x\n'), 'MIGRATION_MERGED_EDITED'],
  ['a changed lock file', (r: ReturnType<typeof repo>) => r.write('prisma/migrations/migration_lock.toml', 'provider = "mysql"\n'), 'MIGRATION_LOCK_CHANGED'],
  ['a new directory before the last merged one', (r: ReturnType<typeof repo>) => r.write('prisma/migrations/20250101000000_early/migration.sql', 'SELECT 0;\n'), 'MIGRATION_OUT_OF_ORDER'],
  ['a bad name', (r: ReturnType<typeof repo>) => r.write('prisma/migrations/20260101000002_Bad-Name/migration.sql', 'SELECT 0;\n'), 'MIGRATION_NAME_INVALID'],
])('%s fails', (_label, change, code) => {
  const r = repo();
  const base = r.git('rev-parse', 'HEAD');
  change(r);
  r.git('add', '-A');
  r.git('commit', '-q', '-m', 'change');
  expect(check(r.dir, base, 'HEAD')).toContain(code);
});

test('an unknown base, and a base with no migrations, cannot be checked', () => {
  const r = repo();
  expect(() => readMigrationChanges(r.dir, 'f'.repeat(40), 'HEAD')).toThrow(/^MIGRATION_BASE_MISSING/);
  const empty = mkdtempSync(join(tmpdir(), 'granivan-mig-git-'));
  const git = (...a: string[]) => execFileSync('git', a, { cwd: empty, env: ENV, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  writeFileSync(join(empty, 'README'), 'x\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'first');
  expect(() => readMigrationChanges(empty, 'HEAD', 'HEAD')).toThrow(/^MIGRATION_BASE_HAS_NO_MIGRATIONS/);
});
