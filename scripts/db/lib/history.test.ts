// The history of a database against the files (OD-94): what each finding means.
import { classifyHistory, type HistoryRow } from './history.ts';
import type { MigrationFile } from '../../../packages/db/src/migrate/files.ts';
import { migratorRole } from '../../../packages/db/src/roles.ts';

const file = (name: string, sha = 'a'.repeat(64)): MigrationFile => ({ name, sha256: sha, sql: '' });
const row = (name: string, sha = 'a'.repeat(64), appliedBy = migratorRole('paper')): HistoryRow => ({ name, sha256: sha, appliedBy });
const FILES = [file('20260101000000_a'), file('20260101000001_b')];
const codes = (rows: HistoryRow[], files = FILES) => classifyHistory(rows, files, 'paper').map((f) => `${f.code} ${f.detail}`);

test('a complete history written by the migrator is clean', () => {
  expect(codes([row('20260101000000_a'), row('20260101000001_b')])).toEqual([]);
});

test('an empty history is never a pass', () => {
  expect(codes([])).toEqual(['MIGRATION_HISTORY_EMPTY granivan_migration has no row']);
});

test('a row whose file is gone (a "failed" row written by hand) is found', () => {
  expect(codes([row('20260101000000_a'), row('20260101000001_b'), row('29991231235959_planted_failure')])).toEqual([
    'MIGRATION_APPLIED_MISSING 29991231235959_planted_failure',
    'MIGRATION_HISTORY_UNORDERED the applied names are not a prefix of the files in byte order',
  ]);
});

test('an edited file, a pending file, and a row not written by the migrator are found', () => {
  expect(codes([row('20260101000000_a', 'b'.repeat(64))])).toEqual(['MIGRATION_APPLIED_EDITED 20260101000000_a', 'MIGRATION_PENDING 20260101000001_b']);
  expect(codes([row('20260101000000_a'), row('20260101000001_b', 'a'.repeat(64), 'postgres')])).toEqual([
    'MIGRATION_APPLIED_BY_UNEXPECTED 20260101000001_b postgres',
  ]);
  expect(classifyHistory([row('20260101000000_a', 'a'.repeat(64), migratorRole('paper'))], [file('20260101000000_a')], 'live').map((f) => f.code)).toEqual([
    'MIGRATION_APPLIED_BY_UNEXPECTED',
  ]);
});
