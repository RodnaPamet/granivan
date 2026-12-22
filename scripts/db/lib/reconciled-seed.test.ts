// The dev stack's reconciled-records seed (Step 1c item 1): the recorded day's account and
// positions become a schema-valid reconciled body with no account reference and no working
// order; a day out of shape is refused; the insert names the paper account by its alias.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseJson } from '../../../packages/core/src/json-parse.ts';
import { REPO_ROOT } from '../../../tests/helpers/repo-files.ts';
import { appendReconciledState, parseReconciledSeedArgs, reconciledBodyFromDay, type Queryable } from './reconciled-seed.ts';

const DAY = parseJson(readFileSync(path.join(REPO_ROOT, 'deploy/dev/days/2026-12-14.json'), 'utf8')) as Record<string, unknown>;

test("the recorded day's account and positions form the body, without the account reference", () => {
  const body = parseJson(reconciledBodyFromDay(DAY, 'ibkr')) as Record<string, unknown>;
  expect(body['broker_as_of']).toBe('2026-12-14T14:00:00.000000Z');
  expect((body['positions'] as unknown[]).length).toBe(2);
  expect(body['open_orders']).toEqual([]);
  expect(JSON.stringify(body)).not.toContain('account_ref');
  expect(JSON.stringify(body)).not.toContain('paper-dev-1');
});

test('a day out of shape is refused', () => {
  expect(() => reconciledBodyFromDay({ ...DAY, seed: null }, 'ibkr')).toThrow('RECONCILED_SEED_DAY_INVALID');
  const seed = DAY['seed'] as Record<string, unknown>;
  expect(() => reconciledBodyFromDay({ ...DAY, seed: { ...seed, account: { ...(seed['account'] as object), cash: null } } }, 'ibkr')).toThrow('RECONCILED_SEED_DAY_INVALID');
});

test('the insert finds the paper account by alias, and refuses when none', async () => {
  const seen: unknown[][] = [];
  const db = (rows: Record<string, unknown>[]): Queryable => ({ query: (_t, v) => (seen.push(v ?? []), Promise.resolve({ rows })) });
  expect(await appendReconciledState(db([{ account_id: 'acc' }]), 'paper-main', 's', '{}')).toBe('acc');
  expect(seen).toEqual([['paper-main'], ['s', 'acc', '{}']]);
  await expect(appendReconciledState(db([]), 'paper-main', 's', '{}')).rejects.toThrow('RECONCILED_SEED_NO_ACCOUNT');
});

test('no password is ever an argument', () => {
  expect(() => parseReconciledSeedArgs(['--password', 'x'])).toThrow('a password or URL is never an argument');
  expect(parseReconciledSeedArgs(['--host', 'h', '--port', '5432', '--secrets-dir', '/s', '--alias', 'paper-main', '--day-file', '/d.json']).executorPasswordFile).toBe('/s/db-executor-paper');
});
