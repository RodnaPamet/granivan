/**
 * The secret-rule tables (Step 0f, spec 2.8.1): .secret-patterns, read by the one parser
 * Step 0a2 wrote (loadSecretPatterns in scripts/ci/lib/secret-scan.ts), written as
 *
 * - packages/core/src/generated/secret-patterns.ts: SECRET_RULES, { id, source, flags };
 * - py/core/src/granivan_core/generated/secret_patterns.py: the same list.
 *
 * The log redaction and the egress scanner (packages/core/src/egress-scan.ts,
 * granivan_core/egress_scan.py) read these tables: no process reads the file at run
 * time, and the images do not ship it. The parser stays in scripts/ci, where the
 * pre-commit hook and the CI guard use it; packages/core/src never imports scripts/ci,
 * only this generator does, so no third reading of the format exists.
 *
 * The files are committed. `--check` regenerates into a temporary directory and
 * compares, so a hand edit, a rule changed without regeneration, or a stale table fails
 * the schema-drift job.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadSecretPatterns } from '../../../scripts/ci/lib/secret-scan.ts';

// The repository root, from git: no import.meta, so Jest's CommonJS transform can load this module.
export const REPO_ROOT = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
export const PATTERNS_FILE = path.join(REPO_ROOT, '.secret-patterns');
export const TS_TABLE = path.join(REPO_ROOT, 'packages/core/src/generated/secret-patterns.ts');
export const PY_TABLE = path.join(REPO_ROOT, 'py/core/src/granivan_core/generated/secret_patterns.py');

const HEADER = 'Generated from .secret-patterns by `npm run secret-patterns:generate`. Do not edit.';

export interface RuleRow {
  readonly id: string;
  readonly source: string;
  readonly flags: string;
}

/** The rows of the pattern file, in file order, as loadSecretPatterns reads them. */
export function readRules(patternsText: string): RuleRow[] {
  return loadSecretPatterns(patternsText).map(({ id, source, flags }) => ({ id, source, flags }));
}

/** A JavaScript and Python string literal: JSON's escapes are valid in both for printable ASCII. */
const literal = (s: string): string => JSON.stringify(s);

export function renderTs(rules: readonly RuleRow[]): string {
  const rows = rules.map((r) => `  { id: ${literal(r.id)}, source: ${literal(r.source)}, flags: ${literal(r.flags)} },`);
  return [
    `// ${HEADER}`,
    '//',
    '// Each rule is matched per line: JavaScript compiles `source` with `flags` only (never',
    '// the u flag), Python with re.ASCII added (.secret-patterns says why).',
    '',
    'export interface SecretRule {',
    '  readonly id: string;',
    '  readonly source: string;',
    '  readonly flags: string;',
    '}',
    '',
    'export const SECRET_RULES = [',
    ...rows,
    '] as const satisfies readonly SecretRule[];',
    '',
    "export type SecretRuleId = (typeof SECRET_RULES)[number]['id'];",
    '',
  ].join('\n');
}

export function renderPy(rules: readonly RuleRow[]): string {
  const rows = rules.flatMap((r) => ['    SecretRule(', `        id=${literal(r.id)},`, `        source=${literal(r.source)},`, `        flags=${literal(r.flags)},`, '    ),']);
  return [
    `# ${HEADER}`,
    '# ruff: noqa: E501',
    '"""The rules of .secret-patterns, by id.',
    '',
    'Each rule is matched per line: Python compiles ``source`` with re.ASCII and ``flags``,',
    'JavaScript with ``flags`` only (.secret-patterns says why).',
    '"""',
    '',
    'from __future__ import annotations',
    '',
    'from dataclasses import dataclass',
    'from typing import Final',
    '',
    '',
    '@dataclass(frozen=True)',
    'class SecretRule:',
    '    id: str',
    '    source: str',
    '    flags: str',
    '',
    '',
    'SECRET_RULES: Final[tuple[SecretRule, ...]] = (',
    ...rows,
    ')',
    '',
  ].join('\n');
}

/** Write both tables from the pattern file's text. The Python table is formatted by the repository's ruff. */
export function generate(patternsText: string, tsFile: string, pyFile: string): void {
  const rules = readRules(patternsText);
  writeFileSync(tsFile, renderTs(rules));
  writeFileSync(pyFile, renderPy(rules));
  const config = path.join(REPO_ROOT, 'pyproject.toml');
  execFileSync('uv', ['run', '--frozen', '--no-sync', 'ruff', 'format', '--config', config, '--quiet', pyFile], {
    cwd: REPO_ROOT,
    stdio: ['ignore', 'ignore', 'pipe'],
  });
}

export interface Difference {
  readonly file: string;
  readonly kind: 'changed' | 'missing';
}

const readOrNull = (file: string): Buffer | null => {
  try {
    return readFileSync(file);
  } catch {
    return null;
  }
};

/** Regenerate into a temporary directory and compare with the committed tables. */
export function check(patternsText: string, tsFile: string = TS_TABLE, pyFile: string = PY_TABLE): Difference[] {
  const tmp = mkdtempSync(path.join(tmpdir(), 'granivan-secret-rules-'));
  try {
    const freshTs = path.join(tmp, 'secret-patterns.ts');
    const freshPy = path.join(tmp, 'secret_patterns.py');
    generate(patternsText, freshTs, freshPy);
    const out: Difference[] = [];
    for (const [fresh, committed] of [
      [freshTs, tsFile],
      [freshPy, pyFile],
    ] as const) {
      const label = path.relative(REPO_ROOT, committed);
      const actual = readOrNull(committed);
      if (actual === null) out.push({ file: label, kind: 'missing' });
      else if (!readFileSync(fresh).equals(actual)) out.push({ file: label, kind: 'changed' });
    }
    return out;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
