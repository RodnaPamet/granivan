// G31, OD-90: every live process refuses LIVE_NOT_ENABLED before it reads any file, while
// LIVE_BINDING_ENABLED is false. The population is the registry, so a new live entry is
// covered without editing this test. The Python broker services (Step 1b) have a registry
// of their own (granivan_core.broker_services): each live entry's module is started as a
// child and must exit 64, and every py/broker_* package with a __main__ (the fake aside) is
// in that registry.
import { PROCESSES } from '../../packages/core/src/process-registry.ts';
import { runStart } from '../../packages/runtime/src/start.ts';
import { repoFiles } from '../helpers/repo-files.ts';
import { liveRefusalProblems, pythonBrokerServices, pythonRefusalProblem, type StartFn } from './lib/live-start-refusal.ts';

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

describe('the Python broker services', () => {
  const PYTHON_START_MS = 60_000;

  test('every live entry refuses LIVE_NOT_ENABLED with 64 before it reads a file', async () => {
    const services = await pythonBrokerServices();
    const liveOnes = services.filter((s) => s.binding === 'live');
    expect(liveOnes.map((s) => s.name)).toEqual(['alpaca-read-live', 'ibkr-read-live', 'ibkr-orders-live']);
    const problems = await Promise.all(liveOnes.map((s) => pythonRefusalProblem(s.module, s.name, PYTHON_START_MS)));
    expect(problems.filter((p) => p !== null)).toEqual([]);
  }, 120_000);

  test('every py/broker_* package with a __main__ is registered, the fake aside', async () => {
    const mains = repoFiles()
      .map((f) => /^py\/broker_[a-z0-9_]+\/src\/(granivan_broker_[a-z0-9_]+)\/__main__\.py$/.exec(f)?.[1])
      .filter((m): m is string => m !== undefined && m !== 'granivan_broker_fake');
    const registered = new Set((await pythonBrokerServices()).map((s) => s.module));
    expect(mains).toContain('granivan_broker_alpaca');
    expect(mains).toContain('granivan_broker_ibkr');
    expect(mains.filter((m) => !registered.has(m))).toEqual([]);
  }, 120_000);

  test('a planted module that does not refuse is reported', async () => {
    // The registry module prints the registry and exits 0: a main without the brake.
    expect(await pythonRefusalProblem('granivan_core.broker_services', 'alpaca-read-live', PYTHON_START_MS)).toBe(
      'granivan_core.broker_services alpaca-read-live: exited 0, not 64',
    );
  }, 120_000);
});
