// The migration files: prisma/migrations/<YYYYMMDDHHMMSS>_<name>/migration.sql, forward
// only (a fix is a new file), each hashed over its bytes.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DbError } from '../errors.ts';

export interface MigrationFile {
  readonly name: string;
  readonly sha256: string;
  readonly sql: string;
}

export const MIGRATION_NAME_RE = /^\d{14}_[a-z0-9_]+$/;

/** Every migration directory under `dir`, sorted by name. Files directly in `dir` are ignored. */
export function listMigrations(dir: string): MigrationFile[] {
  const names = readdirSync(dir)
    .filter((n) => statSync(join(dir, n)).isDirectory())
    .sort();
  return names.map((name) => {
    if (!MIGRATION_NAME_RE.test(name)) {
      throw new DbError('MIGRATION_NAME_INVALID', `${name} does not match <YYYYMMDDHHMMSS>_<name>`);
    }
    const bytes = readFileSync(join(dir, name, 'migration.sql'));
    return { name, sha256: createHash('sha256').update(bytes).digest('hex'), sql: bytes.toString('utf8') };
  });
}
