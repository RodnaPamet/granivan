// The orchestrator runs every step in order, for both bindings and both builds, carries
// on after an independent failure so one run reports every finding, and marks what a
// failed migrate or base build makes meaningless as not run.
import { planRuns, runPlan, type Step } from './safety-plan.ts';

async function run(answer: (s: Step) => number) {
  const seen: Step[] = [];
  const report = await runPlan(planRuns(), async (s) => {
    seen.push(s);
    return { exit: answer(s), output: '' };
  });
  return { seen, report, verdict: (id: string) => report.rows.find((r) => r.id === id)?.verdict };
}

test('all pass: every step runs once, in plan order', async () => {
  const { seen, report } = await run(() => 0);
  expect(seen).toEqual(planRuns());
  expect(report.ok).toBe(true);
  expect(seen.map((s) => s.id)).toEqual([
    'unedited',
    'base-tree',
    'upgraded paper: migrate base',
    'upgraded paper: base history',
    'upgraded paper: migrate head',
    'upgraded paper: history',
    'upgraded paper: schema drift',
    'upgraded live: migrate base',
    'upgraded live: base history',
    'upgraded live: migrate head',
    'upgraded live: history',
    'upgraded live: schema drift',
    'fresh paper: create',
    'fresh paper: migrate head',
    'fresh paper: history',
    'fresh paper: schema drift',
    'fresh paper: drop',
    'fresh live: create',
    'fresh live: migrate head',
    'fresh live: history',
    'fresh live: schema drift',
    'fresh live: drop',
    'client fresh',
  ]);
});

test('a finding in one check does not stop the others', async () => {
  const { report, verdict } = await run((s) => (s.id === 'upgraded paper: schema drift' ? 1 : 0));
  expect(report.ok).toBe(false);
  expect(verdict('upgraded paper: schema drift')).toBe('fail');
  expect(report.rows.filter((r) => r.verdict === 'not run')).toEqual([]);
});

test('a migrate that stops on a failing file fails the run, and that build\'s later checks are not run', async () => {
  const { report, verdict } = await run((s) => (s.id === 'fresh live: migrate head' ? 2 : 0));
  expect(report.ok).toBe(false);
  expect([verdict('fresh live: history'), verdict('fresh live: schema drift'), verdict('fresh live: drop')]).toEqual(['not run', 'not run', 'pass']);
  expect(verdict('fresh paper: schema drift')).toBe('pass');
  expect(verdict('upgraded live: schema drift')).toBe('pass');
});

test('a base build that did not read the base\'s files stops that binding\'s upgraded checks', async () => {
  const { verdict } = await run((s) => (s.id === 'upgraded paper: base history' ? 1 : 0));
  expect([verdict('upgraded paper: migrate head'), verdict('upgraded paper: history'), verdict('upgraded paper: schema drift')]).toEqual([
    'not run',
    'not run',
    'not run',
  ]);
  expect(verdict('upgraded live: schema drift')).toBe('pass');
  expect(verdict('fresh paper: schema drift')).toBe('pass');
});

test('a runner that throws is a failure, not a pass', async () => {
  const report = await runPlan(planRuns(), async (s) => {
    if (s.kind === 'client-fresh') throw new Error('spawn failed');
    return { exit: 0, output: '' };
  });
  expect(report.ok).toBe(false);
  expect(report.rows.at(-1)).toEqual({ id: 'client fresh', verdict: 'fail', output: 'spawn failed' });
});
