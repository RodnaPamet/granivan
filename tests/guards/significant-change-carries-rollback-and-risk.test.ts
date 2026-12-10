// A Significant or Live-affecting pull request carries a real rollback plan and a real
// risk assessment (02-architecture §13.4, §13.5). The class is decided by path, and
// the body may raise it but never lower it. scripts/ci/lib/change-class.ts decides;
// .github/workflows/change-class.yml runs it on every pull request.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  analysisProblems,
  declaredClass,
  judge,
  significantRule,
  type ChangedFile,
  type ChangeClass,
} from '../../scripts/ci/lib/change-class.ts';
import { FIXTURE_DIR } from '../../scripts/ci/lib/secret-scan.ts';
import { parseWorkflow, triggersOf } from './lib/workflows.ts';
import { REPO_ROOT, readRepoFile } from '../helpers/repo-files.ts';

const files = (...paths: string[]): ChangedFile[] => paths.map((filename) => ({ filename }));

const FILLED =
  '## Change class\n\n- [ ] Standard\n- [x] Significant\n\n' +
  '## Rollback plan\n\nRevert the merge commit. Nothing is stored, so a revert leaves nothing behind.\n\n' +
  '## Risk assessment\n\nA path rule that misses a money-path directory; the planted-diff tests bound it.\n';

/** A body with both sections, each holding exactly `rollback` and `risk`. */
const body = (rollback: string, risk: string, declared = ''): string =>
  `## What and why\n\nA change.\n\n## Change class\n\n${declared}\n\n## Rollback plan\n\n${rollback}\n\n## Risk assessment\n\n${risk}\n\n## Verification\n\nRan the suites.\n`;

const TEMPLATE = readRepoFile('.github/PULL_REQUEST_TEMPLATE.md');

test('the worker\'s model slots are outside the soak freeze (G42) and still Significant', () => {
  expect(significantRule('apps/worker/src/model-slots/slot.ts')?.why).toBe('the model slots: outside the soak freeze (G42), but model authority (G23, G46)');
  expect(significantRule('apps/worker/src/queue/run-job.ts')?.why).toBe('soak-frozen (G42)');
  expect(significantRule('apps/worker/src/model-slotsx/a.ts')?.why).toBe('soak-frozen (G42)');
});

describe('the path rule classes every soak-frozen, schema, gate and dependency path Significant', () => {
  test.each([
    // G42: the soak-frozen components.
    'packages/core/src/money.ts',
    'packages/ledger/src/chain.ts',
    'py/core/src/granivan_core/canonical.py',
    'services/executor/src/send.ts',
    'services/validator/src/sign.ts',
    'py/broker_x/src/order.py',
    'py/broker_ibkr/pyproject.toml',
    'py/broker_alpaca/src/broker_alpaca/__init__.py',
    'py/quant/src/quant/greeks.py',
    'apps/worker/src/index.ts',
    'apps/worker/src/model-slots/slot.ts',
    // A schema migration and deployment.
    'prisma/migrations/0001_init/migration.sql',
    'prisma.config.ts',
    // The start sequence of every process (Step 0e).
    'packages/runtime/src/start.ts',
    'deploy/licence-allowlist.yaml',
    // The database client, grant manifest, runner and role bootstrap (Step 0c).
    'packages/db/src/grants.ts',
    'scripts/db/bootstrap-roles.ts',
    // The CI gates and the secret scan.
    '.github/workflows/ci.yml',
    '.github/workflows/new.yml',
    '.github/actions/setup/action.yml',
    '.github/toolchain/node.sha256',
    '.github/dependabot.yml',
    '.github/PULL_REQUEST_TEMPLATE.md',
    '.secret-patterns',
    '.githooks/pre-commit',
    `${FIXTURE_DIR}planted.json`,
    'evals/secret-patterns/vectors.json',
    'jest.config.mjs',
    'tests/setup/network-guard.ts',
    'tests/guards/workflows.test.ts',
    'tests/helpers/repo-files.ts',
    'tests/py/netguard.py',
    'tests/quarantine.json',
    'conftest.py',
    'scripts/ci/lib/change-class.ts',
    'scripts/detect-secrets.sh',
    'eslint.config.mjs',
    'eslint-rules/rules/no-retrying-http.js',
    'tsconfig.json',
    // Every file name a gate's tool reads its settings from, at any depth.
    'eslint.config.js',
    'eslint.config.cjs',
    'eslint.config.ts',
    'eslint.config.mts',
    'eslint.config.cts',
    'apps/desk/eslint.config.mjs',
    'apps/desk/tsconfig.json',
    'tsconfig.base.json',
    'jest.config.ts',
    'apps/desk/jest.config.js',
    '.swcrc',
    'ruff.toml',
    '.ruff.toml',
    'pyrightconfig.json',
    'pytest.ini',
    '.pytest.ini',
    'tox.ini',
    'setup.cfg',
    'py/collector/conftest.py',
    '.gitattributes',
    'docs/.gitattributes',
    'CODEOWNERS',
    'docs/CODEOWNERS',
    'pyproject.toml',
    // The files that change resolved dependencies, at any depth.
    'package-lock.json',
    'uv.lock',
    'package.json',
    'apps/desk/package.json',
    'py/library/pyproject.toml',
    '.npmrc',
    '.nvmrc',
    '.python-version',
  ])('%s', (path) => {
    expect(significantRule(path)).toBeDefined();
    expect(judge('', files(path)).pathClass).toBe('Significant');
  });

  test.each([
    'docs/roadmap/02-architecture.md',
    'README.md',
    'apps/desk/src/page.tsx',
    'packages/ui/src/button.tsx',
    'services/notifier/src/apns.ts',
    'py/collector/src/collector/tape.py',
    'evals/canonical/vectors.json',
    'tests/fixtures/quarantine/sample_fixture.py',
    // Directory boundaries: a sibling that shares a prefix is not the directory.
    'packages/core-extra/src/x.ts',
    'packages/corelib.ts',
    'services/executor-notes.md',
    'apps/workers/x.ts',
    'py/brokerage/x.py',
    'py/quantum/x.py',
    'docs/packages/core/notes.md',
    'docs/prisma/notes.md',
    'tests/guardsman.md',
    'docs/package.json.md',
    'docs/my-package.json',
    'docs/tsconfig-notes.md',
    'docs/my-conftest.py',
    'docs/CODEOWNERS.md',
  ])('%s stays Standard', (path) => {
    expect(significantRule(path)).toBeUndefined();
    expect(judge('', files(path)).pathClass).toBe('Standard');
  });

  describe('the directories 02-architecture.md names', () => {
    const lines = readRepoFile('docs/roadmap/02-architecture.md').split('\n');
    const rule = (id: string): string => {
      const at = lines.findIndex((l) => l.startsWith(`- ${id}.`));
      const end = lines.findIndex((l, i) => i > at && /^- G\d+\./.test(l));
      return at < 0 ? '' : lines.slice(at, end).join(' ');
    };
    const dirsIn = (text: string): string[] => [...text.matchAll(/`([a-z_]+\/[a-z_*]+)`/g)].map((m) => (m[1] as string).replace('*', 'x'));
    const classOf = (dir: string): [string, string] => [dir, judge('', files(`${dir}/a.ts`)).pathClass];

    test('every soak-frozen component of G42 and every money path of G51 is Significant', () => {
      const frozen = dirsIn(/soak-frozen component \(([^)]*)\)/.exec(rule('G42'))?.[1] ?? '');
      const money = dirsIn(/money-path test\s*\(([^)]*)\)/.exec(rule('G51'))?.[1] ?? '');
      expect(frozen.length).toBeGreaterThanOrEqual(9);
      expect(money.length).toBeGreaterThanOrEqual(4);
      for (const dir of [...frozen, ...money]) expect(classOf(dir)).toEqual([dir, 'Significant']);
    });
  });

  test('a lockfile-only diff is Significant, as Dependabot opens it at the root', () => {
    expect(judge('', files('package-lock.json')).effective).toBe('Significant');
    expect(judge('', files('uv.lock')).effective).toBe('Significant');
    expect(judge('', files('package.json', 'package-lock.json')).problems).toEqual([
      'the body has no "Rollback plan" heading',
      'the body has no "Risk assessment" heading',
    ]);
  });

  test('a rename is classified at both ends: moving a file out of packages/core is Significant', () => {
    const moved: ChangedFile[] = [{ filename: 'docs/old-money.ts', previous_filename: 'packages/core/src/money.ts' }];
    const v = judge('', moved);
    expect(v.pathClass).toBe('Significant');
    expect(v.hits.map((h) => h.path)).toEqual(['packages/core/src/money.ts']);
    expect(judge('', [{ filename: 'packages/core/src/money.ts', previous_filename: 'docs/old-money.ts' }]).pathClass).toBe('Significant');
  });
});

describe('a Significant change without a real rollback plan or risk assessment fails', () => {
  test('a filled body passes for a Significant path', () => {
    expect(judge(FILLED, files('services/executor/src/send.ts')).problems).toEqual([]);
  });

  test('a body that ticks Significant and answers "N/A" fails, though its paths are Standard', () => {
    const v = judge(body('N/A', 'N/A', '- [x] Significant'), files('docs/notes.md'));
    expect(v.pathClass).toBe('Standard');
    expect(v.effective).toBe('Significant');
    expect(v.problems).toEqual(['the "Rollback plan" section is only "N/A"', 'the "Risk assessment" section is only "N/A"']);
  });

  test('a change under apps/worker with an empty rollback plan fails', () => {
    expect(judge(body('', 'A crash loop in the worker; the soak restarts.'), files('apps/worker/src/index.ts')).problems).toEqual([
      'the "Rollback plan" section is empty',
    ]);
  });

  test.each([
    ['n/a', 'only "N/A"'],
    ['**N/A**', 'only "N/A"'],
    ['N/A.', 'only "N/A"'],
    ['- N/A', 'only "N/A"'],
    ['NA', 'only "N/A"'],
    ['n/a: docs only', 'only "N/A"'],
    ['Not applicable', 'only "N/A"'],
    ['None', 'only "N/A"'],
    ['TBD', 'only "N/A"'],
    ['TODO: write this', 'only "N/A"'],
    ['-', 'empty'],
    ['...', 'empty'],
    ['- [ ]', 'empty'],
    ['<!-- How to undo this change. -->', 'empty'],
    ['<describe the rollback>', 'a placeholder'],
    ['_placeholder_', 'a placeholder'],
    // Text a reader never sees as an answer.
    ['[//]: # (todo)', 'empty'],
    ['&nbsp;', 'empty'],
    ['&#x200B;', 'empty'],
    ['\u200B', 'empty'],
    ['\u2060\u00AD', 'empty'],
    ['<details><summary>Rollback</summary></details>', 'empty'],
    ['![](x.png)', 'empty'],
    ['![Revert the merge](x.png)', 'empty'],
    ['<img src="x.png">', 'empty'],
    ['### Steps', 'empty'],
    ['Steps\n=====', 'empty'],
    // N/A however it is spelled.
    ['N / A', 'only "N/A"'],
    ['n\\a', 'only "N/A"'],
    ['N-A', 'only "N/A"'],
    ['n.a.', 'only "N/A"'],
    ['N_A', 'only "N/A"'],
    ['n | a', 'only "N/A"'],
    ['N // A', 'only "N/A"'],
    ['[N/A](#)', 'only "N/A"'],
    ['nil', 'only "N/A"'],
    ['null', 'only "N/A"'],
    ['None needed.', 'only "N/A"'],
    ['Nothing required', 'only "N/A"'],
    ['No rollback needed.', 'only "N/A"'],
    ['No rollback', 'only "N/A"'],
    ['No risks identified.', 'only "N/A"'],
    ['See above.', 'only a pointer elsewhere'],
    ['Same as above', 'only a pointer elsewhere'],
  ])('a rollback plan reading %j is refused as %s', (text, why) => {
    expect(judge(body(text, 'Real risk text.'), files('services/validator/src/sign.ts')).problems).toEqual([`the "Rollback plan" section is ${why}`]);
  });

  test.each([
    'Revert the merge commit; nothing is stored.',
    '```bash\n# undo it\ngit revert HEAD\n```',
    'Revert the merge.\n\n---\n\nThen re-run the check.',
    'Revert<br>then redeploy &amp; verify.',
    'No rollback needed beyond reverting the merge commit.',
    'None: this only adds a doc, so a revert removes it.',
    '<details><summary>Steps</summary>\n\nRevert the merge commit.\n</details>',
    'See [the runbook](docs/runbook.md) and revert the merge.',
    '- [x] Revert the merge commit',
    '> Revert the merge commit.',
    'Napkin math says a revert is enough.',
  ])('a rollback plan reading %j is an answer', (text) => {
    expect(judge(body(text, 'Real risk text.'), files('services/validator/src/sign.ts')).problems).toEqual([]);
  });

  test('an unclosed comment hides the rest of the body, as GitHub renders it', () => {
    expect(judge(body('<!-- Revert the merge commit.', 'Real risk text.'), files('deploy/x.yaml')).problems).toEqual([
      'the "Rollback plan" section is empty',
      'the body has no "Risk assessment" heading',
    ]);
  });

  test('a heading inside a code fence or a comment is not a section', () => {
    const fenced = '```\n## Rollback plan\nRevert it.\n```\n<!--\n## Risk assessment\nIt is fine.\n-->\n';
    expect(analysisProblems(fenced)).toEqual(['the body has no "Rollback plan" heading', 'the body has no "Risk assessment" heading']);
  });

  test('a section runs to the next heading of its level, so a sub-heading is part of it', () => {
    expect(analysisProblems('## Rollback plan\n### Steps\nRevert, then re-run the migration check.\n## Risk assessment\nLow.\n')).toEqual([]);
    expect(analysisProblems('## Rollback plan\n## Risk assessment\nLow.\n### Rollback detail\n')).toEqual(['the "Rollback plan" section is empty']);
  });

  test('a heading that names another section ends this one at any level, so a nested section never fills it', () => {
    expect(analysisProblems('## Rollback plan\n\n### Risk assessment\n\nLow: docs only.\n')).toEqual(['the "Rollback plan" section is empty']);
    expect(analysisProblems('## Risk assessment\n\n#### Rollback plan\n\nRevert it.\n')).toEqual(['the "Risk assessment" section is empty']);
    expect(analysisProblems('## Rollback plan\n\n### Change class\n\n- [x] Significant\n\n## Risk assessment\n\nLow.\n')).toEqual([
      'the "Rollback plan" section is empty',
    ]);
    expect(analysisProblems('## Rollback plan\n\n### Steps\n\n## Risk assessment\n\nLow.\n')).toEqual(['the "Rollback plan" section is empty']);
  });

  test('two headings for one section are refused, so a stray empty copy cannot hide', () => {
    expect(analysisProblems(`${FILLED}\n## Rollback plan\n\nN/A\n`)).toEqual(['the body has 2 "Rollback plan" headings; keep one']);
  });

  test('a passing mention in prose does not satisfy the check', () => {
    expect(analysisProblems('No rollback plan is needed and the risk assessment is trivial.')).toEqual([
      'the body has no "Rollback plan" heading',
      'the body has no "Risk assessment" heading',
    ]);
  });

  test('Windows line endings read the same', () => {
    expect(analysisProblems(FILLED.replace(/\n/g, '\r\n'))).toEqual([]);
  });
});

describe('the body may raise the class and never lower it', () => {
  test('a body that ticks Standard does not lower a Significant path', () => {
    const v = judge(body('', '', '- [x] Standard'), files('packages/ledger/src/chain.ts'));
    expect(v.declared).toBe('Standard');
    expect(v.effective).toBe('Significant');
    expect(v.problems).toHaveLength(2);
  });

  test('a body that ticks Live-affecting needs both sections, whatever the paths', () => {
    expect(judge(body('', 'x', '- [x] Live-affecting'), files('docs/a.md')).effective).toBe('Live-affecting');
    expect(judge(body('', 'x', '- [x] Live-affecting'), files('docs/a.md')).problems).toEqual(['the "Rollback plan" section is empty']);
  });

  test('two ticked classes count as the higher one; a ticked box outside the section counts for nothing', () => {
    expect(declaredClass('## Change class\n- [x] Standard\n- [X] **Significant**: a schema\n')).toBe('Significant');
    expect(declaredClass('## Notes\n- [x] Significant\n')).toBeUndefined();
  });

  test('a Standard docs-only change with no rollback plan passes', () => {
    const v = judge('## What and why\n\nFix a typo in the architecture doc.\n', files('docs/roadmap/02-architecture.md'));
    expect(v.effective).toBe('Standard');
    expect(v.problems).toEqual([]);
  });
});

describe('the pull-request template and the check agree', () => {
  test('ticking each class in the template declares that class', () => {
    const tick = (cls: ChangeClass): string => TEMPLATE.replace(`- [ ] ${cls}:`, `- [x] ${cls}:`);
    expect(declaredClass(TEMPLATE)).toBeUndefined();
    for (const cls of ['Standard', 'Significant', 'Live-affecting'] as const) {
      expect(tick(cls)).not.toBe(TEMPLATE);
      expect(declaredClass(tick(cls))).toBe(cls);
    }
  });

  test('the unfilled template fails a Significant change and passes a Standard one', () => {
    expect(judge(TEMPLATE, files('services/executor/src/send.ts')).problems).toEqual([
      'the "Rollback plan" section is empty',
      'the "Risk assessment" section is empty',
    ]);
    expect(judge(TEMPLATE, files('docs/a.md')).problems).toEqual([]);
  });

  test('the template filled in passes a Significant change', () => {
    const filled = TEMPLATE.replace(/(## Rollback plan\n\n<!--[\s\S]*?-->)/, '$1\n\nRevert the merge commit.').replace(
      /(## Risk assessment\n\n<!--[\s\S]*?-->)/,
      '$1\n\nA broad pattern teaches people to bypass the hook; the vectors bound it.',
    );
    expect(filled).not.toBe(TEMPLATE);
    expect(judge(filled, files('services/executor/src/send.ts')).problems).toEqual([]);
  });
});

describe('a file list shorter than the pull request decides nothing', () => {
  test('a truncated list fails, whatever its paths', () => {
    expect(judge('', files('docs/a.md'), 2).problems).toEqual(['GitHub listed 1 of 2 changed files, so the class cannot be decided']);
    expect(judge('', files(...Array.from({ length: 3000 }, (_, i) => `docs/${i}.md`)), 3000).problems).toEqual([
      'GitHub lists at most 3000 files and this pull request reached that; split it',
    ]);
  });
});

describe('the entry script', () => {
  const run = (args: readonly string[], env: Record<string, string> = {}): { status: number | null; out: string } => {
    const r = spawnSync(process.execPath, ['scripts/ci/change-class.ts', ...args], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      env: { PATH: process.env['PATH'] ?? '', ...env },
    });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const inputs = (prBody: string | null, list: unknown, changed = 1): string[] => {
    const dir = mkdtempSync(join(tmpdir(), 'change-class-'));
    writeFileSync(join(dir, 'pull.json'), JSON.stringify({ body: prBody, changed_files: changed }));
    writeFileSync(join(dir, 'files.json'), JSON.stringify(list));
    return ['--pr', join(dir, 'pull.json'), '--files', join(dir, 'files.json')];
  };

  test.each(['push', 'workflow_dispatch', 'schedule'])('a %s event exits 0 and reads nothing', (event) => {
    expect(run(['--event', event]).status).toBe(0);
    expect(run([], { GITHUB_EVENT_NAME: event }).status).toBe(0);
  });

  test('a Significant pull request whose body says "N/A" exits 1, and never prints the body', () => {
    const r = run(['--event', 'pull_request', ...inputs(body('N/A', 'N/A :: secret-looking text'), [[{ filename: 'services/executor/a.ts' }]])]);
    expect(r.status).toBe(1);
    expect(r.out).toContain('the "Rollback plan" section is only "N/A"');
    expect(r.out).not.toContain('secret-looking');
  });

  test('a filled Significant body, a null Standard body and a paged list all exit 0', () => {
    expect(run(['--event', 'pull_request', ...inputs(FILLED, [[{ filename: 'uv.lock' }]])]).status).toBe(0);
    expect(run(['--event', 'pull_request', ...inputs(null, [[{ filename: 'docs/a.md' }], [{ filename: 'docs/b.md' }]], 2)]).status).toBe(0);
  });

  test('a rename out of packages/core is judged at its old path', () => {
    const r = run(['--event', 'pull_request', ...inputs('', [{ filename: 'docs/m.ts', previous_filename: 'packages/core/m.ts' }])]);
    expect(r.status).toBe(1);
    expect(r.out).toContain('"packages/core/m.ts"');
  });

  test.each(['pull_request_target', 'merge_group', 'issue_comment'])('a %s event is not judged, so it fails', (event) => {
    const r = run(['--event', event, ...inputs(FILLED, [[{ filename: 'docs/a.md' }]])]);
    expect(r.status).toBe(2);
    expect(r.out).toContain('is not one this check judges');
  });

  test('a pull request event with missing or unreadable inputs fails rather than passing', () => {
    expect(run(['--event', 'pull_request']).status).toBe(2);
    expect(run(['--event', 'pull_request', '--pr', '/nonexistent/pull.json', '--files', '/nonexistent/files.json']).status).toBe(2);
    expect(run(['--event', 'pull_request', ...inputs('x', [{ name: 'no filename' }])]).status).toBe(2);
    expect(run([]).status).toBe(2);
  });
});

describe('the change-class workflow', () => {
  const text = readRepoFile('.github/workflows/change-class.yml');
  const doc = parseWorkflow(text);
  const jobs = doc['jobs'] as Record<string, Record<string, unknown>>;
  const job = jobs['change-class'] ?? {};
  const steps = (job['steps'] ?? []) as Record<string, unknown>[];

  test('runs on pull requests only, including body edits', () => {
    expect(triggersOf(doc)).toEqual(['pull_request']);
    const pr = (doc['on'] as Record<string, Record<string, unknown>>)['pull_request'] ?? {};
    expect(pr['types']).toEqual(['opened', 'edited', 'synchronize', 'reopened']);
  });

  test('holds the least permissions it needs and no secret but its own token', () => {
    expect(doc['permissions']).toEqual({ contents: 'read', 'pull-requests': 'read' });
    expect(job['permissions']).toBeUndefined();
    expect(text).not.toMatch(/secrets\s*[.[]/);
  });

  test('one job, change-class by id and name, on a GitHub-hosted runner with a time limit', () => {
    expect(Object.keys(jobs)).toEqual(['change-class']);
    expect(job['name']).toBe('change-class');
    expect(job['runs-on']).toBe('ubuntu-24.04');
    expect(typeof job['timeout-minutes']).toBe('number');
    expect(steps.every((s) => s['continue-on-error'] === undefined)).toBe(true);
  });

  test('expands nothing from the event but the pull request number, and no step reads the payload file', () => {
    const strings: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === 'string') strings.push(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v !== null && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(doc);
    const expressions = strings.flatMap((v) => [...v.matchAll(/\$\{\{([\s\S]*?)\}\}/g)].map((m) => (m[1] as string).trim()));
    expect(expressions.length).toBeGreaterThan(0);
    for (const e of expressions) {
      expect([e, ['github.token', 'github.event.pull_request.number', 'github.event.pull_request.number || github.ref'].includes(e)]).toEqual([e, true]);
    }
    for (const v of strings) expect([v, /GITHUB_EVENT_PATH|github\.event\b(?!\.pull_request\.number)/.test(v)]).toEqual([v, false]);
  });

  describe('the check step, run as the runner runs it, against a stub gh', () => {
    const step = steps.find((st) => String(st['run'] ?? '').includes('scripts/ci/change-class.ts'));
    const script = String(step?.['run'] ?? '');

    const runStep = (prBody: string, list: unknown, prNumber = '7'): { status: number | null; out: string; calls: string } => {
      const dir = mkdtempSync(join(tmpdir(), 'change-class-step-'));
      const bin = join(dir, 'bin');
      const temp = join(dir, 'runner-temp');
      mkdirSync(bin);
      mkdirSync(temp);
      writeFileSync(join(dir, 'pull.json'), JSON.stringify({ body: prBody, changed_files: 1 }));
      writeFileSync(join(dir, 'files.json'), JSON.stringify(list));
      // The stub answers exactly the two requests the step should make, and refuses any other.
      writeFileSync(
        join(bin, 'gh'),
        [
          '#!/bin/sh',
          `printf '%s\\n' "$*" >> '${dir}/calls'`,
          `if [ "$*" = "api repos/o/r/pulls/7" ]; then cat '${dir}/pull.json'; exit 0; fi`,
          `if [ "$*" = "api --paginate --slurp repos/o/r/pulls/7/files?per_page=100" ]; then cat '${dir}/files.json'; exit 0; fi`,
          'echo "gh stub: unexpected request" >&2',
          'exit 3',
          '',
        ].join('\n'),
        { mode: 0o755 },
      );
      const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        env: {
          PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`,
          GITHUB_REPOSITORY: 'o/r',
          GITHUB_EVENT_NAME: 'pull_request',
          PR_NUMBER: prNumber,
          RUNNER_TEMP: temp,
          GH_TOKEN: 'unused',
        },
      });
      const calls = existsSync(join(dir, 'calls')) ? readFileSync(join(dir, 'calls'), 'utf8') : '';
      return { status: r.status, out: `${r.stdout}${r.stderr}`, calls };
    };

    test('the step exists and is a bash script', () => {
      expect(step?.['shell']).toBe('bash');
      expect(script).toContain('set -euo pipefail');
    });

    test('a filled Significant body passes, after reading the pull request and every page of its files', () => {
      const r = runStep(FILLED, [[{ filename: 'services/executor/a.ts' }]]);
      expect([r.status, r.calls]).toEqual([0, 'api repos/o/r/pulls/7\napi --paginate --slurp repos/o/r/pulls/7/files?per_page=100\n']);
    });

    test('a Significant body that says "N/A" fails', () => {
      const r = runStep(body('N/A', 'N/A'), [[{ filename: 'services/executor/a.ts' }]]);
      expect(r.status).toBe(1);
      expect(r.out).toContain('the "Rollback plan" section is only "N/A"');
    });

    test('a failed request fails the step rather than judging nothing', () => {
      expect(runStep(FILLED, [[{ filename: 'docs/a.md' }]], '8').status).not.toBe(0);
    });
  });

  test('ci.yml carries no edited trigger, so a body edit never cancels CI', () => {
    const ci = parseWorkflow(readRepoFile('.github/workflows/ci.yml'));
    const pr = (ci['on'] as Record<string, unknown>)['pull_request'];
    const types = pr !== null && typeof pr === 'object' ? (pr as Record<string, unknown>)['types'] : undefined;
    expect(Array.isArray(types) ? types : []).not.toContain('edited');
  });
});
