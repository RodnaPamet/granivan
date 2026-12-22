// Step 1a2: the dev stack's setup gives each zone service its own database password file and
// nothing else (G28); no service gets the migrator's.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '../../tests/helpers/repo-files.ts';
import { DEV_ACCOUNT_ALIAS, DEV_PROCESSES, devAccountNumber, devSecretFiles } from './setup-stack.ts';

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

// Step 1c: the dev account and its reconciled records.
test('the dev account number is drawn fresh, in the shape of a paper account number, never a fixed one', () => {
  expect(devAccountNumber(() => 3)).toBe('DU' + '3333333');
  expect(devAccountNumber()).toMatch(/^DU[0-9]{7}$/);
});

test("the dev account's alias is the one the worker's dev configuration reads", () => {
  const yaml = readFileSync(path.join(REPO_ROOT, 'deploy/config/dev/worker-paper.yaml'), 'utf8');
  expect(yaml).toContain(`account_alias: "${DEV_ACCOUNT_ALIAS}"`);
});
