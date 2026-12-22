// The root CLAUDE.md stays at or under 300 lines, and its G-rule index has exactly one
// row for every rule of 02-architecture §11, in that order, whose last cell names a
// test file, a lint rule turned on at "error", a CI job, or "not yet enforced, Step
// <id>" with a step that exists (02-architecture §13.5).
import plugin from '../../eslint-rules/index.js';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import {
  ROOT_CLAUDE_MD,
  capProblems,
  errorLintRules,
  globalRules,
  indexProblems,
  lineCount,
  stepIds,
  type IndexContext,
} from './lib/claude-md.ts';
import { parseWorkflow } from './lib/workflows.ts';

const files = repoFiles();
const architecture = readRepoFile('docs/roadmap/02-architecture.md');
const rules = globalRules(architecture);
const root = readRepoFile(ROOT_CLAUDE_MD);

const jobs = new Map<string, Set<string>>();
for (const f of files.filter((f) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f))) {
  const doc = parseWorkflow(readRepoFile(f));
  const ids = doc['jobs'] !== null && typeof doc['jobs'] === 'object' ? Object.keys(doc['jobs']) : [];
  jobs.set(f.slice('.github/workflows/'.length), new Set(ids));
}

const ctx: IndexContext = {
  ruleIds: [...rules.keys()],
  steps: stepIds(readRepoFile('docs/roadmap/05-step-index.md')),
  files: new Set(files),
  lintRules: errorLintRules(readRepoFile('eslint.config.mjs')),
  localRules: new Set(Object.keys(plugin.rules)),
  jobs,
};

/**
 * The problems a planted change adds to those of the real file. Each planted failure
 * starts from the real text, so it fails only when the check it names is broken: a
 * problem in the real file fails the real-file test once, not every planted test.
 */
const baseline = new Set(indexProblems(root, ctx));
const added = (md: string, c: IndexContext = ctx): string[] => indexProblems(md, c).filter((p) => !baseline.has(p));

/** The real root CLAUDE.md with one index row (the line starting "| <id> |") replaced. */
function withRow(id: string, replace: (row: string) => string): string {
  const lines = root.split('\n');
  const at = lines.findIndex((l) => l.startsWith(`| ${id} |`));
  if (at < 0) throw new Error(`the root CLAUDE.md has no row for ${id}`);
  const out = replace(lines[at] as string);
  return [...lines.slice(0, at), ...(out === '' ? [] : [out]), ...lines.slice(at + 1)].join('\n');
}

describe('what the guard reads', () => {
  test('02-architecture §11 defines G1 to G52, in order, each with its text', () => {
    expect([...rules.keys()]).toEqual(Array.from({ length: 52 }, (_, i) => `G${i + 1}`));
    expect(rules.get('G7')).toMatch(/^An UNKNOWN outcome is never retried/);
    // A rule whose text runs over several lines is read whole.
    expect(rules.get('G42')).toContain('`py/broker_alpaca`');
  });

  test('an architecture file without section 11 refuses to load', () => {
    expect(() => globalRules('# x\n## 10. Layout\n## 12. Next\n')).toThrow('no section 11');
  });

  test('step ids come from the Step column of the step index', () => {
    for (const id of ['0a2', '1b2', '0H-review', '10a0']) expect(ctx.steps.has(id)).toBe(true);
    expect(ctx.steps.has('99z')).toBe(false);
  });

  test('only rules set to "error" (or 2) count as turned on, wherever the rules object sits', () => {
    const config = `
      // 'commented/rule': 'error'
      export default [
        { rules: { 'a/error': 'error', 'a/two': 2, 'a/array': ['error', { x: 1 }], 'a/warn': 'warn', 'a/off': 'off', 'a/zero': 0 } },
        { files: ['x'], rules: { "b/quoted": ["error"], 'b/warn-array': ['warn'] } },
      ];`;
    expect([...errorLintRules(config)].sort()).toEqual(['a/array', 'a/error', 'a/two', 'b/quoted']);
  });
});

describe('the line cap', () => {
  test('the root CLAUDE.md is at or under 300 lines', () => {
    expect(capProblems(ROOT_CLAUDE_MD, root)).toEqual([]);
  });

  test('a final newline does not count as a line', () => {
    expect(lineCount('a\nb\n')).toBe(2);
    expect(lineCount('a\nb')).toBe(2);
    expect(lineCount('')).toBe(0);
  });

  test('300 lines pass and 301 lines fail', () => {
    const text = (n: number): string => `${Array.from({ length: n }, (_, i) => `line ${i + 1}`).join('\n')}\n`;
    expect(capProblems(ROOT_CLAUDE_MD, text(300))).toEqual([]);
    expect(capProblems(ROOT_CLAUDE_MD, text(301))).toEqual([
      'CLAUDE.md has 301 lines; the cap is 300. Move a rule into the CLAUDE.md of the directory it binds.',
    ]);
  });

  test('the real file padded to 301 lines fails', () => {
    const padded = `${root}${'\n'.repeat(301 - lineCount(root))}`;
    expect(lineCount(padded)).toBe(301);
    expect(capProblems(ROOT_CLAUDE_MD, padded)).toHaveLength(1);
  });
});

describe('the index', () => {
  test('every rule has exactly one row, in order, and every row names something that exists', () => {
    expect(indexProblems(root, ctx)).toEqual([]);
  });

  test('a missing row fails', () => {
    expect(added(withRow('G7', () => ''))).toEqual(['G7 is not in the index']);
  });

  test('a duplicate row fails', () => {
    expect(added(withRow('G7', (row) => `${row}\n${row}`))).toEqual(['G7 appears 2 times in the index']);
  });

  test('a row for a rule §11 does not define fails', () => {
    expect(added(withRow('G52', (row) => `${row}\n| G53 | Planted. | not yet enforced, Step 0a2 |`))).toEqual([
      'G53 is in the index but is not a rule of 02-architecture §11',
    ]);
  });

  test('rows out of §11 order fail', () => {
    const g2 = root.split('\n').find((l) => l.startsWith('| G2 |')) as string;
    const swapped = withRow('G3', (row) => `${row}\n${g2}`);
    const moved = swapped.replace(`${g2}\n`, '');
    expect(added(moved)).toEqual(['the index rows are not in the order of 02-architecture §11']);
  });

  test('a test file that does not exist fails', () => {
    const md = withRow('G32', (row) => row.replace('runners-are-github-hosted', 'runners-are-planted'));
    expect(added(md)).toEqual(['G32: `tests/guards/runners-are-planted.test.ts` is not a file git lists']);
  });

  test('a file that is not a test fails', () => {
    const md = withRow('G32', (row) => row.replace('`tests/guards/runners-are-github-hosted.test.ts`', '`package.json`'));
    expect(added(md)).toEqual(['G32: `package.json` is not a test file; name a test, a lint rule or a CI job']);
  });

  test('a lint rule that is not turned on at "error" fails', () => {
    const md = withRow('G7', (row) => row.replace('lint `local/no-retrying-http`', 'lint `no-alert`'));
    expect(added(md)).toEqual(['G7: lint `no-alert` is not turned on at "error" in eslint.config.mjs']);
  });

  test('the G7 lint rule set to "off" in eslint.config.mjs fails the G7 row', () => {
    const config = readRepoFile('eslint.config.mjs').replace("'local/no-retrying-http': 'error'", "'local/no-retrying-http': 'off'");
    const off = { ...ctx, lintRules: errorLintRules(config) };
    expect(added(root, off)).toEqual(['G7: lint `local/no-retrying-http` is not turned on at "error" in eslint.config.mjs']);
  });

  test('a local rule the plugin does not register fails', () => {
    const planted = { ...ctx, localRules: new Set<string>() };
    expect(added(root, planted)).toEqual([
      'G1: lint `local/no-float-money` is not a rule of eslint-rules/index.js',
      'G1: lint `local/single-import-seam` is not a rule of eslint-rules/index.js',
      'G3: lint `local/no-wall-clock` is not a rule of eslint-rules/index.js',
      'G7: lint `local/no-retrying-http` is not a rule of eslint-rules/index.js',
      'G44: lint `local/desk-pages-import-no-database` is not a rule of eslint-rules/index.js',
      'G48: lint `local/single-import-seam` is not a rule of eslint-rules/index.js',
    ]);
  });

  test('a CI job that does not exist fails, and so does a workflow that does not', () => {
    expect(added(withRow('G50', (row) => row.replace('ci-wall-time.yml:wall-time', 'ci-wall-time.yml:planted')))).toEqual([
      'G50: job `ci-wall-time.yml:planted`: .github/workflows/ci-wall-time.yml has no job "planted"',
    ]);
    expect(added(withRow('G50', (row) => row.replace('ci-wall-time.yml:wall-time', 'planted.yml:wall-time')))).toEqual([
      'G50: job `planted.yml:wall-time`: .github/workflows/planted.yml is not a workflow git lists',
    ]);
    expect(added(withRow('G50', (row) => row.replace('ci-wall-time.yml:wall-time', 'wall-time')))).toEqual([
      'G50: job `wall-time` is not written as <workflow file>:<job id>',
    ]);
  });

  test('a step that is not in the step index fails, whether or not it is shaped like a step id', () => {
    // 0b9 has the shape of a step id and is not in the index; 99z has neither.
    expect(ctx.steps.has('0b9')).toBe(false);
    for (const step of ['0b9', '99z']) {
      expect(added(withRow('G4', (row) => row.replace('Step 11a', `Step ${step}`)))).toEqual([
        `G4: Step ${step} is not a step of docs/roadmap/05-step-index.md`,
      ]);
    }
  });

  test('"not yet enforced" with no step fails', () => {
    expect(added(withRow('G4', (row) => row.replace('not yet enforced, Step 11a', 'not yet enforced')))).toEqual([
      'G4: "not yet enforced" must be followed by ", Step <id>" naming the step that will enforce it',
    ]);
  });

  test('a row that names nothing fails', () => {
    expect(added(withRow('G4', (row) => row.replace('not yet enforced, Step 11a', 'a later step')))).toEqual([
      'G4: names no test, lint rule or CI job, and no "not yet enforced, Step <id>"',
    ]);
  });

  test('"held by review" is allowed only for a rule no file can show', () => {
    expect(added(withRow('G35', () => '| G35 | Planted. | held by review, no guard |'))).toEqual([
      'G35: only G34 may say "held by review, no guard"; name a test, a lint rule, a CI job or a step',
      'G35: names no test, lint rule or CI job, and no "not yet enforced, Step <id>"',
    ]);
  });

  test('a row without three cells, or with an empty rule, fails', () => {
    expect(added(withRow('G2', () => '| G2 | not yet enforced, Step 0b2 |'))).toEqual([
      'G2: a row has 2 cells; it needs three: id, the rule in one line, what enforces it',
    ]);
    expect(added(withRow('G2', () => '| G2 |  | not yet enforced, Step 0b2 |'))).toEqual(['G2: the rule cell is empty']);
  });

  test('a file without the index heading fails', () => {
    expect(added(root.replace('## G-rule index', '## Rules'))).toEqual(['CLAUDE.md has no "## G-rule index" section']);
  });

  test('a row outside the index section does not count towards "exactly once"', () => {
    const g7 = root.split('\n').find((l) => l.startsWith('| G7 |')) as string;
    const before = root.replace('## Skills', `## Example\n\n${g7}\n\n## Skills`);
    const after = `${root.trimEnd()}\n\n## Example\n\n${g7}\n`;
    expect(added(before)).toEqual([]);
    expect(added(after)).toEqual([]);
    // The same row inside the index is a duplicate.
    expect(added(`${root.trimEnd()}\n${g7}\n`)).toEqual(['G7 appears 2 times in the index']);
  });
});
