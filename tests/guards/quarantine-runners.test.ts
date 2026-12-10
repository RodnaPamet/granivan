// G51: Jest and pytest skip the tests named in the quarantine file, and only those.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { REPO_ROOT } from '../helpers/repo-files.ts';

jest.setTimeout(60_000);

function quarantineFile(name: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'granivan-quarantine-'));
  const file = join(dir, 'quarantine.json');
  writeFileSync(file, JSON.stringify({ entries: [{ name, issue: 'https://github.com/RodnaPamet/granivan/issues/1', entered: '2027-01-01', expires: '2027-01-02' }] }));
  return file;
}

test('Jest skips the listed test and runs the other', () => {
  const file = quarantineFile('tests/fixtures/quarantine/sample.fixture.ts::listed in the quarantine file');
  const out = execFileSync(
    process.execPath,
    [resolve(REPO_ROOT, 'node_modules/jest/bin/jest.js'), '--ci', '--json', '--testMatch', '**/tests/fixtures/quarantine/*.fixture.ts'],
    { cwd: REPO_ROOT, env: { ...process.env, GRANIVAN_QUARANTINE_FILE: file, GRANIVAN_DB_HARNESS: 'off' }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
  );
  const report = JSON.parse(out) as { numPassedTests: number; numPendingTests: number; numFailedTests: number };
  expect([report.numPassedTests, report.numPendingTests, report.numFailedTests]).toEqual([1, 1, 0]);
});

const venvPython = resolve(REPO_ROOT, '.venv/bin/python');
const hasVenv = spawnSync(venvPython, ['--version']).status === 0;

// In CI the venv is always set up, so a missing one fails rather than skips.
(hasVenv || process.env['CI'] !== undefined ? test : test.skip)('pytest skips the listed test and runs the other', () => {
  const file = quarantineFile('tests/fixtures/quarantine/sample_fixture.py::test_listed_in_the_quarantine_file');
  const run = spawnSync(venvPython, ['-m', 'pytest', '-q', '-rs', 'tests/fixtures/quarantine/sample_fixture.py'], {
    cwd: REPO_ROOT,
    env: { ...process.env, GRANIVAN_QUARANTINE_FILE: file },
    encoding: 'utf8',
  });
  expect(run.stdout).toMatch(/1 passed, 1 skipped/);
  expect(run.status).toBe(0);
});
