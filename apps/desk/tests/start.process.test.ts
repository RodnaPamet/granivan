// T-RUN-5 (Step 0e, spec 3.3; G41): desk with a live profile and db-desk-live present
// (0400). /readyz is 200 and its desk_live_connection check reads "live":"closed". While it
// runs, the cluster has a session for desk_paper and none for desk_live (pg_stat_activity
// shows every role's sessions to any role; read here as worker_paper). SIGTERM exits 0.
import { connectAs, realDatabase, reserveConnections } from '../../../tests/helpers/db/harness.ts';
import { processConfig, readyz, spawnMain, terminate, withRunSecrets } from '../../../tests/helpers/process-harness.ts';

jest.setTimeout(180_000);

test('desk (live profile): live closed, no desk_live session, SIGTERM 0', async () => {
  const release = reserveConnections(2);
  const config = processConfig('desk', 'live');
  try {
    await withRunSecrets(
      'desk',
      async () => {
        const s = spawnMain('desk', 'desk', config.file);
        try {
          const { port } = await s.started;
          expect(s.stdout()).toBe(`started desk probe 127.0.0.1:${String(port)}\n`);
          const r = await readyz(port, (x) => x.status === 200);
          expect([r.status, JSON.parse(r.body)]).toEqual([
            200,
            {
              status: 'ready',
              binding: null,
              checks: [{ name: 'database', status: 'ok' }, { name: 'database_binding', status: 'ok' }, { name: 'desk_live_connection', status: 'ok', live: 'closed' }],
              failed: [],
            },
          ]);
          const c = await connectAs('worker', 'paper', realDatabase('paper'));
          try {
            const rows = await c.query<{ usename: string; n: string }>(
              `SELECT usename::text, count(*)::text AS n FROM pg_stat_activity WHERE usename IN ('desk_paper', 'desk_live') GROUP BY usename`,
            );
            expect(rows.map((x) => x.usename)).toEqual(['desk_paper']);
          } finally {
            await c.close();
          }
          expect(await terminate(s)).toEqual({ code: 0, signal: null });
        } finally {
          if (s.child.exitCode === null) s.child.kill('SIGKILL');
        }
      },
      ['db-desk-live'],
    );
  } finally {
    config.remove();
    release();
  }
});
