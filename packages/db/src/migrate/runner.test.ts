// The runner's refusals before anything is applied (OD-94), the file list and the schema
// version. The database paths are in tests/tamper/migration-runner.test.ts.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listMigrations, type MigrationFile } from './files.ts';
import { planMigrations } from './runner.ts';
import { schemaVersionOf } from './schema-version.ts';
import { appendOnlySql } from './append-only.ts';

const f = (name: string, sha256 = 'a'.repeat(64)): MigrationFile => ({ name, sha256, sql: '' });

test('pending files are the unapplied ones, in order', () => {
  const files = [f('20260101000000_a'), f('20260101000001_b'), f('20260101000002_c')];
  expect(planMigrations([{ name: '20260101000000_a', sha256: 'a'.repeat(64) }], files).pending.map((x) => x.name)).toEqual([
    '20260101000001_b',
    '20260101000002_c',
  ]);
});

test('an applied file that is gone, edited, or an older file not yet applied is refused', () => {
  const applied = [{ name: '20260101000001_b', sha256: 'a'.repeat(64) }];
  expect(() => planMigrations(applied, [])).toThrow(/^MIGRATION_MISSING/);
  expect(() => planMigrations(applied, [f('20260101000001_b', 'b'.repeat(64))])).toThrow(/^MIGRATION_EDITED/);
  expect(() => planMigrations(applied, [f('20260101000000_a'), f('20260101000001_b')])).toThrow(/^MIGRATION_OUT_OF_ORDER/);
});

test('listMigrations sorts, hashes the bytes and refuses a bad name', () => {
  const dir = mkdtempSync(join(tmpdir(), 'granivan-mig-'));
  for (const [name, sql] of [['20260101000001_b', 'SELECT 2;'], ['20260101000000_a', 'SELECT 1;']]) {
    mkdirSync(join(dir, name as string));
    writeFileSync(join(dir, name as string, 'migration.sql'), sql as string);
  }
  writeFileSync(join(dir, 'migration_lock.toml'), '');
  const list = listMigrations(dir);
  expect(list.map((m) => m.name)).toEqual(['20260101000000_a', '20260101000001_b']);
  expect(list[0]?.sha256).toMatch(/^[0-9a-f]{64}$/);
  mkdirSync(join(dir, 'Bad-Name'));
  expect(() => listMigrations(dir)).toThrow(/^MIGRATION_NAME_INVALID/);
});

test('the schema version changes with a name, a hash or the order; equal input, equal output', () => {
  const a = { name: '20260101000000_a', sha256: 'a'.repeat(64) };
  const b = { name: '20260101000001_b', sha256: 'b'.repeat(64) };
  const v = schemaVersionOf([a, b]);
  expect(v).toMatch(/^[0-9a-f]{64}$/);
  expect(schemaVersionOf([a, b])).toBe(v);
  expect(schemaVersionOf([b, a])).not.toBe(v);
  expect(schemaVersionOf([a, { ...b, sha256: 'c'.repeat(64) }])).not.toBe(v);
  expect(schemaVersionOf([a, { ...b, name: '20260101000001_c' }])).not.toBe(v);
});

test('appendOnlySql writes the helper call for a table name and nothing else', () => {
  expect(appendOnlySql('owner_command')).toBe("SELECT granivan_make_append_only('owner_command');");
  expect(() => appendOnlySql('a b')).toThrow();
});
