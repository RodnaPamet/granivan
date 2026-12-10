// The client factory's options are all required and validated (G12: a missing limit
// refuses; nothing falls back to a value in code).
import { parseDbClientOptions, type DbClientOptions, type Tx } from './client.ts';
import { OwnerCommandRepository } from './repositories/owner-command.ts';

const valid: DbClientOptions = {
  host: '127.0.0.1',
  port: 5432,
  database: 'granivan_paper',
  role: 'desk_paper',
  passwordFile: '/run/secrets/db-desk-paper',
  binding: 'paper',
  applicationName: 'desk',
  poolSize: 4,
  connectTimeoutMs: 5000,
  lockWaitTimeoutMs: 2000,
  transactionTimeoutMs: 10_000,
};

const without = (key: keyof DbClientOptions) => Object.fromEntries(Object.entries(valid).filter(([k]) => k !== key));

test('a full valid object is accepted unchanged', () => {
  expect(parseDbClientOptions(valid)).toEqual(valid);
  expect(parseDbClientOptions({ ...valid, database: 'granivan_test_c_0123456789ab_paper_w3' }).database).toBe(
    'granivan_test_c_0123456789ab_paper_w3',
  );
});

test.each(Object.keys(valid) as (keyof DbClientOptions)[])('a missing %s is refused by name', (key) => {
  expect(() => parseDbClientOptions(without(key))).toThrow(new RegExp(`^DB_CLIENT_CONFIG_INVALID: ${key} is required`));
});

test.each([
  [{ role: 'desk_live' }, /role must be a LOGIN role <base>_paper/],
  [{ role: 'migrator_paper' }, /role must not be a migrator/],
  [{ database: 'granivan_live' }, /database must be granivan_paper/],
  [{ database: 'postgres' }, /database must be granivan_paper/],
  [{ database: 'granivan_test_c_0123456789ab_live_w1' }, /database must be granivan_paper/],
  [{ lockWaitTimeoutMs: 10_000 }, /lockWaitTimeoutMs must be below transactionTimeoutMs/],
  [{ poolSize: 0 }, /poolSize must be an integer from 1 to 32/],
  [{ poolSize: 1.5 }, /poolSize must be an integer/],
  [{ port: 70000 }, /port must be an integer/],
  [{ connectTimeoutMs: 99 }, /connectTimeoutMs must be an integer/],
  [{ transactionTimeoutMs: 300_001 }, /transactionTimeoutMs must be an integer/],
  [{ binding: 'shadow' }, /binding must be paper or live/],
  [{ applicationName: 'Desk App' }, /applicationName must match/],
  [{ url: 'postgres://x' }, /url is not an option/],
])('%j is refused', (patch, message) => {
  expect(() => parseDbClientOptions({ ...valid, ...patch })).toThrow(message);
});

test('a repository write takes only a Tx, never the root client (type test)', () => {
  const notATx = {} as unknown as { $executeRaw: unknown };
  // @ts-expect-error: only DbClient.transaction makes a Tx, so a side write is on the caller's transaction.
  const call = () => OwnerCommandRepository.append(notATx, { commandId: 'x', accountId: null, body: {}, assertion: null });
  expect(typeof call).toBe('function');
  const tx = undefined as unknown as Tx;
  expect(tx).toBeUndefined();
});
