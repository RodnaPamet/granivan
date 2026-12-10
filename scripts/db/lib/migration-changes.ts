// A merged migration is never edited (Step 0c2, item 1). Compares the migrations of a
// head commit with those of its base (main): any change to a file that exists at base,
// a file added to a base directory, a change to migration_lock.toml, a new directory
// that does not sort after every base directory, or a bad name, is a finding. A rename
// shows as a delete plus an add, so it fails too.
import { execFileSync } from 'node:child_process';
import { MIGRATION_NAME_RE } from '../../../packages/db/src/migrate/files.ts';

export const MIGRATIONS_PATH = 'prisma/migrations';

export interface NameStatus {
  /** git's status letter: A, M, D, T (renames are off). */
  readonly status: string;
  readonly path: string;
}

export interface ChangeFinding {
  readonly code: 'MIGRATION_MERGED_EDITED' | 'MIGRATION_LOCK_CHANGED' | 'MIGRATION_OUT_OF_ORDER' | 'MIGRATION_NAME_INVALID';
  readonly detail: string;
}

const byteOrder = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function classifyMigrationChanges(changes: readonly NameStatus[], baseDirs: readonly string[]): ChangeFinding[] {
  const out: ChangeFinding[] = [];
  const base = new Set(baseDirs);
  const lastBase = [...baseDirs].sort(byteOrder).at(-1);
  const newDirs = new Set<string>();
  for (const c of changes) {
    const rel = c.path.slice(MIGRATIONS_PATH.length + 1);
    if (rel === 'migration_lock.toml') {
      out.push({ code: 'MIGRATION_LOCK_CHANGED', detail: c.path });
      continue;
    }
    const [dir, ...rest] = rel.split('/');
    if (dir === undefined) continue;
    if (base.has(dir)) {
      out.push({ code: 'MIGRATION_MERGED_EDITED', detail: `${c.status} ${c.path}` });
      continue;
    }
    if (c.status !== 'A') continue; // a change to a file that is new on this branch
    newDirs.add(dir);
    if (rest.join('/') !== 'migration.sql') out.push({ code: 'MIGRATION_NAME_INVALID', detail: `${c.path}: a migration directory holds migration.sql only` });
  }
  for (const dir of [...newDirs].sort(byteOrder)) {
    if (!MIGRATION_NAME_RE.test(dir)) out.push({ code: 'MIGRATION_NAME_INVALID', detail: dir });
    else if (lastBase !== undefined && byteOrder(dir, lastBase) <= 0) {
      out.push({ code: 'MIGRATION_OUT_OF_ORDER', detail: `${dir} <= ${lastBase}` });
    }
  }
  return out;
}

function git(cwd: string, args: readonly string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
}

export class BaseError extends Error {
  readonly code: 'MIGRATION_BASE_MISSING' | 'MIGRATION_BASE_HAS_NO_MIGRATIONS' | 'MIGRATION_DISPATCH_NOT_MAIN';
  constructor(code: BaseError['code'], detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'BaseError';
    this.code = code;
  }
}

/** The change list and the base's directory names, read from git. */
export function readMigrationChanges(cwd: string, base: string, head: string): { changes: NameStatus[]; baseDirs: string[] } {
  for (const ref of [base, head]) {
    try {
      git(cwd, ['cat-file', '-e', `${ref}^{commit}`]);
    } catch {
      throw new BaseError('MIGRATION_BASE_MISSING', `${ref} is not a commit in this checkout`);
    }
  }
  let baseDirs: string[];
  try {
    baseDirs = git(cwd, ['ls-tree', '--name-only', '-z', `${base}:${MIGRATIONS_PATH}`]).split('\0').filter(Boolean);
  } catch {
    baseDirs = [];
  }
  if (baseDirs.length === 0) throw new BaseError('MIGRATION_BASE_HAS_NO_MIGRATIONS', `${base} has no ${MIGRATIONS_PATH}`);
  const raw = git(cwd, ['diff', '--name-status', '--no-renames', '-z', base, head, '--', MIGRATIONS_PATH]).split('\0').filter(Boolean);
  const changes: NameStatus[] = [];
  for (let i = 0; i + 1 < raw.length; i += 2) changes.push({ status: raw[i] as string, path: raw[i + 1] as string });
  return { changes, baseDirs: baseDirs.filter((d) => d !== 'migration_lock.toml') };
}
