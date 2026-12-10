// OD-54, G41: paper and live never mix. A LOGIN role of one binding cannot connect to the
// other binding's database (no CONNECT), and a group role cannot log in at all.
import { connectAs, realDatabase, testDatabase } from '../helpers/db/harness.ts';
import { refusalOf } from '../helpers/db/refusal.ts';

jest.setTimeout(30_000);

test('worker_paper connecting to granivan_live and to the live clone is refused (42501)', async () => {
  for (const db of [realDatabase('live'), testDatabase('live')]) {
    const r = await refusalOf(connectAs('worker', 'paper', db));
    expect([db.name, r.sqlstate]).toEqual([db.name, '42501']);
    expect(r.message).toMatch(/permission denied for database/);
  }
});

test('desk_live connecting to granivan_paper and to the paper clone is refused (42501)', async () => {
  for (const db of [realDatabase('paper'), testDatabase('paper')]) {
    const r = await refusalOf(connectAs('desk', 'live', db));
    expect([db.name, r.sqlstate]).toEqual([db.name, '42501']);
  }
});
