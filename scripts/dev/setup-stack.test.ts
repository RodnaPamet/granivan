// Step 1a2: the dev stack's setup gives each zone service its own database password file and
// nothing else (G28); no service gets the migrator's.
import { DEV_PROCESSES, devSecretFiles } from './setup-stack.ts';

test('the dev stack runs desk and every paper process, and no live one', () => {
  expect(DEV_PROCESSES.map((e) => e.name).sort()).toEqual(['desk', 'executor-paper', 'validator-paper', 'validator-review-paper', 'worker-paper']);
});

test('each gets its own paper database password file only', () => {
  expect(Object.fromEntries(DEV_PROCESSES.map((e) => [e.name, devSecretFiles(e)]))).toEqual({
    desk: ['db-desk-paper'],
    'executor-paper': ['db-executor-paper'],
    'validator-paper': ['db-validator-paper'],
    'validator-review-paper': ['db-validator_review-paper'],
    'worker-paper': ['db-worker-paper'],
  });
  expect(DEV_PROCESSES.flatMap(devSecretFiles).some((n) => n.includes('migrator'))).toBe(false);
});
