// G33: the similarity scan's entry script (scripts/ci/similarity-scan.ts), run whole as
// the weekly workflow runs it, exits and files its issue by what the run found. It
// compares a scratch work tree (--root) with sources fetched from local repositories
// (--source-base file://...), and talks to a stub `gh` on PATH that records every
// request. Nothing reaches GitHub.
//
// The source repository has two commits: the first holds an unrelated file, the second
// adds a copy of a file of the work tree under a path a reader of the issue could be
// tricked by. Pinning a source to one commit or the other decides what is read.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { REPO_ROOT } from '../helpers/repo-files.ts';
import { ISSUE_TITLE } from '../../scripts/ci/lib/similarity.ts';
import { plantFile, scratchGit, scratchGitEnv, scratchRepo } from './lib/scratch-repo.ts';

jest.setTimeout(120_000);

const SCRIPT = join(REPO_ROOT, 'scripts/ci/similarity-scan.ts');
const IDENTITY = ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid'];
const SOURCE = 'example-owner/example-source';
const HOSTILE_PATH = 'lib/@example-team #12 a|b.ts';

/** Invented statements, five tokens each: `ledgerN = basisN + N ;`. */
const statements = (n: number, prefix: string): string =>
  Array.from({ length: n }, (_, i) => `${prefix}${i} = basis${i} + ${i + 7} ;`).join('\n') + '\n';
const SHARED = statements(30, 'ledger');

const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});
const tempDir = (prefix: string): string => {
  const d = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(d);
  return d;
};

// The source: owner/name.git under a base directory, two commits.
const base = tempDir('granivan-sim-base-');
const sourceRepo = join(base, `${SOURCE}.git`);
scratchGit(base, ['init', '-q', sourceRepo]);
plantFile(sourceRepo, 'src/unrelated.ts', statements(30, 'venue'));
scratchGit(sourceRepo, ['add', '.']);
scratchGit(sourceRepo, [...IDENTITY, 'commit', '-q', '-m', 'one']);
const CLEAN_SHA = scratchGit(sourceRepo, ['rev-parse', 'HEAD']).trim();
plantFile(sourceRepo, HOSTILE_PATH, SHARED);
scratchGit(sourceRepo, ['add', '.']);
scratchGit(sourceRepo, [...IDENTITY, 'commit', '-q', '-m', 'two']);
const COPY_SHA = scratchGit(sourceRepo, ['rev-parse', 'HEAD']).trim();

interface Run {
  status: number | null;
  stderr: string;
  /** Each gh invocation: its arguments, then the JSON it was given on stdin, if any. */
  calls: { args: string; input: unknown }[];
}

function scan(options: { commit: string; repository?: string; openIssue?: number }): Run {
  const root = scratchRepo('granivan-sim-root-');
  dirs.push(root);
  plantFile(root, 'packages/x/settle.ts', SHARED);
  plantFile(
    root,
    'deploy/similarity-sources.yaml',
    [
      'min_token_run: 20',
      'sources:',
      `  - repository: ${options.repository ?? SOURCE}`,
      '    licence: GPL-3.0',
      `    commit: ${options.commit}`,
      '    why: a test source',
      'excluded: []',
      'not_compared:',
      '  - path: deploy/similarity-sources.yaml',
      '    reason: the configuration',
      '',
    ].join('\n'),
  );
  const stub = tempDir('granivan-sim-gh-');
  const log = join(stub, 'calls.jsonl');
  const issues = JSON.stringify([options.openIssue === undefined ? [] : [{ number: options.openIssue, title: ISSUE_TITLE }]]);
  writeFileSync(join(stub, 'issues.json'), issues);
  // The stub answers the issue list and accepts every write, recording each call.
  writeFileSync(
    join(stub, 'gh'),
    [
      `#!${process.execPath}`,
      "const fs = require('node:fs');",
      'const args = process.argv.slice(2);',
      "const input = args.includes('--input') ? fs.readFileSync(0, 'utf8') : '';",
      `fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args: args.join(' '), input: input === '' ? null : JSON.parse(input) }) + '\\n');`,
      "if (args[0] === 'api' && args.includes('--paginate')) process.stdout.write(fs.readFileSync(" + JSON.stringify(join(stub, 'issues.json')) + ", 'utf8'));",
      "else process.stdout.write('{}');",
      '',
    ].join('\n'),
  );
  chmodSync(join(stub, 'gh'), 0o755);
  const work = tempDir('granivan-sim-work-');
  const r = spawnSync(
    process.execPath,
    [SCRIPT, '--root', root, '--source-base', `file://${base}`, '--work', work, '--issue', 'o/r', '--run-url', 'https://example.invalid/run/1'],
    { encoding: 'utf8', env: scratchGitEnv({ PATH: `${stub}${delimiter}${dirname(process.execPath)}${delimiter}${process.env['PATH'] ?? ''}` }) },
  );
  const calls = existsSync(log)
    ? readFileSync(log, 'utf8')
        .split('\n')
        .filter((l) => l !== '')
        .map((l) => JSON.parse(l) as { args: string; input: unknown })
    : [];
  return { status: r.status, stderr: r.stderr, calls };
}

const LIST = 'api --paginate --slurp repos/o/r/issues?state=open&per_page=100';

test('a source pinned to a clean commit is complete and clean: exit 0, and no issue is opened', () => {
  const r = scan({ commit: CLEAN_SHA });
  expect([r.status, r.stderr]).toEqual([0, expect.stringContaining('complete and clean')]);
  expect(r.calls.map((c) => c.args)).toEqual([LIST]);
});

test('a complete and clean run closes the open issue, with a comment naming the run', () => {
  const r = scan({ commit: CLEAN_SHA, openIssue: 5 });
  expect(r.status).toBe(0);
  expect(r.calls).toEqual([
    { args: LIST, input: null },
    { args: 'api -X POST repos/o/r/issues/5/comments --input -', input: { body: 'A complete run found no shared run: https://example.invalid/run/1' } },
    { args: 'api -X PATCH repos/o/r/issues/5 --input -', input: { state: 'closed' } },
  ]);
});

test('a source pinned to the commit with the copy is a hit: exit 1, and one issue is opened, its paths inert', () => {
  const r = scan({ commit: COPY_SHA });
  expect(r.status).toBe(1);
  expect(r.calls.map((c) => c.args)).toEqual([LIST, 'api -X POST repos/o/r/issues --input -']);
  const issue = r.calls[1]?.input as { title: string; body: string };
  expect(issue.title).toBe(ISSUE_TITLE);
  expect(issue.body).toContain('`packages/x/settle.ts`');
  expect(issue.body).toContain('`lib/@example-team #12 a\\|b.ts`');
  expect(issue.body.replace(/(`+)[\s\S]*?\1/g, '')).not.toMatch(/@example-team|#12/);
  expect(issue.body).toContain('Run: https://example.invalid/run/1');
});

test('a hit with an issue open comments on it rather than opening another', () => {
  const r = scan({ commit: COPY_SHA, openIssue: 5 });
  expect(r.status).toBe(1);
  expect(r.calls.map((c) => c.args)).toEqual([LIST, 'api -X POST repos/o/r/issues/5/comments --input -']);
});

test('an unpinned source is read at its head, finds the copy, and still fails as unpinned', () => {
  const r = scan({ commit: 'unpinned' });
  expect(r.status).toBe(1);
  expect(r.stderr).toContain(`${SOURCE}: unpinned; read at ${COPY_SHA}, pin it`);
  expect(r.calls.map((c) => c.args)).toEqual([LIST, 'api -X POST repos/o/r/issues --input -']);
});

test('a source that cannot be fetched fails the run and leaves the open issue alone', () => {
  const r = scan({ commit: CLEAN_SHA, repository: 'example-owner/missing', openIssue: 5 });
  expect(r.status).toBe(1);
  expect(r.stderr).toContain('example-owner/missing: not scanned (fetch failed');
  expect(r.calls.map((c) => c.args)).toEqual([LIST]);
});
