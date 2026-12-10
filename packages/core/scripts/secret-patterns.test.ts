// T32 (Step 0f, spec 2.8.1): the generated secret-rule tables are .secret-patterns as Step
// 0a2's readers read it, in both languages, and `--check` fails on a hand edit.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SECRET_RULES } from '../src/generated/secret-patterns.ts';
import { PATTERNS_FILE, PY_TABLE, REPO_ROOT, TS_TABLE, check, readRules } from './secret-patterns.ts';

jest.setTimeout(60_000);

const patternsText = readFileSync(PATTERNS_FILE, 'utf8');
const venvPython = path.join(REPO_ROOT, '.venv/bin/python');
const hasVenv = spawnSync(venvPython, ['--version']).status === 0;
const pythonTest = hasVenv || process.env['CI'] !== undefined ? test : test.skip;

test('the TypeScript table is .secret-patterns as loadSecretPatterns reads it, in file order', () => {
  expect(SECRET_RULES.map(({ id, source, flags }) => ({ id, source, flags }))).toEqual(readRules(patternsText));
});

test('every rule compiles in JavaScript from the table, with no u flag', () => {
  for (const r of SECRET_RULES) {
    expect(r.flags).toMatch(/^[ims]*$/);
    expect(() => new RegExp(r.source, r.flags)).not.toThrow();
  }
});

test('the rule Step 0f adds is in the table', () => {
  expect(SECRET_RULES.map((r) => r.id)).toContain('alpaca-account-number');
});

// The generated Python table and tests/py/secret_patterns.py (0a2's Python reader) read
// the same rows. -I keeps the working directory off sys.path; the two roots are added.
const PY_COMPARE = String.raw`
import json, sys
sys.path[:0] = [sys.argv[1], sys.argv[2]]
from granivan_core.generated.secret_patterns import SECRET_RULES
from secret_patterns import PATTERNS_FILE, load_secret_patterns
generated = [[r.id, r.source, r.flags] for r in SECRET_RULES]
read = [[p.id, p.source, p.flags] for p in load_secret_patterns(PATTERNS_FILE.read_text(encoding="utf-8"))]
json.dump({"generated": generated, "read": read}, sys.stdout)
`;

pythonTest('the Python table equals what tests/py/secret_patterns.py reads from the file, and the TypeScript table', () => {
  const out = execFileSync(venvPython, ['-I', '-c', PY_COMPARE, path.join(REPO_ROOT, 'py/core/src'), path.join(REPO_ROOT, 'tests/py')], { encoding: 'utf8' });
  const { generated, read } = JSON.parse(out) as { generated: string[][]; read: string[][] };
  expect(generated).toEqual(read);
  expect(generated).toEqual(SECRET_RULES.map((r) => [r.id, r.source, r.flags]));
});

describe('--check', () => {
  let tmp: string;
  beforeEach(() => {
    tmp = mkdtempSync(path.join(tmpdir(), 'granivan-secret-rules-test-'));
  });
  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  const copies = (): { ts: string; py: string } => {
    const ts = path.join(tmp, 'secret-patterns.ts');
    const py = path.join(tmp, 'secret_patterns.py');
    copyFileSync(TS_TABLE, ts);
    copyFileSync(PY_TABLE, py);
    return { ts, py };
  };

  const runCheck = (ts: string, py: string): { status: number | null; stderr: string } => {
    const run = spawnSync(process.execPath, ['packages/core/scripts/secret-patterns-generate.ts', '--check', '--ts-file', ts, '--py-file', py], { cwd: REPO_ROOT, encoding: 'utf8' });
    return { status: run.status, stderr: run.stderr };
  };

  pythonTest('the committed tables pass', () => {
    expect(check(patternsText)).toEqual([]);
    const { ts, py } = copies();
    expect(runCheck(ts, py)).toEqual({ status: 0, stderr: '' });
  });

  pythonTest('a temporary copy with one generated rule changed fails, in either language', () => {
    const { ts, py } = copies();
    writeFileSync(ts, readFileSync(ts, 'utf8').replace('"bearer-token", source: "', '"bearer-token", source: "(?:x)?'));
    const tsResult = runCheck(ts, py);
    expect(tsResult.status).toBe(1);
    expect(tsResult.stderr).toContain(`changed: ${path.relative(REPO_ROOT, ts)}`);

    copyFileSync(TS_TABLE, ts);
    writeFileSync(py, readFileSync(py, 'utf8').replace('id="bearer-token"', 'id="bearer-tokens"'));
    const pyResult = runCheck(ts, py);
    expect(pyResult.status).toBe(1);
    expect(pyResult.stderr).toContain(`changed: ${path.relative(REPO_ROOT, py)}`);
  });

  pythonTest('a missing table fails', () => {
    const { py } = copies();
    expect(runCheck(path.join(tmp, 'absent.ts'), py).stderr).toContain('missing:');
  });
});
