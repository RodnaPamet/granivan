// The record-type table names schemas by key (Step 0d2, spec 2.1.4): an unknown name does not
// compile, because SCHEMAS has literal keys; and the pipeline refuses an entry whose schema
// is missing, so the Python table cannot name a model that was never generated.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ledgerRecordTypesModule } from '../scripts/schema-pipeline.ts';
import type { LedgerRecordTypeEntry } from './ledger-record-types.ts';
import { LEDGER_RECORD_TYPE_TABLE } from './ledger-record-types.ts';

test('an entry naming no schema does not compile', () => {
  // @ts-expect-error 'no-such-schema' is not a key of SCHEMAS
  const bad: LedgerRecordTypeEntry = { type: 'x', schemaVersion: 1, schema: 'no-such-schema' };
  expect(bad.schema).toBe('no-such-schema');
});

test('the pipeline refuses a table entry whose schema SCHEMAS lacks', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'granivan-ledger-types-'));
  try {
    expect(() => ledgerRecordTypesModule([{ type: 'x', schemaVersion: 1, schema: 'no-such-schema' as never }], dir)).toThrow(/names no schema/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the table registers each (type, version) once', () => {
  const keys = LEDGER_RECORD_TYPE_TABLE.map((e) => `${e.type}@${String(e.schemaVersion)}`);
  expect(new Set(keys).size).toBe(keys.length);
});
