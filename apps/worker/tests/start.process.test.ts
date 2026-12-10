// T-RUN-1 (Step 0e, spec 3.3): worker-paper starts on the real granivan_paper; /livez is
// 200; /readyz is 200 with database, database_binding and ledger ok once its sealer child
// has written its own row; SIGTERM exits 0 within the deadline, the sealer child is gone
// and the spool owner lock is released.
import { readdirSync } from 'node:fs';
import { reserveConnections } from '../../../tests/helpers/db/harness.ts';
import { childrenOf, get, processConfig, readyz, spawnMain, terminate, withRunSecrets } from '../../../tests/helpers/process-harness.ts';

jest.setTimeout(180_000);

test('worker-paper: livez, readyz, SIGTERM', async () => {
  const release = reserveConnections(2);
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
          { status: 'ready', binding: 'paper', checks: [{ name: 'database', status: 'ok' }, { name: 'database_binding', status: 'ok' }, { name: 'ledger', status: 'ok' }], failed: [] },
        ]);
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
