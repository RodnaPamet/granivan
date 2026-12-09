// A directory the roadmap binds by name has a CLAUDE.md that cites every G rule whose
// text in 02-architecture §11 names it, cites no rule §11 does not define, and links to
// the root CLAUDE.md, which holds the index (02-architecture §13.5: a new rule goes into
// the CLAUDE.md of the directory it binds).
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { NESTED_DIRECTORIES, globalRules, missingNestedProblems, nestedProblems, rulesNaming } from './lib/claude-md.ts';

const files = repoFiles();
const rules = globalRules(readRepoFile('docs/roadmap/02-architecture.md'));
const nested = files.filter((f) => f.endsWith('/CLAUDE.md'));
const dirOf = (file: string): string => file.slice(0, -'/CLAUDE.md'.length);
const executor = readRepoFile('services/executor/CLAUDE.md');

// The planted failures start from the real executor file and count only the problems a
// planted change adds, so each fails only when the check it names is broken.
const baseline = new Set(nestedProblems('services/executor', executor, rules));
const added = (text: string): string[] => nestedProblems('services/executor', text, rules).filter((p) => !baseline.has(p));

test('every directory the step names has a CLAUDE.md', () => {
  expect(missingNestedProblems(new Set(files))).toEqual([]);
  expect(NESTED_DIRECTORIES).toEqual(expect.arrayContaining(['services/executor', 'py/broker_alpaca', 'py/core']));
});

test('every nested CLAUDE.md git lists cites the rules of its directory and links to the root', () => {
  expect(nested.length).toBeGreaterThanOrEqual(NESTED_DIRECTORIES.length);
  for (const file of nested) expect([file, nestedProblems(dirOf(file), readRepoFile(file), rules)]).toEqual([file, []]);
});

test('the rules a directory must cite are read from the paths §11 writes, globs included', () => {
  expect(rulesNaming('services/executor', rules)).toEqual(['G42', 'G48', 'G51']);
  expect(rulesNaming('packages/core', rules)).toEqual(['G1', 'G42']);
  expect(rulesNaming('py/broker_ibkr', rules)).toEqual(['G42', 'G51']);
  expect(rulesNaming('apps/desk', rules)).toContain('G44');
  // A path is matched whole: packages/core does not bind packages/core-extra.
  expect(rulesNaming('packages/core-extra', rules)).toEqual([]);
  // A glob covers one level: py/broker_* binds py/broker_x and not py/broker_x/sub.
  expect(rulesNaming('py/broker_x/sub', rules)).toEqual([]);
});

test('a nested file that leaves out a rule naming its directory fails', () => {
  const planted = executor.replace('**G42.**', '**Soak.**');
  expect(planted).not.toBe(executor);
  expect(added(planted)).toEqual([
    'services/executor/CLAUDE.md does not cite G42, whose text in 02-architecture §11 names services/executor',
  ]);
});

test('a nested file that cites a rule §11 does not define fails', () => {
  expect(added(`${executor}\n- **G99.** Planted.\n`)).toEqual([
    'services/executor/CLAUDE.md cites G99, which 02-architecture §11 does not define',
  ]);
});

test('a nested file without a link to the root CLAUDE.md fails, and so does a link one level short', () => {
  const unlinked = executor.replace('[CLAUDE.md](../../CLAUDE.md)', 'CLAUDE.md');
  const short = executor.replace('[CLAUDE.md](../../CLAUDE.md)', '[CLAUDE.md](../CLAUDE.md)');
  for (const planted of [unlinked, short]) {
    expect(planted).not.toBe(executor);
    expect(added(planted)).toEqual([
      'services/executor/CLAUDE.md does not link to the root CLAUDE.md, which holds the index',
    ]);
  }
});

test('a missing nested CLAUDE.md fails', () => {
  const without = new Set(files.filter((f) => f !== 'py/core/CLAUDE.md'));
  const real = new Set(missingNestedProblems(new Set(files)));
  expect(missingNestedProblems(without).filter((p) => !real.has(p))).toEqual(['py/core has no CLAUDE.md naming the rules that bind it']);
});
