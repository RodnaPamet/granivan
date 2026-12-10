// Unit tests of the authority-grant guard's pure parts (Step 0c, item 5).
import { defaultGuardedRoles, securityDefinerViolations, type SecDefRow } from './authority-grants.ts';

const row = (over: Partial<SecDefRow> = {}): SecDefRow => ({
  schema: 'public',
  name: 'f',
  identityArgs: '',
  source: 'BEGIN INSERT INTO mandate VALUES (1); END',
  executors: ['worker'],
  ...over,
});
const entry = (writes: readonly string[]) => ({
  schema: 'public',
  name: 'f',
  identityArgs: '',
  reason: 'planted',
  executableBy: ['worker' as const],
  writesAuthorityTables: writes,
  readsBrokerAccountNumber: false as const,
});

test('the default guarded roles are the desk and worker groups and their LOGIN roles', () => {
  expect(defaultGuardedRoles('paper')).toEqual(['desk', 'worker', 'desk_paper', 'worker_paper']);
  expect(defaultGuardedRoles('live')).toEqual(['desk', 'worker', 'desk_live', 'worker_live']);
});

test('an unlisted SECURITY DEFINER function a guarded role may execute is one violation', () => {
  expect(securityDefinerViolations([row()], [])).toEqual([{ role: 'worker', table: '*', privilege: 'EXECUTE', fn: 'public.f()' }]);
});

test('a listed one whose source names an authority table it does not declare is one violation', () => {
  expect(securityDefinerViolations([row()], [entry([])])).toEqual([{ role: 'worker', table: 'mandate', privilege: 'EXECUTE', fn: 'public.f()' }]);
});

test('a listed one that declares the table, or one nobody guarded may execute, is none', () => {
  expect(securityDefinerViolations([row()], [entry(['mandate'])])).toEqual([]);
  expect(securityDefinerViolations([row({ executors: [] })], [])).toEqual([]);
});
