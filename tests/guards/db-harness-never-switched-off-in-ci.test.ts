// Step 0c, item 8: CI always runs the database harness. GRANIVAN_DB_HARNESS=off exists for
// a child Jest that needs no database and a developer's unit-only run; no workflow,
// action or package script sets it, and among test files only the quarantine runner's
// child Jest switches it off.
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { harnessSwitchProblems } from './lib/prisma-tooling.ts';

test('no workflow, action or package script names it', () => {
  const files = repoFiles().filter((f) => /^\.github\/.*\.ya?ml$|(^|\/)package\.json$/.test(f));
  expect(files.flatMap((f) => harnessSwitchProblems(f, readRepoFile(f)))).toEqual([]);
});

test('only tests/guards/quarantine-runners.test.ts switches it off in a test file', () => {
  const off = repoFiles().filter((f) => f.endsWith('.test.ts') && /GRANIVAN_DB_HARNESS:\s*'off'/.test(readRepoFile(f)));
  expect(off).toEqual(['tests/guards/quarantine-runners.test.ts']);
});

test('a planted workflow that switches it off fails', () => {
  expect(harnessSwitchProblems('.github/workflows/ci.yml', 'env:\n  GRANIVAN_DB_HARNESS: off\n')).toHaveLength(1);
});
