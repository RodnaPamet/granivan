// T-RUN-2 (Step 0e, spec 3.3): executor-paper starts on the real granivan_paper; /readyz is
// 200 with database, database_binding and ledger ok (no key check in 0e, spec 2.1.1);
// SIGTERM exits 0.
import { reserveConnections } from '../../../tests/helpers/db/harness.ts';
import { processConfig, readyz, spawnMain, terminate, withRunSecrets } from '../../../tests/helpers/process-harness.ts';

jest.setTimeout(180_000);

test('executor-paper: readyz 200, SIGTERM 0', async () => {
  const release = reserveConnections(2);
  const config = processConfig('executor', 'paper');
  try {
    await withRunSecrets('executor-paper', async () => {
      const s = spawnMain('executor', 'executor-paper', config.file);
      try {
        const { port } = await s.started;
        const r = await readyz(port, (x) => x.status === 200);
        expect([r.status, JSON.parse(r.body)]).toEqual([
          200,
          { status: 'ready', binding: 'paper', checks: [{ name: 'database', status: 'ok' }, { name: 'database_binding', status: 'ok' }, { name: 'ledger', status: 'ok' }], failed: [] },
        ]);
        expect(await terminate(s)).toEqual({ code: 0, signal: null });
      } finally {
        if (s.child.exitCode === null) s.child.kill('SIGKILL');
      }
    });
  } finally {
    config.remove();
    release();
  }
});
