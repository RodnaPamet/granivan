// Supply-chain and G49 rules over every workflow and composite action.
import { actionPinProblems, parseWorkflow, securityGateProblems, vendorSecretProblems } from './lib/workflows.ts';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';

const workflowFiles = repoFiles().filter((f) => /^\.github\/(workflows\/[^/]+|actions\/.+\/action)\.ya?ml$/.test(f));

test('the scan finds the workflows', () => {
  expect(workflowFiles).toContain('.github/workflows/ci.yml');
  expect(workflowFiles).toContain('.github/actions/setup/action.yml');
});

describe('actions are pinned by full commit SHA', () => {
  test('an action pinned by tag or branch is refused; a SHA and a local action pass', () => {
    const doc = parseWorkflow(
      'jobs:\n  a:\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-node@main\n' +
        `      - uses: actions/cache@${'0'.repeat(40)}\n      - uses: ./.github/actions/setup\n`,
    );
    expect(actionPinProblems('w.yml', doc)).toEqual([
      'w.yml jobs.a.steps[0]: "actions/checkout@v4" is not pinned by a full commit SHA',
      'w.yml jobs.a.steps[1]: "actions/setup-node@main" is not pinned by a full commit SHA',
    ]);
  });

  test('every workflow and composite action in the repository', () => {
    expect(workflowFiles.flatMap((f) => actionPinProblems(f, parseWorkflow(readRepoFile(f))))).toEqual([]);
  });
});

describe('G49: no vendor secret in a workflow a pull request can trigger', () => {
  const pr = (body: string): string => `on:\n  pull_request:\njobs:\n  a:\n    steps:\n      - run: echo\n        env:\n          K: ${body}\n`;

  test.each([['${{ secrets.ALPACA_KEY }}', 'ALPACA_KEY'], ["${{ secrets['ANTHROPIC_API_KEY'] }}", 'ANTHROPIC_API_KEY'], ['${{ secrets.IB_PASSWORD }}', 'IB_PASSWORD']])(
    'a pull_request workflow referencing %s is refused',
    (ref, name) => {
      const text = pr(ref);
      expect(vendorSecretProblems('w.yml', text, parseWorkflow(text))).toEqual([`w.yml: a pull_request workflow references the vendor secret ${name}`]);
    },
  );

  test('the same secret in a scheduled-only workflow, and a non-vendor secret, pass', () => {
    const scheduled = 'on:\n  schedule:\n    - cron: "0 0 * * *"\njobs:\n  a:\n    steps:\n      - run: echo ${{ secrets.ALPACA_KEY }}\n';
    expect(vendorSecretProblems('w.yml', scheduled, parseWorkflow(scheduled))).toEqual([]);
    const text = pr('${{ secrets.GITHUB_TOKEN }}');
    expect(vendorSecretProblems('w.yml', text, parseWorkflow(text))).toEqual([]);
  });

  test('every workflow in the repository', () => {
    expect(workflowFiles.flatMap((f) => vendorSecretProblems(f, readRepoFile(f), parseWorkflow(readRepoFile(f))))).toEqual([]);
  });
});

describe('the supply-chain gates stay at moderate and above, and block', () => {
  const ci = (npm: string, pip: string, extra = ''): string =>
    `jobs:\n  audit:\n${extra}    steps:\n      - run: ${npm}\n      - run: ${pip}\n`;

  test('the real gates pass', () => {
    expect(securityGateProblems('ci.yml', parseWorkflow(readRepoFile('.github/workflows/ci.yml')))).toEqual([]);
  });

  test('lowering npm audit to high is refused', () => {
    expect(securityGateProblems('ci.yml', parseWorkflow(ci('npm audit --audit-level=high', 'uv run pip-audit -r r.txt')))).toEqual([
      'ci.yml jobs.audit.steps[0]: npm audit must use --audit-level=moderate (found high)',
    ]);
  });

  test('an ignored vulnerability, a swallowed exit code and continue-on-error are refused', () => {
    expect(securityGateProblems('ci.yml', parseWorkflow(ci('npm audit --audit-level=moderate || true', 'pip-audit --ignore-vuln X')))).toEqual([
      'ci.yml jobs.audit.steps[1]: pip-audit ignores a vulnerability',
      'ci.yml jobs.audit.steps[0]: a supply-chain gate swallows its exit code',
    ]);
    expect(
      securityGateProblems('ci.yml', parseWorkflow(ci('npm audit --audit-level=moderate', 'pip-audit -r r.txt', '    continue-on-error: true\n'))),
    ).toHaveLength(2);
  });

  test('removing either gate is refused', () => {
    expect(securityGateProblems('ci.yml', parseWorkflow('jobs:\n  a:\n    steps:\n      - run: echo\n'))).toEqual([
      'ci.yml: no step runs npm audit',
      'ci.yml: no step runs pip-audit',
    ]);
  });
});
