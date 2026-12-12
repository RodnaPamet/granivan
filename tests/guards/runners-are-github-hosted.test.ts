// MH-24: every job in every workflow runs on a GitHub-hosted runner whose label is on a
// short allowlist. A self-hosted runner, an unlisted label, a list holding one, or an
// expression that could name one fails.
import { GITHUB_HOSTED_LABELS, isWorkflowOrAction, parseWorkflow, runnerProblems, runsOnValues } from './lib/runners.ts';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';

const files = repoFiles().filter(isWorkflowOrAction);
const problemsIn = (yaml: string): string[] => runnerProblems('w.yml', parseWorkflow(yaml));
const job = (runsOn: string): string => `on: push\njobs:\n  build:\n    runs-on: ${runsOn}\n    steps:\n      - run: echo\n`;

test('the allowlist is GitHub-hosted labels only', () => {
  // ubuntu-24.04-arm: GitHub's hosted arm64 runner, for the dev stack's native arm64 images
  // (MH-1; the owner's ruling for Step 1a2, 2026-12-12).
  expect(GITHUB_HOSTED_LABELS).toEqual(['ubuntu-24.04', 'ubuntu-24.04-arm']);
});

describe('a runner that is not a listed GitHub-hosted label fails', () => {
  test.each([
    ['self-hosted', 'w.yml jobs.build.runs-on: runs-on names a self-hosted runner'],
    ['Self-Hosted', 'w.yml jobs.build.runs-on: runs-on names a self-hosted runner'],
    ['[ubuntu-24.04, self-hosted]', 'w.yml jobs.build.runs-on: runs-on names a self-hosted runner'],
    ['ubuntu-latest', 'w.yml jobs.build.runs-on: runs-on "ubuntu-latest" is not on the allowlist of GitHub-hosted labels (ubuntu-24.04, ubuntu-24.04-arm)'],
    ['macos-15', 'w.yml jobs.build.runs-on: runs-on "macos-15" is not on the allowlist of GitHub-hosted labels (ubuntu-24.04, ubuntu-24.04-arm)'],
    ['[ubuntu-24.04, gpu]', 'w.yml jobs.build.runs-on: runs-on "gpu" is not on the allowlist of GitHub-hosted labels (ubuntu-24.04, ubuntu-24.04-arm)'],
    ['${{ matrix.os }}', 'w.yml jobs.build.runs-on: runs-on "${{ matrix.os }}" is an expression, not a plain label'],
    ["${{ inputs.runner || 'ubuntu-24.04' }}", `w.yml jobs.build.runs-on: runs-on "\${{ inputs.runner || 'ubuntu-24.04' }}" is an expression, not a plain label`],
    ['\n      group: large-runners', 'w.yml jobs.build.runs-on: runs-on is a runner group or a labels object, not a GitHub-hosted label'],
    ['[]', 'w.yml jobs.build.runs-on: runs-on is an empty list'],
    ['24', 'w.yml jobs.build.runs-on: runs-on 24 is not a plain label'],
  ])('runs-on: %s', (runsOn, message) => {
    expect(problemsIn(job(runsOn))).toEqual([message]);
  });

  test('a job with no runs-on fails', () => {
    expect(problemsIn('on: push\njobs:\n  build:\n    steps:\n      - run: echo\n')).toEqual(['w.yml jobs.build: has no runs-on']);
  });

  test('a runs-on reached through a YAML alias is still checked', () => {
    const yaml = 'on: push\njobs:\n  a: &base\n    runs-on: ubuntu-24.04\n    steps: []\n  b:\n    runs-on: &r self-hosted\n    steps: []\n  c:\n    runs-on: *r\n    steps: []\n';
    expect(problemsIn(yaml)).toEqual([
      'w.yml jobs.b.runs-on: runs-on names a self-hosted runner',
      'w.yml jobs.c.runs-on: runs-on names a self-hosted runner',
    ]);
  });

  test.each([
    'octo/workflows/.github/workflows/build.yml@0123456789abcdef0123456789abcdef01234567',
    'octo/workflows/.github/workflows/build.yml@main',
    './.github/workflows/../../x.yml',
    './other/workflow.yml',
    '${{ inputs.workflow }}',
  ])('a job that calls a reusable workflow outside this repository fails: %s', (uses) => {
    const yaml = `on: push\njobs:\n  call:\n    uses: "${uses}"\n`;
    expect(problemsIn(yaml)).toEqual([
      `w.yml jobs.call: calls ${JSON.stringify(uses)}, not a reusable workflow of this repository (./.github/workflows/<name>.yml), so its runner is not checked`,
    ]);
  });

  test('a runs-on outside a job is checked too', () => {
    expect(problemsIn('runs:\n  using: composite\n  runs-on: self-hosted\n')).toEqual(['w.yml runs.runs-on: runs-on names a self-hosted runner']);
  });
});

describe('a listed GitHub-hosted label passes', () => {
  test.each([['ubuntu-24.04'], ['[ubuntu-24.04]'], ['"ubuntu-24.04"']])('runs-on: %s', (runsOn) => {
    expect(problemsIn(job(runsOn))).toEqual([]);
  });

  test('a job that calls a reusable workflow needs no runs-on of its own', () => {
    expect(problemsIn('on: push\njobs:\n  call:\n    uses: ./.github/workflows/other.yml\n')).toEqual([]);
  });
});

describe('every workflow and composite action in the repository', () => {
  test('the scan finds the workflows, and every job names a runner', () => {
    expect(files).toEqual(expect.arrayContaining(['.github/workflows/ci.yml', '.github/actions/setup/action.yml']));
    for (const f of files.filter((f) => f.startsWith('.github/workflows/'))) {
      const doc = parseWorkflow(readRepoFile(f));
      const jobs = Object.keys((doc['jobs'] ?? {}) as object);
      expect(jobs.length).toBeGreaterThan(0);
      expect(runsOnValues(doc).length).toBe(jobs.length);
    }
  });

  test('every runs-on is a listed GitHub-hosted label', () => {
    expect(files.flatMap((f) => runnerProblems(f, parseWorkflow(readRepoFile(f))))).toEqual([]);
  });
});
