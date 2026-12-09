// The checks OA-30 requires on main exist by name in ci.yml, and a check that did not
// succeed (failed, cancelled or never ran) counts as failed.
import { parseWorkflow, requiredCheckProblems } from './lib/workflows.ts';
import { readRepoFile } from './lib/repo-files.ts';

export const REQUIRED_CHECKS = ['lint', 'typecheck', 'test-ts', 'test-py', 'roadmap', 'audit', 'schema-drift'] as const;
export const AGGREGATE_CHECK = 'required-checks';

const ciText = readRepoFile('.github/workflows/ci.yml');

test('ci.yml carries every required check, and the aggregate needs them all', () => {
  expect(requiredCheckProblems('ci.yml', parseWorkflow(ciText), REQUIRED_CHECKS, AGGREGATE_CHECK)).toEqual([]);
});

test('removing a required job fails', () => {
  const doc = parseWorkflow(ciText);
  delete (doc['jobs'] as Record<string, unknown>)['test-py'];
  expect(requiredCheckProblems('ci.yml', doc, REQUIRED_CHECKS, AGGREGATE_CHECK)).toContain('ci.yml: the required check "test-py" is not a job');
});

test('an aggregate that skips when a need fails, or does not need every check, fails', () => {
  const doc = parseWorkflow(ciText);
  const agg = (doc['jobs'] as Record<string, Record<string, unknown>>)[AGGREGATE_CHECK] ?? {};
  delete agg['if'];
  agg['needs'] = ['lint'];
  const problems = requiredCheckProblems('ci.yml', doc, REQUIRED_CHECKS, AGGREGATE_CHECK);
  expect(problems).toContain('ci.yml: required-checks must run if: always(), or a failed need skips it');
  expect(problems).toContain('ci.yml: required-checks does not need audit');
});

test('the header comment of ci.yml lists the same required checks', () => {
  const header = /Required checks[^:]*:\s*([^.]+)\./s.exec(ciText)?.[1] ?? '';
  const named = header.replace(/#/g, ' ').split(/[\s,]+/).filter((w) => /^[a-z][a-z-]+$/.test(w) && w !== 'once' && w !== 'main');
  expect(new Set(named)).toEqual(new Set([...REQUIRED_CHECKS, AGGREGATE_CHECK]));
});
