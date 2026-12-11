// The generated JSON Schema and pydantic files are exactly what packages/core/schemas
// produces. A hand edit, a stale file or a stray file fails `npm run schemas:check`,
// which the schema-drift CI job runs.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JSON_SCHEMA_DIR, PYDANTIC_DIR, REPO_ROOT, compareDirs } from '../../packages/core/scripts/schema-pipeline.ts';

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'granivan-drift-test-'));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

describe('compareDirs', () => {
  test('a changed, a missing and an unexpected file are each reported', () => {
    const fresh = join(tmp, 'fresh');
    const committed = join(tmp, 'committed');
    for (const dir of [fresh, committed]) cpSync(JSON_SCHEMA_DIR, dir, { recursive: true });
    writeFileSync(join(fresh, 'only-fresh.schema.json'), '{}\n');
    writeFileSync(join(committed, 'stray.schema.json'), '{}\n');
    const edited = join(committed, 'pipeline-sample.schema.json');
    writeFileSync(edited, readFileSync(edited, 'utf8').replace('"minLength": 1', '"minLength": 2'));
    expect(compareDirs(fresh, committed, 'out')).toEqual([
      { file: 'out/only-fresh.schema.json', kind: 'missing' },
      { file: 'out/pipeline-sample.schema.json', kind: 'changed' },
      { file: 'out/stray.schema.json', kind: 'unexpected' },
    ]);
  });
});

describe('npm run schemas:check against a copy of the committed files', () => {
  const runCheck = (jsonDir: string, pyDir: string): { status: number; stderr: string } => {
    try {
      execFileSync(
        process.execPath,
        ['packages/core/scripts/generate-schemas.ts', '--check', '--json-dir', jsonDir, '--py-dir', pyDir],
        { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      );
      return { status: 0, stderr: '' };
    } catch (e) {
      const err = e as { status: number; stderr: string };
      return { status: err.status, stderr: err.stderr };
    }
  };

  const copies = (): { jsonDir: string; pyDir: string } => {
    const jsonDir = join(tmp, 'json');
    const pyDir = join(tmp, 'py');
    cpSync(JSON_SCHEMA_DIR, jsonDir, { recursive: true });
    cpSync(PYDANTIC_DIR, pyDir, { recursive: true, filter: (src) => !src.includes('__pycache__') });
    return { jsonDir, pyDir };
  };

  test('an untouched copy passes', () => {
    const { jsonDir, pyDir } = copies();
    expect(runCheck(jsonDir, pyDir)).toEqual({ status: 0, stderr: '' });
  });

  test('a hand edit to a generated JSON Schema fails', () => {
    const { jsonDir, pyDir } = copies();
    const file = join(jsonDir, 'pipeline-sample.schema.json');
    writeFileSync(file, readFileSync(file, 'utf8').replace('"maxLength": 200', '"maxLength": 201'));
    const result = runCheck(jsonDir, pyDir);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('changed: packages/core/schemas/generated/pipeline-sample.schema.json');
  });

  test('a hand edit to a generated pydantic model fails', () => {
    const { jsonDir, pyDir } = copies();
    const file = join(pyDir, 'pipeline_sample.py');
    writeFileSync(file, readFileSync(file, 'utf8').replace('max_length=200', 'max_length=201'));
    const result = runCheck(jsonDir, pyDir);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('changed: py/core/src/granivan_core/generated/pipeline_sample.py');
  });

  // Step 0d2: the Python licence enum and record-type table are generated, never written by hand.
  test('a seventh licence class added by hand to licence_class.py fails', () => {
    const { jsonDir, pyDir } = copies();
    const file = join(pyDir, 'licence_class.py');
    const text = readFileSync(file, 'utf8');
    expect(text).toContain('"PUBLIC"');
    writeFileSync(file, text.replaceAll('"PUBLIC"', '"PUBLIC", "BLOOMBERG"'));
    const result = runCheck(jsonDir, pyDir);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('changed: py/core/src/granivan_core/generated/licence_class.py');
  });

  test('a record type added by hand to ledger_record_types.py fails', () => {
    const { jsonDir, pyDir } = copies();
    const file = join(pyDir, 'ledger_record_types.py');
    const text = readFileSync(file, 'utf8');
    writeFileSync(file, text.replace('("ledger-synthetic", 1, LedgerSynthetic),', '("ledger-synthetic", 1, LedgerSynthetic),\n    ("ledger-synthetic", 2, LedgerSynthetic),'));
    expect(readFileSync(file, 'utf8')).not.toBe(text);
    const result = runCheck(jsonDir, pyDir);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('changed: py/core/src/granivan_core/generated/ledger_record_types.py');
  });
});
