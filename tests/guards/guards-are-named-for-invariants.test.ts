// G35: every guard test, guard helper and lint rule is named for the invariant it
// protects, never for the step, pull request, issue or phase that added it.
import { execFileSync } from 'node:child_process';
import { STEP_TOKEN, guardNameProblems, holdsRules, stepIdIn } from './lib/guard-names.ts';
import { REPO_ROOT, readRepoFile, repoFiles } from '../helpers/repo-files.ts';

const population = repoFiles().filter(holdsRules);

describe('a name built on a step, pull request, issue or phase id fails', () => {
  test.each([
    ['tests/guards/0a2-secret-scan.test.ts', 'a step', '0a2'],
    ['tests/guards/secret-scan-0a2.test.ts', 'a step', '0a2'],
    ['tests/guards/step-0a2-helpers.test.ts', 'a step', 'step-0a2'],
    ['tests/guards/step0b2-vectors.test.ts', 'a step', 'step0b2'],
    ['tests/guards/step-12-pins.test.ts', 'a step', 'step-12'],
    ['tests/guards/0H-review-attacks.test.ts', 'a step', '0h-review'],
    ['tests/guards/1h-evidence-runs.test.ts', 'a step', '1h-evidence'],
    ['tests/guards/0-pre-facts.test.ts', 'a step', '0-pre'],
    ['tests/guards/5R-baseline.test.ts', 'a step', '5r'],
    ['tests/guards/pr-12-required-checks.test.ts', 'a pull request', 'pr-12'],
    ['tests/guards/required-checks-pr12.test.ts', 'a pull request', 'pr12'],
    ['tests/guards/issue-40-fix.test.ts', 'an issue', 'issue-40'],
    ['tests/guards/phase-0-gates.test.ts', 'a phase', 'phase-0'],
    ['tests/guards/lib/0c-database.ts', 'a step', '0c'],
    ['tests/guards/0d/ledger.test.ts', 'a step', '0d'],
    ['tests/py/test_0b2_vectors.py', 'a step', '0b2'],
    ['eslint-rules/rules/5a-no-market-orders.js', 'a step', '5a'],
  ])('%s', (rel, kind, id) => {
    const problems = guardNameProblems(rel);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(`is named for ${kind} ("${id}")`);
  });

  test('every step id in the step index is refused as a name', () => {
    const index = readRepoFile('docs/roadmap/05-step-index.md');
    const ids = [...index.matchAll(/^\| \[\d+\]\([^)]*\) \| ([^ |]+) \|/gm)].map((m) => m[1] as string);
    expect(ids.length).toBeGreaterThan(200);
    expect(ids).toEqual(expect.arrayContaining(['0a2', '0H-review', '0-pre', '1R', '5a0', '8f3']));
    const missed = ids.filter((id) => guardNameProblems(`tests/guards/${id.toLowerCase()}-rule.test.ts`).length !== 1);
    expect(missed).toEqual([]);
  });
});

describe('a name built on an invariant passes', () => {
  test.each([
    ['tests/guards/secret-pattern-vectors.test.ts'],
    ['tests/guards/step-index-matches-phase-files.test.ts'],
    ['tests/guards/wall-time-p90-under-fifteen-minutes.test.ts'],
    ['tests/guards/ed25519-keys-never-committed.test.ts'],
    ['tests/guards/sha256-content-ids.test.ts'],
    ['tests/guards/pr-body-carries-rollback.test.ts'],
    ['tests/guards/e2e-runs-on-a-24h-window.test.ts'],
    ['tests/py/test_repo_files.py'],
    ['eslint-rules/rules/no-retrying-http.config.test.ts'],
  ])('%s', (rel) => {
    expect(guardNameProblems(rel)).toEqual([]);
  });

  test('a file outside the rule directories is not checked', () => {
    expect(guardNameProblems('docs/plans/phase-0-plan.md')).toEqual([]);
    expect(stepIdIn('phase-0-plan')).toEqual({ kind: 'a phase', id: 'phase-0' });
  });
});

test('the step-id shape matches scripts/roadmap/lib.mjs', () => {
  const printed = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', "import { STEP_TOKEN } from './scripts/roadmap/lib.mjs'; process.stdout.write(STEP_TOKEN);"],
    { cwd: REPO_ROOT, encoding: 'utf8' },
  );
  expect(printed).toBe(STEP_TOKEN);
});

test('every guard, guard helper and lint rule in the repository is named for its invariant', () => {
  expect(population.filter((f) => f.startsWith('tests/guards/') && f.endsWith('.test.ts')).length).toBeGreaterThan(10);
  expect(population.some((f) => f.startsWith('eslint-rules/rules/'))).toBe(true);
  expect(population.flatMap(guardNameProblems)).toEqual([]);
});
