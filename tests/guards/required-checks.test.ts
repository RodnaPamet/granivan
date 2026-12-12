// The checks OA-30 requires on main exist by name, each as a job of exactly one
// workflow that runs on every pull request, and a check that did not succeed (failed,
// cancelled or never ran) counts as failed. Most live in ci.yml, where the aggregate
// needs them; a check that must trigger differently lives in a workflow of its own.
import { parseWorkflow, requiredCheckProblems } from './lib/workflows.ts';
import { requiredCheckWorkflowProblems, type Workflow } from './lib/required-checks.ts';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';

export const REQUIRED_CHECKS = ['lint', 'typecheck', 'test-ts', 'test-py', 'roadmap', 'audit', 'schema-drift', 'migration-safety', 'dev-stack', 'change-class'] as const;
export const AGGREGATE_CHECK = 'required-checks';

/**
 * Required checks that run in a workflow of their own. Every other one runs in ci.yml.
 * change-class must run when the body is edited, and an `edited` trigger in ci.yml would
 * cancel CI on every body edit.
 */
export const OWN_WORKFLOW: Readonly<Record<string, string>> = { 'change-class': 'change-class.yml' };

const homeOf = (name: string): string => OWN_WORKFLOW[name] ?? 'ci.yml';
const CI_REQUIRED = REQUIRED_CHECKS.filter((name) => homeOf(name) === 'ci.yml');

const ciText = readRepoFile('.github/workflows/ci.yml');

const workflowFiles = repoFiles().filter((f) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f));
const workflows = (): Workflow[] => workflowFiles.map((f) => ({ file: f.slice('.github/workflows/'.length), doc: parseWorkflow(readRepoFile(f)) }));
const checkAll = (ws: readonly Workflow[]): string[] => requiredCheckWorkflowProblems(ws, [...REQUIRED_CHECKS, AGGREGATE_CHECK], homeOf, AGGREGATE_CHECK);
const jobsOf = (ws: readonly Workflow[], file: string): Record<string, Record<string, unknown>> =>
  ws.find((w) => w.file === file)?.doc['jobs'] as Record<string, Record<string, unknown>>;

test('ci.yml carries every required check that lives there, and the aggregate needs them all', () => {
  expect(CI_REQUIRED).toContain('lint');
  expect(requiredCheckProblems('ci.yml', parseWorkflow(ciText), CI_REQUIRED, AGGREGATE_CHECK)).toEqual([]);
});

test('removing a required job fails', () => {
  const doc = parseWorkflow(ciText);
  delete (doc['jobs'] as Record<string, unknown>)['test-py'];
  expect(requiredCheckProblems('ci.yml', doc, CI_REQUIRED, AGGREGATE_CHECK)).toContain('ci.yml: the required check "test-py" is not a job');
});

test('an aggregate that skips when a need fails, or does not need every check, fails', () => {
  const doc = parseWorkflow(ciText);
  const agg = (doc['jobs'] as Record<string, Record<string, unknown>>)[AGGREGATE_CHECK] ?? {};
  delete agg['if'];
  agg['needs'] = ['lint'];
  const problems = requiredCheckProblems('ci.yml', doc, CI_REQUIRED, AGGREGATE_CHECK);
  expect(problems).toContain('ci.yml: required-checks must run if: always(), or a failed need skips it');
  expect(problems).toContain('ci.yml: required-checks does not need audit');
});

test('the header comment of ci.yml lists the same required checks, and names the ones that live elsewhere', () => {
  const header = /Required checks[^:]*:\s*([^.]+)\./s.exec(ciText)?.[1] ?? '';
  const named = header.replace(/#/g, ' ').split(/[\s,]+/).filter((w) => /^[a-z][a-z-]+$/.test(w) && w !== 'once' && w !== 'main');
  expect(new Set(named)).toEqual(new Set([...CI_REQUIRED, AGGREGATE_CHECK]));
  const comments = ciText.split('\n').filter((line) => line.startsWith('#')).join('\n');
  for (const [name, file] of Object.entries(OWN_WORKFLOW)) expect(comments).toMatch(new RegExp(`\\b${name} \\(${file.replace('.', '\\.')}\\)`));
});

describe('every required check is a job of exactly one workflow that runs on every pull request', () => {
  test('the real workflows', () => {
    expect(workflowFiles).toContain('.github/workflows/change-class.yml');
    expect(checkAll(workflows())).toEqual([]);
  });

  test('a required check that is a job of no workflow fails', () => {
    const ws = workflows();
    delete jobsOf(ws, 'change-class.yml')['change-class'];
    expect(checkAll(ws)).toEqual(['the required check "change-class" is not a job of any workflow that runs on pull_request']);
  });

  test('a required check in a workflow that does not run on pull_request fails', () => {
    const ws = workflows();
    const own = ws.find((w) => w.file === 'change-class.yml') as Workflow;
    own.doc['on'] = { push: { branches: ['main'] } };
    expect(checkAll(ws)).toEqual(['the required check "change-class" is not a job of any workflow that runs on pull_request']);
  });

  test('a required check that is a job of two workflows fails, as does one in the wrong workflow', () => {
    const ws = workflows();
    jobsOf(ws, 'ci.yml')['change-class'] = { 'runs-on': 'ubuntu-24.04', steps: [{ run: 'true' }] };
    expect(checkAll(ws)).toEqual(['the required check "change-class" is a job of change-class.yml and ci.yml; a job of either would satisfy it']);
    delete jobsOf(ws, 'change-class.yml')['change-class'];
    expect(checkAll(ws)).toEqual(['the required check "change-class" runs in ci.yml, not in change-class.yml']);
  });

  test('a path filter, a missing activity type or a branch filter without main fails', () => {
    const ws = workflows();
    const own = ws.find((w) => w.file === 'change-class.yml') as Workflow;
    own.doc['on'] = { pull_request: { types: ['opened', 'edited'], paths: ['src/**'], branches: ['release'] } };
    expect(checkAll(ws)).toEqual([
      'change-class.yml: pull_request has a paths filter, so a required check would not run on every pull request',
      'change-class.yml: pull_request is filtered to branches that do not include main',
      'change-class.yml: pull_request types leave out synchronize',
      'change-class.yml: pull_request types leave out reopened',
    ]);
  });

  test('a required job that can be skipped, sits in a matrix or continues on error fails', () => {
    const ws = workflows();
    const lint = jobsOf(ws, 'ci.yml')['lint'] ?? {};
    lint['if'] = "github.actor != 'dependabot[bot]'";
    lint['continue-on-error'] = true;
    lint['strategy'] = { matrix: { node: [26] } };
    const job = jobsOf(ws, 'change-class.yml')['change-class'] ?? {};
    ((job['steps'] as Record<string, unknown>[])[2] ?? {})['continue-on-error'] = true;
    delete (jobsOf(ws, 'ci.yml')[AGGREGATE_CHECK] ?? {})['if'];
    expect(checkAll(ws)).toEqual([
      'ci.yml jobs.lint: a required job has an if: condition, and a skipped job passes branch protection',
      'ci.yml jobs.lint: a required job has a matrix, so no check carries the name "lint"',
      'ci.yml jobs.lint: a required job has continue-on-error',
      'change-class.yml jobs.change-class.steps[2]: a step of a required job has continue-on-error',
      'ci.yml jobs.required-checks: the aggregate must run if: always()',
    ]);
  });
});
