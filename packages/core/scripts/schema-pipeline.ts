/**
 * The schema pipeline: Zod schemas in packages/core/schemas/ → JSON Schema (draft
 * 2020-12) in packages/core/schemas/generated/ → pydantic v2 models in
 * py/core/src/granivan_core/generated/, through datamodel-code-generator at the
 * version uv.lock pins.
 *
 * The generated files are committed. `--check` regenerates into a temporary directory
 * and compares, so a hand edit to a generated file, a schema change without
 * regeneration, or a stray file in either output directory fails CI.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { emitJsonSchemaText } from '../schemas/emit.ts';
import { SCHEMAS } from '../schemas/index.ts';
import { LEDGER_RECORD_TYPE_TABLE, type LedgerRecordTypeEntry } from '../schemas/ledger-record-types.ts';

// The repository root, from git: no import.meta, so Jest's CommonJS transform can load this module.
export const REPO_ROOT = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
export const JSON_SCHEMA_DIR = path.join(REPO_ROOT, 'packages/core/schemas/generated');
export const PYDANTIC_DIR = path.join(REPO_ROOT, 'py/core/src/granivan_core/generated');

const HEADER = '# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.';

const PY_PACKAGE_INIT = `"""Pydantic v2 models generated from the Zod schemas in packages/core/schemas.

${HEADER.slice(2)}
"""
`;

/** datamodel-codegen options: strict, frozen models that forbid extra fields; no timestamp. */
const CODEGEN_ARGS = [
  '--input-file-type',
  'jsonschema',
  '--output-model-type',
  'pydantic_v2.BaseModel',
  '--base-class',
  'granivan_core.schema_base.GeneratedModel',
  '--disable-timestamp',
  '--custom-file-header',
  HEADER,
  '--formatters',
  'builtin',
  '--use-annotated',
  '--field-constraints',
  '--target-python-version',
  '3.12',
  '--use-standard-collections',
  '--use-union-operator',
  '--enum-field-as-literal',
  'all',
  '--use-double-quotes',
  '--use-title-as-name',
  '--extra-fields',
  'forbid',
  // Step 0d2 (spec 2.12): a constrained nullable field is emitted as a RootModel, which does
  // not inherit GeneratedModel's strict config; strict types keep every node strict.
  '--strict-types',
  'str',
  'int',
  'bool',
];

export function pythonModuleName(stem: string): string {
  return stem.replaceAll('-', '_');
}

function uv(args: readonly string[]): void {
  execFileSync('uv', ['run', '--frozen', '--no-sync', ...args], { cwd: REPO_ROOT, stdio: ['ignore', 'ignore', 'pipe'] });
}

/**
 * The Python twin of LEDGER_RECORD_TYPE_TABLE (Step 0d2): each entry's model class, named by
 * the title of its emitted JSON Schema and imported from its generated module.
 */
export function ledgerRecordTypesModule(table: readonly LedgerRecordTypeEntry[], jsonDir: string): string {
  const imports = new Map<string, string>();
  const rows: string[] = [];
  for (const e of table) {
    if (!Object.hasOwn(SCHEMAS, e.schema)) throw new Error(`ledger record type ${e.type} names no schema ${JSON.stringify(e.schema)}`);
    const emitted = JSON.parse(readFileSync(path.join(jsonDir, `${e.schema}.schema.json`), 'utf8')) as { title?: unknown };
    if (typeof emitted.title !== 'string' || !/^[A-Z][A-Za-z0-9]*$/.test(emitted.title)) throw new Error(`schema ${e.schema} has no class title`);
    imports.set(emitted.title, pythonModuleName(e.schema));
    rows.push(`    (${JSON.stringify(e.type)}, ${String(e.schemaVersion)}, ${emitted.title}),`);
  }
  const importLines = [...imports].map(([cls, mod]) => `from granivan_core.generated.${mod} import ${cls}`);
  return [
    HEADER,
    '',
    '"""The ledger record types registered in TypeScript (packages/core/schemas/ledger-record-types.ts)."""',
    '',
    'from __future__ import annotations',
    '',
    ...importLines,
    'from granivan_core.schema_base import GeneratedModel',
    '',
    'LEDGER_RECORD_TYPE_TABLE: tuple[tuple[str, int, type[GeneratedModel]], ...] = (',
    ...rows,
    ')',
    '',
  ].join('\n');
}

/** Write every schema's JSON Schema into `jsonDir` and its pydantic module into `pyDir`. */
export function generate(jsonDir: string, pyDir: string): void {
  mkdirSync(jsonDir, { recursive: true });
  mkdirSync(pyDir, { recursive: true });
  const pyFiles: string[] = [];
  for (const [stem, schema] of Object.entries(SCHEMAS)) {
    const jsonFile = path.join(jsonDir, `${stem}.schema.json`);
    writeFileSync(jsonFile, emitJsonSchemaText(schema));
    const pyFile = path.join(pyDir, `${pythonModuleName(stem)}.py`);
    uv(['datamodel-codegen', '--input', jsonFile, '--output', pyFile, ...CODEGEN_ARGS]);
    pyFiles.push(pyFile);
  }
  const table = path.join(pyDir, 'ledger_record_types.py');
  writeFileSync(table, ledgerRecordTypesModule(LEDGER_RECORD_TYPE_TABLE, jsonDir));
  pyFiles.push(table);
  const init = path.join(pyDir, '__init__.py');
  writeFileSync(init, PY_PACKAGE_INIT);
  // The repository's own ruff config, named explicitly: formatting must not depend on
  // where the files were written (the check writes into a temporary directory).
  const config = path.join(REPO_ROOT, 'pyproject.toml');
  uv(['ruff', 'check', '--config', config, '--fix', '--select', 'I,UP,F401', '--quiet', init, ...pyFiles]);
  uv(['ruff', 'format', '--config', config, '--quiet', init, ...pyFiles]);
}

/** A file in the pydantic directory that another generator writes: npm run secret-patterns:generate (Step 0f). */
const OTHER_GENERATORS = new Set(['secret_patterns.py']);

function listFiles(dir: string): string[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names.filter((n) => n !== '__pycache__' && !OTHER_GENERATORS.has(n) && statSync(path.join(dir, n)).isFile()).sort();
}

export interface Difference {
  readonly file: string;
  readonly kind: 'changed' | 'missing' | 'unexpected';
}

/** Compare the files of `expectedDir` (freshly generated) with `actualDir` (committed). */
export function compareDirs(expectedDir: string, actualDir: string, label: string): Difference[] {
  const expected = listFiles(expectedDir);
  const actual = new Set(listFiles(actualDir));
  const out: Difference[] = [];
  for (const name of expected) {
    if (!actual.has(name)) {
      out.push({ file: `${label}/${name}`, kind: 'missing' });
      continue;
    }
    actual.delete(name);
    if (!readFileSync(path.join(expectedDir, name)).equals(readFileSync(path.join(actualDir, name)))) {
      out.push({ file: `${label}/${name}`, kind: 'changed' });
    }
  }
  for (const name of actual) out.push({ file: `${label}/${name}`, kind: 'unexpected' });
  return out;
}

/** Regenerate into a temporary directory and compare with the committed directories. */
export function check(jsonDir: string = JSON_SCHEMA_DIR, pyDir: string = PYDANTIC_DIR): Difference[] {
  const tmp = mkdtempSync(path.join(tmpdir(), 'granivan-schemas-'));
  try {
    const freshJson = path.join(tmp, 'json');
    const freshPy = path.join(tmp, 'py');
    generate(freshJson, freshPy);
    return [
      ...compareDirs(freshJson, jsonDir, path.relative(REPO_ROOT, JSON_SCHEMA_DIR)),
      ...compareDirs(freshPy, pyDir, path.relative(REPO_ROOT, PYDANTIC_DIR)),
    ];
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
