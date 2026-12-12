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
import { canonicalJson } from '../src/canonical-json.ts';
import { contentId } from '../src/content-id.ts';
import { BROKER_TOOL_DEFINITION_DOMAIN, BROKER_TOOL_TABLE, BROKER_TOOLS_FORMAT, type BrokerToolEntry } from '../schemas/broker-tools.ts';
import { emitJsonSchema, emitJsonSchemaText } from '../schemas/emit.ts';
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
    '"""The ledger record types of packages/core/schemas/ledger-record-types.ts."""',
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

/** One tool's MCP definition, built from the contract (Step 1a). */
export function brokerToolDefinition(e: BrokerToolEntry): Record<string, unknown> {
  for (const k of [e.input, e.output]) if (!Object.hasOwn(SCHEMAS, k)) throw new Error(`broker tool ${e.name} names no schema ${JSON.stringify(k)}`);
  return {
    name: e.name,
    description: e.description,
    inputSchema: emitJsonSchema(SCHEMAS[e.input]),
    outputSchema: emitJsonSchema(SCHEMAS[e.output]),
    annotations: { readOnlyHint: e.kind === 'read' },
  };
}

/**
 * The pins file (Step 1a): every tool's definition and its content id, each APPROVED. The
 * same bytes go to both generated directories; Python reads them as package data and
 * recomputes each id. A changed definition is a changed pin, reviewed in the diff.
 */
export function brokerToolsFileText(table: readonly BrokerToolEntry[] = BROKER_TOOL_TABLE): string {
  const names = new Set<string>();
  const tools = table.map((e) => {
    if (names.has(e.name)) throw new Error(`broker tool ${e.name} is listed twice`);
    names.add(e.name);
    const definition = brokerToolDefinition(e);
    // canonicalJson refuses a non-integer number: a definition holds none.
    canonicalJson(definition);
    return { name: e.name, kind: e.kind, status: 'APPROVED', definition_id: contentId(BROKER_TOOL_DEFINITION_DOMAIN, definition), definition };
  });
  return `${JSON.stringify({ format: BROKER_TOOLS_FORMAT, domain: BROKER_TOOL_DEFINITION_DOMAIN, tools }, null, 2)}\n`;
}

/** The Python twin of BROKER_TOOL_TABLE: each tool's name, kind and input and output models. */
export function brokerToolsModule(table: readonly BrokerToolEntry[], jsonDir: string): string {
  const imports = new Map<string, string>();
  const rows: string[] = [];
  const title = (k: string): string => {
    const emitted = JSON.parse(readFileSync(path.join(jsonDir, `${k}.schema.json`), 'utf8')) as { title?: unknown };
    if (typeof emitted.title !== 'string' || !/^[A-Z][A-Za-z0-9]*$/.test(emitted.title)) throw new Error(`schema ${k} has no class title`);
    imports.set(emitted.title, pythonModuleName(k));
    return emitted.title;
  };
  for (const e of table) rows.push(`    (${JSON.stringify(e.name)}, ${JSON.stringify(e.kind)}, ${title(e.input)}, ${title(e.output)}),`);
  const importLines = [...imports].map(([cls, mod]) => `from granivan_core.generated.${mod} import ${cls}`);
  return [
    HEADER,
    '',
    '"""The broker tools of packages/core/schemas/broker-tools.ts; the pins are broker_tools.json."""',
    '',
    'from __future__ import annotations',
    '',
    'from pydantic import BaseModel',
    '',
    ...importLines,
    '',
    'BROKER_TOOL_TABLE: tuple[tuple[str, str, type[BaseModel], type[BaseModel]], ...] = (',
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
  const toolsText = brokerToolsFileText();
  writeFileSync(path.join(jsonDir, 'broker-tools.json'), toolsText);
  writeFileSync(path.join(pyDir, 'broker_tools.json'), toolsText);
  const toolsModule = path.join(pyDir, 'broker_tools.py');
  writeFileSync(toolsModule, brokerToolsModule(BROKER_TOOL_TABLE, jsonDir));
  pyFiles.push(toolsModule);
  const init = path.join(pyDir, '__init__.py');
  writeFileSync(init, PY_PACKAGE_INIT);
  // The repository's own ruff config, named explicitly: formatting must not depend on
  // where the files were written (the check writes into a temporary directory).
  const config = path.join(REPO_ROOT, 'pyproject.toml');
  // UP040 stays off: datamodel-codegen writes a constrained map value (a ContractId's
  // broker_ids, Step 1a) as a TypeAliasType, and the `type` statement ruff would substitute
  // is an unsafe fix. pyproject.toml ignores it for the generated directory too.
  uv(['ruff', 'check', '--config', config, '--fix', '--select', 'I,UP,F401', '--ignore', 'UP040', '--quiet', init, ...pyFiles]);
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
