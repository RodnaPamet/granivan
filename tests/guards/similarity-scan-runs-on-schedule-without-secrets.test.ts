// G33, G49: the similarity scan fetches other repositories, so it runs weekly and by
// hand, never on a pull request or a push, with no secret but the workflow's own
// GITHUB_TOKEN, permission to read this repository and write issues and nothing more,
// and a timeout. vendorSecretProblems (lib/workflows.ts) reads pull-request workflows
// only; this guard holds the one workflow it skips.
import { parseWorkflow } from './lib/workflows.ts';
import { scheduledOnlyProblems } from './lib/similarity-sources.ts';
import { readRepoFile } from '../helpers/repo-files.ts';

const FILE = '.github/workflows/similarity-scan.yml';
const PERMISSIONS = { contents: 'read', issues: 'write' } as const;
const source = readRepoFile(FILE);
const check = (text: string): string[] => scheduledOnlyProblems(FILE, parseWorkflow(text), PERMISSIONS);

test('the similarity-scan workflow runs on a weekly schedule and by hand, holding only GITHUB_TOKEN', () => {
  expect(check(source)).toEqual([]);
  expect(source).toMatch(/^ {4}runs-on: ubuntu-24\.04$/m);
});

test('one step runs the scan script with the defaults for its root and source base, filing the issue here', () => {
  const doc = parseWorkflow(source) as { jobs: Record<string, { steps: Record<string, unknown>[] }> };
  const steps = Object.values(doc.jobs).flatMap((job) => job.steps);
  const scans = steps.filter((st) => typeof st['run'] === 'string' && /\bsimilarity-scan\.ts\b/.test(st['run']));
  expect(scans).toHaveLength(1);
  const step = scans[0] as Record<string, unknown>;
  // The folded command, as the shell will split it: words, with their double quotes removed.
  const words = String(step['run']).trim().split(/\s+/).map((w) => w.replace(/^"(.*)"$/, '$1'));
  expect(words.slice(0, 2)).toEqual(['node', 'scripts/ci/similarity-scan.ts']);
  const flags = Object.fromEntries(
    words.slice(2).flatMap((w, i, all) => (i % 2 === 0 ? [[w, all[i + 1]]] : [])),
  );
  expect(flags).toEqual({
    '--work': '$RUNNER_TEMP/similarity-sources',
    '--summary': '$GITHUB_STEP_SUMMARY',
    '--issue': '$GITHUB_REPOSITORY',
    '--run-url': '$RUN_URL',
  });
  expect(step['env']).toEqual({
    GH_TOKEN: '${{ github.token }}',
    RUN_URL: '${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}',
  });
});

/** The workflow with `find` replaced by `replace`; the find must be there. */
function planted(find: string, replace: string): string {
  expect(source).toContain(find);
  return source.replace(find, replace);
}

test.each<[string, string, string, RegExp]>([
  ['a pull_request trigger', '  workflow_dispatch:\n', '  workflow_dispatch:\n  pull_request:\n', /triggered on pull_request/],
  ['a pull_request_target trigger', '  workflow_dispatch:\n', '  workflow_dispatch:\n  pull_request_target:\n', /triggered on pull_request_target/],
  ['a push trigger', '  workflow_dispatch:\n', '  workflow_dispatch:\n  push:\n    branches: [main]\n', /triggered on push/],
  ['no workflow_dispatch', '  workflow_dispatch:\n', '', /no workflow_dispatch trigger/],
  ['a daily schedule', '"41 4 * * 2"', '"41 4 * * *"', /one weekly cron/],
  ['a second schedule', '    - cron: "41 4 * * 2"\n', '    - cron: "41 4 * * 2"\n    - cron: "41 16 * * 5"\n', /one weekly cron/],
  ['a named secret', 'GH_TOKEN: ${{ github.token }}', 'GH_TOKEN: ${{ secrets.VENDOR_KEY }}', /references the secret VENDOR_KEY/],
  ['a secret by index', 'GH_TOKEN: ${{ github.token }}', "GH_TOKEN: ${{ secrets['VENDOR_KEY'] }}", /references the secret VENDOR_KEY/],
  ['the whole secrets context', 'GH_TOKEN: ${{ github.token }}', 'GH_TOKEN: ${{ toJSON(secrets) }}', /uses the whole secrets context/],
  ['a secret in an if without braces', '      - uses: ./.github/actions/setup\n', "      - uses: ./.github/actions/setup\n        if: secrets.VENDOR_KEY != ''\n", /references the secret VENDOR_KEY/],
  ['secrets passed on', '    runs-on: ubuntu-24.04\n', '    runs-on: ubuntu-24.04\n    secrets: inherit\n', /passes secrets on/],
  ['an extra permission', '  issues: write\n', '  issues: write\n  pull-requests: write\n', /permissions must be exactly/],
  ['write access to contents', '  contents: read\n', '  contents: write\n', /permissions must be exactly/],
  ['write-all', 'permissions:\n  contents: read\n  issues: write\n', 'permissions: write-all\n', /permissions must be exactly/],
  ['job-level permissions', '    timeout-minutes: 45\n', '    timeout-minutes: 45\n    permissions:\n      contents: write\n', /sets its own permissions/],
  ['no timeout', '    timeout-minutes: 45\n', '', /no timeout-minutes/],
])('%s fails', (_name, find, replace, problem) => {
  expect(check(planted(find, replace)).join('\n')).toMatch(problem);
});

test('secrets.GITHUB_TOKEN is allowed, and prose about secrets in a comment is not read', () => {
  const text = planted('GH_TOKEN: ${{ github.token }}', 'GH_TOKEN: ${{ secrets.GITHUB_TOKEN }} # never secrets.VENDOR_KEY');
  expect(check(text)).toEqual([]);
});
