// The harness's connection budget (Step 0c, item 8) and its database names.
import { cloneName, connectionBudgetProblem, scratchName, templateName } from './test-databases.ts';
import { isTestDatabaseName } from '../../../packages/db/src/roles.ts';

test('the budget subtracts the reserved connections', () => {
  const s = { maxConnections: 100, superuserReserved: 3, reserved: 0 };
  expect(connectionBudgetProblem(4, s)).toBeNull(); // (4 + 2) * 6 + 4 = 40 <= 97
  expect(connectionBudgetProblem(15, s)).toMatch(/^HARNESS_CONNECTION_BUDGET_EXCEEDED: 15 workers need up to 106/);
  expect(connectionBudgetProblem(13, { ...s, reserved: 10 })).toMatch(/server has 87/);
});

test('every harness name is one the binding check of the migrations admits', () => {
  const run = '0123456789ab';
  for (const b of ['paper', 'live'] as const) {
    for (const n of [templateName(run, b), cloneName(run, b, 12), scratchName(run, b)]) {
      expect([n, isTestDatabaseName(n, b)]).toEqual([n, true]);
      expect(n.length).toBeLessThanOrEqual(63);
    }
  }
  expect(isTestDatabaseName(cloneName(run, 'paper', 1), 'live')).toBe(false);
});
