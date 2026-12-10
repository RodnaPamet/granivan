// What a database's migration history says against the files (Step 0c2; OD-94). Ported
// from inflect-compliance scripts/check-failed-migration.mjs and
// scripts/check-applied-migration-drift.mjs, which read _prisma_migrations: granivan's
// runner writes no row for a failed file, so a "failed migration" here is a row nobody
// can explain (its file is gone, its bytes changed, or someone other than the migrator
// wrote it) or a file with no row after a run that reported success.
import type { MigrationFile } from '../../../packages/db/src/migrate/files.ts';
import { migratorRole, type Binding } from '../../../packages/db/src/roles.ts';

export interface HistoryRow {
  readonly name: string;
  readonly sha256: string;
  readonly appliedBy: string;
}

export type HistoryCode =
  | 'MIGRATION_HISTORY_EMPTY'
  | 'MIGRATION_APPLIED_MISSING'
  | 'MIGRATION_APPLIED_EDITED'
  | 'MIGRATION_PENDING'
  | 'MIGRATION_APPLIED_BY_UNEXPECTED'
  | 'MIGRATION_HISTORY_UNORDERED';

export interface HistoryFinding {
  readonly code: HistoryCode;
  readonly detail: string;
}

const byteOrder = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function classifyHistory(rows: readonly HistoryRow[], files: readonly MigrationFile[], binding: Binding): HistoryFinding[] {
  if (rows.length === 0) return [{ code: 'MIGRATION_HISTORY_EMPTY', detail: 'granivan_migration has no row' }];
  const out: HistoryFinding[] = [];
  const fileByName = new Map(files.map((f) => [f.name, f]));
  const rowNames = new Set(rows.map((r) => r.name));
  for (const r of rows) {
    const f = fileByName.get(r.name);
    if (f === undefined) out.push({ code: 'MIGRATION_APPLIED_MISSING', detail: r.name });
    else if (f.sha256 !== r.sha256) out.push({ code: 'MIGRATION_APPLIED_EDITED', detail: r.name });
    if (r.appliedBy !== migratorRole(binding)) out.push({ code: 'MIGRATION_APPLIED_BY_UNEXPECTED', detail: `${r.name} ${r.appliedBy}` });
  }
  for (const f of files) if (!rowNames.has(f.name)) out.push({ code: 'MIGRATION_PENDING', detail: f.name });
  const applied = rows.map((r) => r.name).sort(byteOrder);
  const onDisk = files.map((f) => f.name).sort(byteOrder);
  if (!applied.every((n, i) => onDisk[i] === n)) {
    out.push({ code: 'MIGRATION_HISTORY_UNORDERED', detail: 'the applied names are not a prefix of the files in byte order' });
  }
  return out;
}
