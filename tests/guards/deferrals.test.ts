// A deferred check carries a date, and the guard fails once the date has passed.
import { DEFERRAL_MARKER, deferralProblems } from './lib/deferrals.ts';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { systemClock } from '../../packages/core/src/clock.ts';

const today = systemClock.now().utcDate().toString();

test('a deferral whose date has passed fails', () => {
  expect(deferralProblems('ci.yml', `# ${DEFERRAL_MARKER} 2027-01-01 the e2e job is advisory\n`, '2027-01-02')).toEqual([
    'ci.yml:1: the deferral ran out on 2027-01-01',
  ]);
});

test('a deferral with no parseable date fails', () => {
  expect(deferralProblems('ci.yml', `# ${DEFERRAL_MARKER} soon\n`, '2027-01-02')).toEqual(['ci.yml:1: deferral date "soon" is not YYYY-MM-DD']);
});

test('a deferral still in date passes', () => {
  expect(deferralProblems('ci.yml', `# ${DEFERRAL_MARKER} 2027-01-03\n`, '2027-01-02')).toEqual([]);
});

test('no deferral in the repository has run out', () => {
  const text = repoFiles().filter((f) => !/\.(png|jpg|ico|pdf|lock)$/.test(f) && f !== 'package-lock.json');
  expect(text.flatMap((f) => deferralProblems(f, readRepoFile(f), today))).toEqual([]);
});
