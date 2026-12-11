// Step 0H-review. The mutation harness (scripts/ci/mutation-proof.ts) refuses a patch that
// does not land, a run that executed nothing and a survivor nobody wrote down; this guard
// proves each refusal on planted input, and then holds every committed spec under
// scripts/drills/phase-0/mutations/ to the real tree: each spec parses, each anchor
// matches its file exactly once, and each suite is a test file git lists. A source edit
// that moves an anchor fails here, in test-ts, instead of in the non-required drills run.
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { resolve } from 'node:path';
import { applyMutation, classify, parseSpec, readOutcome, runPasses, SpecError } from '../../scripts/ci/lib/mutation-proof.ts';
import { REPO_ROOT, repoFiles } from '../helpers/repo-files.ts';

const SPEC_DIR = 'scripts/drills/phase-0/mutations/';

describe('the harness refuses what it cannot prove (planted)', () => {
  const m = { label: 'planted', file: 'x.ts', find: 'a < b', replace: 'a <= b' };

  test('an anchor that matches zero or two times raises before any run', () => {
    expect(() => applyMutation('return 1;', m)).toThrow(/PATCH FAILED: the anchor matched 0 times/);
    expect(() => applyMutation('a < b; a < b;', m)).toThrow(/PATCH FAILED: the anchor matched 2 times/);
    expect(applyMutation('if (a < b) x();', m)).toBe('if (a <= b) x();');
  });

  test('a replacement with $ patterns is inserted literally', () => {
    expect(applyMutation('a < b', { ...m, replace: "'$&$1'" })).toBe("'$&$1'");
  });

  test('a run that executed nothing is RAN NOTHING, never KILLED or SURVIVED, and fails the run', () => {
    const nothing = readOutcome('jest', 'Test Suites: 1 failed, 1 total\nTests:       0 total\n', 1);
    expect(classify({}, nothing)).toBe('RAN NOTHING');
    expect(runPasses(['KILLED', 'RAN NOTHING'])).toBe(false);
    expect(classify({}, readOutcome('pytest', '5 deselected in 0.1s\n', 5))).toBe('RAN NOTHING');
  });

  test('a survivor fails the run unless it is written down as equivalent; an "equivalent" mutant that is killed fails too', () => {
    const green = readOutcome('jest', 'Test Suites: 1 passed, 1 total\nTests:       3 passed, 3 total\n', 0);
    const red = readOutcome('jest', 'Test Suites: 1 failed, 1 total\nTests:       1 failed, 2 passed, 3 total\n', 1);
    expect([classify({}, green), classify({}, red)]).toEqual(['SURVIVED', 'KILLED']);
    expect([classify({ equivalent: 'x' }, green), classify({ equivalent: 'x' }, red)]).toEqual(['EQUIVALENT', 'EQUIVALENT BUT KILLED']);
    expect([runPasses(['KILLED', 'EQUIVALENT']), runPasses(['SURVIVED']), runPasses(['EQUIVALENT BUT KILLED'])]).toEqual([true, false, false]);
  });

  test('tsc: silence is green, an error line is red, and a usage error is no verdict', () => {
    expect(readOutcome('tsc', '', 0)).toEqual({ ran: true, red: false, failed: 0 });
    expect(readOutcome('tsc', "a.ts(1,1): error TS2578: Unused '@ts-expect-error' directive.\n", 2)).toEqual({ ran: true, red: true, failed: 1 });
    expect(() => readOutcome('tsc', 'error TS5058: The specified path does not exist', 1)).toThrow(/usage/);
    expect(() => readOutcome('tsc', '', 2)).toThrow(/without an error TS line/);
  });

  test('a spec with an unknown key, a missing field, an empty reason or a duplicate label is refused', () => {
    const base = { title: 't', runner: 'jest', suites: ['a.test.ts'], mutations: [m] };
    expect(parseSpec(base, 'p').mutations).toHaveLength(1);
    for (const bad of [
      { ...base, extra: 1 },
      { ...base, runner: 'mocha' },
      { ...base, suites: [] },
      { ...base, mutations: [{ ...m, find: '' }] },
      { ...base, mutations: [{ ...m, replace: m.find }] },
      { ...base, mutations: [{ ...m, equivalent: 'too short' }] },
      { ...base, mutations: [m, m] },
    ]) {
      expect(() => parseSpec(bad, 'p')).toThrow(SpecError);
    }
  });
});

describe('the committed specs fit the real tree', () => {
  const files = repoFiles();
  const listed = new Set(files);
  const specs = files.filter((f) => f.startsWith(SPEC_DIR) && f.endsWith('.json'));

  test('there are specs', () => {
    expect(specs.length).toBeGreaterThan(0);
  });

  test.each(specs)('%s: parses, every anchor matches once, every suite is a listed test file', (specPath) => {
    const spec = parseSpec(JSON.parse(readFileSync(resolve(REPO_ROOT, specPath), 'utf8')), specPath);
    const problems: string[] = [];
    for (const mut of spec.mutations) {
      if (!listed.has(mut.file)) {
        problems.push(`${mut.label}: ${mut.file} is not a listed file`);
        continue;
      }
      try {
        applyMutation(readFileSync(resolve(REPO_ROOT, mut.file), 'utf8'), mut);
      } catch (e) {
        problems.push((e as Error).message);
      }
      for (const s of mut.suites ?? spec.suites) if (!listed.has(s)) problems.push(`${mut.label}: suite ${s} is not a listed file`);
    }
    expect(problems).toEqual([]);
  });
});

test('the drills workflow runs one mutations job per committed spec, and no other', () => {
  const wf = parse(readFileSync(resolve(REPO_ROOT, '.github/workflows/phase-0-drills.yml'), 'utf8')) as {
    jobs: { mutations: { strategy: { matrix: { spec: string[] } } } };
  };
  const listed = repoFiles()
    .filter((f) => f.startsWith(SPEC_DIR) && f.endsWith('.json'))
    .map((f) => f.slice(SPEC_DIR.length, -'.json'.length))
    .sort();
  expect([...wf.jobs.mutations.strategy.matrix.spec].sort()).toEqual(listed);
});
