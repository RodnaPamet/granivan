// The registry and the configuration agree (Step 0f, spec 2.3.2): every job class has a policy
// key in the worker configuration (`_` for `-`) and every key names a class; every registry
// entry is keyed by its own name.
import { WORKER_JOB_CLASS_KEYS } from '@granivan/runtime';
import { JOB_CLASSES, JOB_HANDLER_REGISTRY } from './job-classes.ts';

test('the worker configuration keys are exactly the job classes', () => {
  expect(WORKER_JOB_CLASS_KEYS.map((k) => k.replaceAll('_', '-')).sort()).toEqual([...JOB_CLASSES].sort());
});

test('each registry entry is keyed by its own name, and the registry holds exactly the classes', () => {
  expect(Object.keys(JOB_HANDLER_REGISTRY).sort()).toEqual([...JOB_CLASSES].sort());
  for (const [k, def] of Object.entries(JOB_HANDLER_REGISTRY)) expect(def.name).toBe(k);
});

test('a class name fits the claim table and the heartbeat table (^[a-z][a-z0-9-]{0,62}$)', () => {
  for (const c of JOB_CLASSES) expect(c).toMatch(/^[a-z][a-z0-9-]{0,62}$/);
});
