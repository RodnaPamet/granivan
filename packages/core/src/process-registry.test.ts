// Step 0e items 2 and 5: nine processes; an order-path process's binding is the last token
// of its name, its role is <base>_<binding>, and its secret names end in its binding.
import { tokensOf } from './binding-token.ts';
import { databasePasswordDecl, declaredSecrets, lookupProcess, PROCESSES, roleOf, roleOfDesk, secretNameProblems } from './process-registry.ts';

test('nine entries: desk and four order-path kinds per binding', () => {
  expect(Object.keys(PROCESSES).sort()).toEqual([
    'desk', 'executor-live', 'executor-paper', 'validator-live', 'validator-paper',
    'validator-review-live', 'validator-review-paper', 'worker-live', 'worker-paper',
  ]);
});

test.each(Object.values(PROCESSES).filter((p) => p.orderPath).map((p) => [p.name, p] as const))('%s', (_n, p) => {
  if (!p.orderPath) throw new Error('unreachable');
  expect(tokensOf(p.name).at(-1)).toBe(p.binding);
  expect(roleOf(p)).toBe(`${p.roleBase}_${p.binding}`);
  expect(databasePasswordDecl(p)).toEqual({ name: `db-${p.roleBase}-${p.binding}`, kind: 'db-password', policy: 'start-required', binding: p.binding });
  expect(secretNameProblems(p)).toEqual([]);
  for (const s of p.secrets) expect(s.binding).toBe(p.binding);
});

test('desk: one process, both connections, the live password not read at start, no key', () => {
  const d = lookupProcess('desk');
  if (d === null || d.orderPath) throw new Error('desk is missing');
  expect(d.connections.paper).toEqual({ name: 'db-desk-paper', kind: 'db-password', policy: 'start-required', binding: 'paper' });
  expect(d.connections.live.policy).toBe('live-connection');
  expect(declaredSecrets(d).every((s) => s.kind === 'db-password')).toBe(true);
  expect([roleOfDesk('paper'), roleOfDesk('live')]).toEqual(['desk_paper', 'desk_live']);
});

test('lookupProcess refuses unknown and prototype names', () => {
  expect(lookupProcess('worker')).toBeNull();
  expect(lookupProcess('toString')).toBeNull();
  expect(lookupProcess('desk-paper')).toBeNull();
});
