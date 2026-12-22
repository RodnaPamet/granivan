// T-RUN-1 (Step 0e, spec 3.3; Step 0f): worker-paper starts on the real granivan_paper; /livez
// is 200; /readyz is 200 with database, database_binding, ledger and the heartbeat of each
// watched class (the calendar check, Step 1g0, and the sample job) ok once its sealer child has
// written its own row; it starts on the committed session table (Step 1g0); a sample-daily-seal job sent to the queue is
// run by the process (the period's claim completes, the job completes); SIGTERM runs the
// shutdown stages and exits 0, the sealer child is gone and the spool owner lock is released.
// withRunSecrets holds pg-boss's cron pass for the run, so no scheduled job runs beside the
// one sent here, whatever the hour (tests/helpers/process-harness.test.ts).
import { readdirSync } from 'node:fs';
import { queueTxPort } from '@granivan/db';
import { connectAs, dbClientAs, realDatabase, reserveConnections } from '../../../tests/helpers/db/harness.ts';
import { queueAs, TEST_POLICY } from '../../../tests/helpers/queue.ts';
import { scheduledEnvelope } from '../src/queue/envelope.ts';
import { childrenOf, get, processConfig, readyz, spawnMain, terminate, withRunSecrets } from '../../../tests/helpers/process-harness.ts';

jest.setTimeout(180_000);

test('worker-paper: livez, readyz, SIGTERM', async () => {
  const release = reserveConnections(1);
  const config = processConfig('worker', 'paper');
  try {
    await withRunSecrets('worker-paper', async () => {
      const s = spawnMain('worker', 'worker-paper', config.file);
      try {
        const { port } = await s.started;
        expect(s.stdout()).toBe(`started worker-paper paper probe 127.0.0.1:${String(port)}\n`);
        expect(await get(port, '/livez')).toEqual({ status: 200, body: '{"status":"alive"}' });
        const r = await readyz(port, (x) => x.status === 200);
        expect([r.status, JSON.parse(r.body)]).toEqual([
          200,
          { status: 'ready', binding: 'paper', checks: [
              { name: 'database', status: 'ok' },
              { name: 'database_binding', status: 'ok' },
              { name: 'ledger', status: 'ok' },
              { name: 'worker_heartbeat', status: 'ok' },
              { name: 'worker_heartbeat', status: 'ok' },
              // Step 1g: the market tick is a watched class too.
              { name: 'worker_heartbeat', status: 'ok' },
            ],
            failed: [],
          },
        ]);
        // The process runs a job of the sample class sent to its queue.
        const q = queueAs('paper', realDatabase('paper'), { poolSize: 1 });
        const db = dbClientAs('worker', 'paper', realDatabase('paper'), { poolSize: 1 });
        try {
          await q.client.start();
          const id = await db.transaction((tx) => q.client.send(queueTxPort(tx), 'sample-daily-seal', scheduledEnvelope(), TEST_POLICY));
          let state = '';
          for (let i = 0; i < 100 && state !== 'completed'; i++) {
            state = await q.client.jobState('sample-daily-seal', id);
            if (state !== 'completed') await new Promise((res) => setTimeout(res, 200));
          }
          expect(state).toBe('completed');
          const c = await connectAs('worker', 'paper', realDatabase('paper'));
          try {
            const rows = await c.query<{ n: string }>(
              `SELECT count(*)::text AS n FROM public.job_idempotency j JOIN pgboss.job b ON b.name = 'sample-daily-seal' AND b.id = $1::uuid
                WHERE j.job_class = 'sample-daily-seal' AND j.completed_at IS NOT NULL
                  AND j.idempotency_key = 'sample-daily-seal:' || to_char(b.created_on AT TIME ZONE 'America/New_York', 'YYYY-MM-DD')`,
              [id],
            );
            expect(rows[0]?.n).toBe('1');
          } finally {
            await c.close();
          }
        } finally {
          await q.stop();
          await db.close();
        }
        const sealer = childrenOf(s.child.pid as number);
        expect(sealer).toHaveLength(1);
        expect(await terminate(s)).toEqual({ code: 0, signal: null });
        expect(() => process.kill(sealer[0] as number, 0)).toThrow();
        const lockDir = config.file.replace(/worker-paper\.yaml$/, 'spool/paper/worker-paper');
        expect(readdirSync(lockDir).filter((f) => f.startsWith('lock.owner.'))).toEqual([]);
        expect(s.stderr()).toBe('');
      } finally {
        if (s.child.exitCode === null) s.child.kill('SIGKILL');
      }
    });
  } finally {
    config.remove();
    release();
  }
});
