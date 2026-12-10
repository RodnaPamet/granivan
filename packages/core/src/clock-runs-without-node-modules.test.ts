// ci-wall-time.yml runs `node scripts/ci/ci-wall-time.ts` with no npm install, and that
// script reads the time through packages/core/src/clock.ts (G3). So clock.ts, instant.ts
// and everything the script reaches by relative import must load with no node_modules.
// This copies exactly that import graph into an empty directory and runs it there with
// plain node: a test of a pure function could not show what the shipped module imports.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { REPO_ROOT } from '../../../tests/helpers/repo-files.ts';

const ENTRY = 'scripts/ci/ci-wall-time.ts';

/** Every import specifier of a file, read with the TypeScript compiler, not a regex. */
function importsOf(file: string): string[] {
  return ts.preProcessFile(readFileSync(join(REPO_ROOT, file), 'utf8'), true, true).importedFiles.map((f) => f.fileName);
}

/** The entry and every file it reaches by relative import, as repository paths. */
function relativeGraph(entry: string): string[] {
  const seen = new Set<string>();
  const visit = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const spec of importsOf(file)) {
      if (spec.startsWith('.')) visit(relative(REPO_ROOT, resolve(REPO_ROOT, dirname(file), spec)));
    }
  };
  visit(entry);
  return [...seen].sort();
}

test('clock.ts and instant.ts import nothing but each other by relative path', () => {
  expect(importsOf('packages/core/src/clock.ts')).toEqual(['./instant.ts']);
  expect(importsOf('packages/core/src/instant.ts')).toEqual([]);
});

test('the graph ci-wall-time.ts reaches includes the clock', () => {
  expect(relativeGraph(ENTRY)).toEqual(expect.arrayContaining(['packages/core/src/clock.ts', 'packages/core/src/instant.ts', ENTRY]));
});

test('ci-wall-time.ts and its relative imports run under plain node in a directory with no node_modules', () => {
  const dir = mkdtempSync(join(tmpdir(), 'granivan-clock-'));
  try {
    for (const file of relativeGraph(ENTRY)) {
      mkdirSync(join(dir, dirname(file)), { recursive: true });
      copyFileSync(join(REPO_ROOT, file), join(dir, file));
    }
    // Without --repo the script prints its usage and exits 2, after every import has loaded.
    const run = spawnSync(process.execPath, [join(dir, ENTRY)], { cwd: dir, encoding: 'utf8' });
    expect(run.stderr).toContain('usage: ci-wall-time.ts');
    expect(run.stderr).not.toMatch(/ERR_MODULE_NOT_FOUND|Cannot find/);
    expect(run.status).toBe(2);
    // A planted npm import in the copied clock fails the same run: the check can turn red.
    const clock = join(dir, 'packages/core/src/clock.ts');
    execFileSync(process.execPath, ['-e', `require('node:fs').appendFileSync(${JSON.stringify(clock)}, "\\nimport 'decimal.js';\\n")`]);
    const planted = spawnSync(process.execPath, [join(dir, ENTRY)], { cwd: dir, encoding: 'utf8' });
    expect(planted.stderr).toMatch(/ERR_MODULE_NOT_FOUND|Cannot find package/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
