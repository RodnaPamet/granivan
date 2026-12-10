// G51: quarantine entries carry an issue link and at most 14 days, and never name a money-path test.
import { quarantineProblems } from './lib/quarantine.ts';
import { readRepoFile } from '../helpers/repo-files.ts';
import { systemClock } from '../../packages/core/src/clock.ts';

const today = systemClock.now().utcDate().toString();
const ISSUE = 'https://github.com/RodnaPamet/granivan/issues/7';
const entry = (over: Record<string, unknown>): Record<string, unknown> => ({
  name: 'apps/desk/src/x.test.ts::renders',
  issue: ISSUE,
  entered: '2027-01-01',
  expires: '2027-01-10',
  ...over,
});

test('the committed quarantine file is valid today', () => {
  expect(quarantineProblems(JSON.parse(readRepoFile('tests/quarantine.json')), today)).toEqual([]);
});

test('a valid entry passes', () => {
  expect(quarantineProblems({ entries: [entry({})] }, '2027-01-05')).toEqual([]);
});

test('an expired entry is refused', () => {
  expect(quarantineProblems({ entries: [entry({})] }, '2027-01-11')).toEqual(['apps/desk/src/x.test.ts::renders: expired on 2027-01-10']);
});

test('a missing issue link is refused', () => {
  expect(quarantineProblems({ entries: [entry({ issue: undefined })] }, '2027-01-05')).toEqual([
    'apps/desk/src/x.test.ts::renders: missing or invalid issue link',
  ]);
});

test('an expiry more than 14 days after entry is refused', () => {
  expect(quarantineProblems({ entries: [entry({ expires: '2027-01-16' })] }, '2027-01-05')).toEqual([
    'apps/desk/src/x.test.ts::renders: expires 15 days after entry; the limit is 14',
  ]);
});

test.each([
  'services/executor/src/send.test.ts::sends once',
  'services/validator/src/gate.test.ts::refuses',
  'packages/ledger/src/chain.test.ts::verifies',
  'py/broker_ibkr/tests/test_orders.py::test_place',
  'py/broker_alpaca/tests/test_orders.py::test_place',
])('a money-path test is never quarantined: %s', (name) => {
  expect(quarantineProblems({ entries: [entry({ name })] }, '2027-01-05')).toEqual([`${name}: a money-path test is never quarantined (G51); fix it first`]);
});

test('services/validator-review is not the money path', () => {
  expect(quarantineProblems({ entries: [entry({ name: 'services/validator-review/src/a.test.ts::b' })] }, '2027-01-05')).toEqual([]);
});
