// T-RUN-3 (Step 0e, spec 3.3): validator-paper starts on the real granivan_paper; with no
// signing key until Step 1d, /readyz is 503 with exactly ["SIGNING_KEY_ABSENT"]; SIGTERM
// exits 0.
import { reserveConnections } from '../../../tests/helpers/db/harness.ts';
import { processConfig, readyz, spawnMain, terminate, withRunSecrets } from '../../../tests/helpers/process-harness.ts';

jest.setTimeout(180_000);

test('validator-paper: readyz 503 SIGNING_KEY_ABSENT, SIGTERM 0', async () => {
  const release = reserveConnections(1);
  const config = processConfig('validator', 'paper');
  try {
    await withRunSecrets('validator-paper', async () => {
      const s = spawnMain('validator', 'validator-paper', config.file);
      try {
        const { port } = await s.started;
        const r = await readyz(port, (x) => x.status === 503);
        expect([r.status, JSON.parse(r.body)]).toEqual([
          503,
          {
            status: 'not_ready',
            binding: 'paper',
            checks: [{ name: 'database', status: 'ok' }, { name: 'database_binding', status: 'ok' }, { name: 'signing_key', status: 'error', code: 'SIGNING_KEY_ABSENT' }],
            failed: ['SIGNING_KEY_ABSENT'],
          },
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
