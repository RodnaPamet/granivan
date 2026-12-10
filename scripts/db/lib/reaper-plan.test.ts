// The reaper drops a stale marked test database and keeps everything else, deciding the
// age by the server's clock only.
import { planReap, type DbRow } from './reaper.ts';
import { runMarkerText } from './run-marker.ts';

const NOW = '2026-12-10T12:00:00.000000Z';
const ago = (seconds: number) => new Date(Date.parse(NOW) - seconds * 1000).toISOString();
const row = (name: string, comment: string | null, connections = 0): DbRow => ({ name, comment, serverNow: NOW, connections });
const marker = (age: number) => runMarkerText('0123456789ab', 'clone', ago(age));

test('a stale marked test database is dropped; everything else is kept with its reason', () => {
  const plan = planReap([
    row('granivan_test_c_0123456789ab_paper_w1', marker(3 * 3600)),
    row('granivan_test_c_0123456789ab_paper_w2', marker(60)),
    row('granivan_test_nomarker', null),
    row('granivan_test_garbage', 'not json at all'),
    row('granivan_test_baddate', JSON.stringify({ format: 'granivan.test-db/1', runId: '0123456789ab', kind: 'clone', createdAt: 'yesterday' })),
    row('granivan_test_c_0123456789ab_live_w1', marker(3 * 3600), 1),
    row('granivan_paper', marker(3 * 3600)),
    row('granivan_live', marker(3 * 3600)),
    row('postgres', null),
  ]);
  expect(plan.drop).toEqual(['granivan_test_c_0123456789ab_paper_w1']);
  expect(Object.fromEntries(plan.keep.map((k) => [k.name, k.reason]))).toEqual({
    'granivan_test_c_0123456789ab_paper_w2': 'FRESH',
    granivan_test_nomarker: 'NO_MARKER',
    granivan_test_garbage: 'NO_MARKER',
    granivan_test_baddate: 'NO_MARKER',
    'granivan_test_c_0123456789ab_live_w1': 'IN_USE',
    granivan_paper: 'REAPER_NAME_REFUSED',
    granivan_live: 'REAPER_NAME_REFUSED',
    postgres: 'NOT_A_TEST_DATABASE',
  });
});

test('the boundary is two hours by the server clock: 7201 s is dropped, 7200 s kept', () => {
  expect(planReap([row('granivan_test_a', marker(7201))]).drop).toEqual(['granivan_test_a']);
  expect(planReap([row('granivan_test_a', marker(7200))]).drop).toEqual([]);
});
