// Shared by Step 0c2's tamper tests. A scratch database built from the migrations alone,
// through the real migrate command: the harness templates hold 0c's authority fixture
// tables, which no Prisma model names, so a schema comparison runs on this instead of a
// clone. And a copy of this tree's code with its own prisma/migrations, as the
// orchestrator builds its base tree: running scripts/db from it reads those files.
import { cpSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Binding } from '../../../packages/db/src/roles.ts';
import { REPO_ROOT } from '../../helpers/repo-files.ts';
import { runDbCli } from '../../helpers/db/cli.ts';
import type { TamperContext } from '../../helpers/db/tamper.ts';
import type { TestDatabase } from '../../helpers/db/harness.ts';

export const liveFlag = (binding: Binding): string[] => (binding === 'live' ? ['--i-am-applying-a-promoted-manifest'] : []);

/** The migrate command's flags for `db`, from `tree`'s point of view. */
export const migrateArgs = (t: TamperContext, db: TestDatabase): string[] => [
  '--binding', db.binding, ...liveFlag(db.binding), ...t.dbCli().migrateArgs, '--database', db.name,
];

/** The flags of a database check against `db`: the superuser's name and file, never a password. */
export const checkArgs = (t: TamperContext, db: TestDatabase): string[] => ['--binding', db.binding, ...t.dbCli().args, '--database', db.name];

/** Runs fn on an empty scratch database of `binding` after migrating it from `tree`. */
export async function withMigratedScratch<T>(t: TamperContext, binding: Binding, fn: (db: TestDatabase) => Promise<T>, tree: string = REPO_ROOT): Promise<T> {
  return t.scratchDatabase(
    binding,
    async (db) => {
      const r = runDbCli('migrate.ts', migrateArgs(t, db), {}, tree);
      if (r.status !== 0) throw new Error(`migrate failed: ${r.stderr}`);
      return fn(db);
    },
    { empty: true },
  );
}

/** A copy of this tree's code whose prisma/migrations holds the real files plus `extra`. */
export function treeWithMigrations(extra: Readonly<Record<string, string>> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'granivan-tree-'));
  for (const entry of ['package.json', 'scripts', 'packages']) {
    cpSync(join(REPO_ROOT, entry), join(root, entry), { recursive: true, filter: (src) => !src.includes('/node_modules') });
  }
  symlinkSync(join(REPO_ROOT, 'node_modules'), join(root, 'node_modules'));
  cpSync(join(REPO_ROOT, 'prisma', 'migrations'), join(root, 'prisma', 'migrations'), { recursive: true });
  for (const [name, sql] of Object.entries(extra)) {
    mkdirSync(join(root, 'prisma', 'migrations', name), { recursive: true });
    writeFileSync(join(root, 'prisma', 'migrations', name, 'migration.sql'), sql);
  }
  return root;
}
