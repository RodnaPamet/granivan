// T-RUN-6 (Step 0e, spec 3.3): worker-paper with its sealer child killed after start
// reports /readyz 503 with failed ["LEDGER_UNWRITABLE"] and detail SEALER_EXITED. The
// process stays up so readyz can say why (0e does not restart the child), writes the
// child's exit to stderr, and still stops on SIGTERM with 0. withRunSecrets holds pg-boss's
// cron pass for the run, so no scheduled job writes to that stderr whatever the hour (PR 55's
// CI ran the market tick at 11:15 New York; tests/helpers/process-harness.test.ts).
import { reserveConnections } from '../../../tests/helpers/db/harness.ts';
import { childrenOf, processConfig, readyz, spawnMain, terminate, withRunSecrets } from '../../../tests/helpers/process-harness.ts';

jest.setTimeout(180_000);

test('worker-paper with its sealer killed: readyz 503 LEDGER_UNWRITABLE (SEALER_EXITED)', async () => {
  const release = reserveConnections(2);
  const config = processConfig('worker', 'paper');
  try {
    await withRunSecrets('worker-paper', async () => {
      const s = spawnMain('worker', 'worker-paper', config.file);
      try {
        const { port } = await s.started;
        expect((await readyz(port, (x) => x.status === 200)).status).toBe(200);
        const [sealer] = childrenOf(s.child.pid as number);
        process.kill(sealer as number, 'SIGKILL');
        const r = await readyz(port, (x) => x.status === 503);
        const body = JSON.parse(r.body) as { failed: string[]; checks: { name: string; detail?: string }[] };
        expect([r.status, body.failed]).toEqual([503, ['LEDGER_UNWRITABLE']]);
        expect(body.checks.find((c) => c.name === 'ledger')).toEqual({ name: 'ledger', status: 'error', code: 'LEDGER_UNWRITABLE', detail: 'SEALER_EXITED' });
        expect(s.stderr()).toBe('sealer exited code null signal SIGKILL halt null\n');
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
