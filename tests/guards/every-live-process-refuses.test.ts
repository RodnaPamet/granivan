// G31, OD-90: every live process refuses LIVE_NOT_ENABLED before it reads any file, while
// LIVE_BINDING_ENABLED is false. The population is the registry, so a new live entry is
// covered without editing this test.
import { PROCESSES } from '../../packages/core/src/process-registry.ts';
import { runStart } from '../../packages/runtime/src/start.ts';
import { liveRefusalProblems, type StartFn } from './lib/live-start-refusal.ts';

const live = Object.values(PROCESSES).filter((e) => e.orderPath && e.binding === 'live');

test('every live registry entry', async () => {
  expect(live.map((e) => e.name).sort()).toEqual(['executor-live', 'validator-live', 'validator-review-live', 'worker-live']);
  expect(await liveRefusalProblems(runStart, live)).toEqual([]);
});

test('a planted start that reads the configuration before the brake is reported', async () => {
  const readsFirst: StartFn = async (o) => {
    o.readConfig?.('/nonexistent/c.yaml');
    return runStart(o);
  };
  const problems = await liveRefusalProblems(readsFirst, live.slice(0, 1));
  expect(problems).toEqual([`${live[0]?.name} read /nonexistent/c.yaml before refusing`]);
});

test('a planted start that does not refuse is reported', async () => {
  const lifted: StartFn = (o) => runStart({ ...o, brake: true });
  expect((await liveRefusalProblems(lifted, live.slice(0, 1)))[0]).toBe(`${live[0]?.name} did not refuse LIVE_NOT_ENABLED with 64`);
});
