// Step 0e item 6: JOB and SYSTEM actors have a null id; absence only narrows.
import { accountAllows, bindingAllows, makeActorContext, serviceContext } from './actor-context.ts';
import { lookupProcess } from './process-registry.ts';

const base = { zone: 'BRAIN' as const, binding: null, accountId: null };

test('JOB and SYSTEM refuse a non-null id; OPERATOR, DEVICE and SERVICE need one', () => {
  for (const t of ['JOB', 'SYSTEM'] as const) {
    expect(() => makeActorContext({ ...base, actorType: t, actorId: 'system' })).toThrow(/^CONFIG_REFUSED/);
    expect(makeActorContext({ ...base, actorType: t, actorId: null }).actorId).toBeNull();
  }
  for (const t of ['OPERATOR', 'DEVICE', 'SERVICE'] as const) {
    expect(() => makeActorContext({ ...base, actorType: t, actorId: null })).toThrow(/^CONFIG_REFUSED/);
    expect(() => makeActorContext({ ...base, actorType: t, actorId: '' })).toThrow(/^CONFIG_REFUSED/);
  }
});

test('a null binding or account allows nothing', () => {
  const ctx = makeActorContext({ ...base, actorType: 'JOB', actorId: null });
  expect([bindingAllows(ctx, 'paper'), bindingAllows(ctx, 'live')]).toEqual([false, false]);
  expect([accountAllows(ctx, null), accountAllows(ctx, 'a')]).toEqual([false, false]);
  const paper = makeActorContext({ ...base, actorType: 'SYSTEM', actorId: null, binding: 'paper', accountId: 'a' });
  expect([bindingAllows(paper, 'paper'), bindingAllows(paper, 'live'), accountAllows(paper, 'a'), accountAllows(paper, 'b')]).toEqual([true, false, true, false]);
});

test('serviceContext: the process name as id, its zone, its binding; desk has none', () => {
  const w = lookupProcess('worker-paper');
  const d = lookupProcess('desk');
  if (w === null || d === null) throw new Error('missing');
  expect(serviceContext(w)).toEqual({ actorType: 'SERVICE', actorId: 'worker-paper', zone: 'BRAIN', binding: 'paper', accountId: null });
  expect(serviceContext(d).binding).toBeNull();
});
