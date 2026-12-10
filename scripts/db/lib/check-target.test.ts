// The target contract of the database checks: the database must fit its binding, and a
// check runs only where it cannot touch a production database.
import { markRefusal, parseTargetArgs, throwawayVerdict } from './check-target.ts';
import { runMarkerText } from './run-marker.ts';

const BASE = ['--host', '127.0.0.1', '--port', '5432', '--superuser', 'postgres', '--superuser-password-file', '/run/su'];
const TEST_PAPER = 'granivan_test_c_0123456789ab_paper';

test('a database that fits its binding is accepted, and defaults to granivan_<binding>', () => {
  expect(parseTargetArgs(['--binding', 'paper', ...BASE]).target.database).toBe('granivan_paper');
  expect(parseTargetArgs(['--binding', 'live', '--database', 'granivan_test_c_0123456789ab_live_w2', ...BASE]).target.database).toMatch(/_live_w2$/);
});

test.each([
  [['--binding', 'live', '--database', TEST_PAPER, ...BASE], /database=granivan_test_c_0123456789ab_paper binding=live/],
  [['--binding', 'live', '--database', 'granivan_paper', ...BASE], /binding=live/],
  [['--binding', 'paper', '--database', 'postgres', ...BASE], /database=postgres/],
  [['--binding', 'shadow', ...BASE], /--binding must be paper or live/],
  [['--binding', 'paper', '--password', 'x', ...BASE], /never an argument/],
])('%j is refused before any connection', (argv, message) => {
  expect(() => parseTargetArgs(argv)).toThrow(/^MIGRATION_CHECK_TARGET_INVALID/);
  expect(() => parseTargetArgs(argv)).toThrow(message);
});

test('the throwaway gate: a marked test database, or granivan_<b> on a marked cluster', () => {
  const marker = runMarkerText('0123456789ab', 'scratch', '2026-12-10T12:00:00.000000Z');
  expect(throwawayVerdict({ database: TEST_PAPER, binding: 'paper', comment: marker, clusterMarked: false })).toBeNull();
  expect(throwawayVerdict({ database: 'granivan_paper', binding: 'paper', comment: null, clusterMarked: true })).toBeNull();
  expect(throwawayVerdict({ database: 'granivan_paper', binding: 'paper', comment: marker, clusterMarked: false })).toMatch(/not marked throwaway/);
  expect(throwawayVerdict({ database: TEST_PAPER, binding: 'paper', comment: null, clusterMarked: true })).toMatch(/no harness run marker/);
  expect(throwawayVerdict({ database: TEST_PAPER, binding: 'paper', comment: 'not json', clusterMarked: true })).toMatch(/no harness run marker/);
});

test('a cluster that holds any database but the maintenance ones is never marked', () => {
  expect(markRefusal(['postgres', 'template0', 'template1'])).toBeNull();
  expect(markRefusal(['postgres', 'template0', 'template1', 'granivan_paper', 'granivan_live'])).toBe('the cluster holds granivan_paper, granivan_live');
});
