// The session table's hand-written test fixture is loaded by tests only (Step 1c item 1a; G3).
// The real session table is py/quant's generated one (Step 1g0); no production path may read
// the fixture as if it were the calendar. The population is every source,
// configuration and data file git lists outside docs/: a file that names the fixture (its
// directory or its file name) must be a test file (under tests/, a *.test.ts, or a
// py/<package>/tests/ file) or a shared test vector under evals/. Production code reaches a
// session table only through the worker's session-table source, which answers the committed
// table on paper and live, the dev day's under the dev profile, and refuses the start otherwise.
import path from 'node:path';
import { readRepoFile, repoFiles, REPO_ROOT } from '../helpers/repo-files.ts';
import { codeOf } from '@granivan/core';
import { sessionTableFor } from '../../apps/worker/src/observer/session-table-source.ts';

export const FIXTURE = 'tests/fixtures/sessions/session-table.test-only.json';
const NAMES_THE_FIXTURE = /fixtures\/sessions|session-table\.test-only/;
const SCANNED = /(\.(ts|tsx|mts|cts|js|mjs|cjs|py|ya?ml|json|toml|sh)|Dockerfile|Makefile)$/;

export function isTestFile(file: string): boolean {
  return file.startsWith('tests/') || file.endsWith('.test.ts') || /^py\/[^/]+\/tests\//.test(file) || file.startsWith('evals/');
}

export function fixtureProblems(files: ReadonlyMap<string, string>): string[] {
  const out: string[] = [];
  for (const [file, text] of files) if (NAMES_THE_FIXTURE.test(text) && !isTestFile(file)) out.push(`${file}: names the test-only session fixture outside a test`);
  return out;
}

function population(): Map<string, string> {
  const files = repoFiles().filter((f) => !f.startsWith('docs/') && SCANNED.test(f));
  return new Map(files.map((f) => [f, readRepoFile(f)]));
}

test('the repository: only tests name the session fixture, and tests do load it', () => {
  const files = population();
  expect(files.has(FIXTURE)).toBe(true);
  expect(readRepoFile(FIXTURE)).toContain('test only');
  const users = [...files].filter(([, t]) => NAMES_THE_FIXTURE.test(t)).map(([f]) => f);
  expect(users.length).toBeGreaterThanOrEqual(3);
  expect(fixtureProblems(files)).toEqual([]);
});

const refusalOf = (f: () => unknown): string | null => {
  try {
    f();
    return null;
  } catch (err) {
    return codeOf(err);
  }
};

test("production's session table is the committed one, or the dev day's under the dev profile, never the fixture", () => {
  expect(refusalOf(() => sessionTableFor({ sessionTableFile: null, devSessionTableDayFile: null }))).toBe('CONFIG_REFUSED');
  const dev = sessionTableFor({ sessionTableFile: null, devSessionTableDayFile: path.join(REPO_ROOT, 'deploy/dev/days/2026-12-14.json') });
  expect(dev.coveredFrom.toString()).toBe('2026-12-14');
  const committed = sessionTableFor({ sessionTableFile: path.join(REPO_ROOT, 'py/quant/calendar/session-table.json'), devSessionTableDayFile: null });
  expect(committed.coveredFrom.toString()).toBe('2026-01-01');
  // The fixture's table starts on 2026-11-23: a reader that loaded it would show it.
  for (const t of [dev, committed]) expect(t.coveredFrom.toString()).not.toBe('2026-11-23');
  // A file the reader refuses stops the start.
  expect(refusalOf(() => sessionTableFor({ sessionTableFile: path.join(REPO_ROOT, 'package.json'), devSessionTableDayFile: null }))).toBe('CONFIG_REFUSED');
});

describe('planted failures', () => {
  test('an application file that loads the fixture is reported', () => {
    const planted = new Map([
      ['apps/worker/src/observer/calendar.ts', `readFileSync('${FIXTURE}')`],
      ['py/quant/src/granivan_quant/calendar.py', 'Path("tests") / "fixtures/sessions" / "x.json"'],
      ['py/quant/tests/test_calendar.py', `open("${FIXTURE}")`],
      ['apps/worker/src/observer/calendar.test.ts', `readFileSync('${FIXTURE}')`],
    ]);
    expect(fixtureProblems(planted)).toEqual([
      'apps/worker/src/observer/calendar.ts: names the test-only session fixture outside a test',
      'py/quant/src/granivan_quant/calendar.py: names the test-only session fixture outside a test',
    ]);
  });
});
